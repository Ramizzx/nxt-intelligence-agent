import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiFetch } from "./catalog";
import { webEnv } from "./env";

const access = "nxt-ask-access";
const refresh = "nxt-ask-refresh";
const cookiePath = "/api/ask";
const credentials = z.object({
  access_token: z
    .string()
    .max(3500)
    .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
  refresh_token: z.string().regex(/^[A-Za-z0-9_-]{8,512}$/),
  expires_in: z.number().int().positive().max(86400),
});
type Credentials = z.infer<typeof credentials>;

function requestOrigin(request: NextRequest) {
  const configured = webEnv().NXT_ASK_ORIGIN;
  if (configured) return new URL(configured);
  const host = request.headers.get("Host");
  if (!host || !/^(?:[A-Za-z0-9.-]+|\[[A-Fa-f0-9:]+\])(?::\d{1,5})?$/.test(host)) return null;
  const proxyProtocol = request.headers.get("X-Forwarded-Proto");
  const protocol = proxyProtocol === "https" ? "https:" : request.nextUrl.protocol;
  try {
    return new URL(`${protocol}//${host}`);
  } catch {
    return null;
  }
}

export function validOrigin(request: NextRequest) {
  const origin = requestOrigin(request);
  return !!origin && request.headers.get("Origin") === origin.origin;
}

export function browserResponse(body: BodyInit | null, status = 200, type = "application/json") {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": type,
      "Cache-Control": "private, no-store, no-transform",
      "X-Content-Type-Options": "nosniff",
      "X-Accel-Buffering": "no",
    },
  });
}

export function askError(status: number, message: string) {
  return browserResponse(JSON.stringify({ message }), status);
}

export async function readAskJson(request: Request, maximum = 4096) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let content = "";
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(content + decoder.decode()) as unknown;
      bytes += value.byteLength;
      if (bytes > maximum) {
        await reader.cancel();
        return null;
      }
      content += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function cookieOptions(request: NextRequest) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    path: cookiePath,
    secure: requestOrigin(request)?.protocol === "https:",
  };
}

function setTokens(request: NextRequest, response: NextResponse, session: Credentials) {
  const options = cookieOptions(request);
  response.cookies.set(access, session.access_token, { ...options, maxAge: session.expires_in });
  response.cookies.set(refresh, session.refresh_token, { ...options, maxAge: 7 * 86400 });
}

function clearTokens(request: NextRequest, response: NextResponse) {
  const options = { ...cookieOptions(request), maxAge: 0 };
  response.cookies.set(access, "", options);
  response.cookies.set(refresh, "", options);
}

function upstreamInit(request: NextRequest, init: RequestInit, token?: string): RequestInit {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return {
    ...init,
    headers,
    redirect: "error",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(25000)]),
  };
}

export async function proxyAsk(request: NextRequest, path: string, init: RequestInit) {
  try {
    const token = request.cookies.get(access)?.value;
    const refreshToken = request.cookies.get(refresh)?.value;
    let next: Credentials | null = null;
    let upstream = await apiFetch(path, upstreamInit(request, init, token));
    if (upstream.status === 401 && refreshToken) {
      await upstream.body?.cancel();
      const renewed = await apiFetch(
        "/v1/ask/session/refresh",
        upstreamInit(request, {
          method: "POST",
          body: JSON.stringify({ token: refreshToken }),
        }),
      );
      if (renewed.ok) {
        next = credentials.parse(await renewed.json());
        upstream = await apiFetch(path, upstreamInit(request, init, next.access_token));
      } else if (renewed.status !== 401) {
        return askError(503, "Sign-in service is temporarily unavailable.");
      } else {
        const response = askError(401, "Sign in to Ask NXT.");
        clearTokens(request, response);
        return response;
      }
    }
    if (path === "/v1/ask/session" && init.method === "DELETE" && upstream.status === 204) {
      const response = browserResponse(null, 204);
      clearTokens(request, response);
      return response;
    }
    const response = browserResponse(
      upstream.body,
      upstream.status,
      upstream.headers.get("Content-Type") ?? "application/json",
    );
    const requestId = upstream.headers.get("X-Request-ID");
    if (requestId) response.headers.set("X-Request-ID", requestId);
    if (next && upstream.status !== 401) setTokens(request, response, next);
    return response;
  } catch {
    return askError(503, "Ask NXT is temporarily unavailable. Try again shortly.");
  }
}

export async function signInAsk(request: NextRequest) {
  const origin = requestOrigin(request);
  if (
    !origin ||
    (origin.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))
  )
    return askError(403, "Sign-in requires HTTPS.");
  const parsed = z
    .object({ email: z.email().max(254), password: z.string().min(1).max(256) })
    .safeParse(await readAskJson(request));
  if (!parsed.success) return askError(400, "Enter your email address and password.");
  try {
    const upstream = await apiFetch(
      "/v1/ask/session",
      upstreamInit(request, {
        method: "POST",
        body: JSON.stringify(parsed.data),
      }),
    );
    if (!upstream.ok) {
      if (upstream.status === 401) return askError(401, "Email or password is incorrect.");
      if (upstream.status === 429)
        return askError(429, "Too many sign-in attempts. Try again shortly.");
      return askError(503, "Sign-in is temporarily unavailable.");
    }
    const session = credentials.parse(await upstream.json());
    const response = browserResponse(JSON.stringify({ signedIn: true }));
    setTokens(request, response, session);
    return response;
  } catch {
    return askError(503, "Sign-in is temporarily unavailable.");
  }
}

export async function signOutAsk(request: NextRequest) {
  const response = browserResponse(null, 204);
  clearTokens(request, response);
  try {
    let token = request.cookies.get(access)?.value;
    const previous = request.cookies.get(refresh)?.value;
    async function renew() {
      if (!previous) return undefined;
      const result = await apiFetch(
        "/v1/ask/session/refresh",
        upstreamInit(request, {
          method: "POST",
          body: JSON.stringify({ token: previous }),
        }),
      );
      return result.ok ? credentials.parse(await result.json()).access_token : undefined;
    }
    if (!token) token = await renew();
    if (token) {
      const result = await apiFetch(
        "/v1/ask/session",
        upstreamInit(request, { method: "DELETE" }, token),
      );
      if (result.status === 401 && request.cookies.has(access)) {
        const next = await renew();
        if (next)
          await apiFetch("/v1/ask/session", upstreamInit(request, { method: "DELETE" }, next));
      }
    }
  } catch {
    // Clear this browser's credentials even if the auth service is offline.
  }
  return response;
}

export async function deleteAskAccount(
  request: NextRequest,
  body: { email: string; password: string },
) {
  const result = await proxyAsk(request, "/v1/ask/account", {
    method: "DELETE",
    body: JSON.stringify(body),
  });
  if (result.status === 204) clearTokens(request, result);
  return result;
}
