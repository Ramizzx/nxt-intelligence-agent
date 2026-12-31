import type { NextRequest } from "next/server";
import { z } from "zod";
import { slugSchema } from "@nxt/schemas";
import {
  askError,
  browserResponse,
  deleteAskAccount,
  proxyAsk,
  readAskJson,
  signInAsk,
  signOutAsk,
  validOrigin,
} from "@/lib/ask-proxy";
import { webEnv } from "@/lib/env";

type Route = { params: Promise<{ path: string[] }> };

function historyPath(path: string[]) {
  if (path[0] !== "history") return null;
  if (path.length === 1) return "/v1/ask/history";
  if (path.length === 2 && z.uuid().safeParse(path[1]).success) return `/v1/ask/history/${path[1]}`;
  return null;
}

export async function GET(request: NextRequest, { params }: Route) {
  const parts = (await params).path;
  const name = parts.join("/");
  if (name === "account" || name === "account/export") {
    if (webEnv().NXT_WEB_SOURCE !== "api")
      return askError(404, "Account unavailable in this mode.");
    return proxyAsk(request, `/v1/ask/${name}`, { method: "GET" });
  }
  const path = historyPath(parts);
  if (!path) return askError(404, "Not found.");
  if (webEnv().NXT_WEB_SOURCE === "demo")
    return path === "/v1/ask/history"
      ? browserResponse(JSON.stringify({ mode: "demo", conversations: [] }))
      : askError(404, "Conversation not found.");
  return proxyAsk(request, path, { method: "GET" });
}

export async function POST(request: NextRequest, { params }: Route) {
  if (!validOrigin(request)) return askError(403, "Sign-in requests must come from NXT.");
  if ((await params).path.join("/") !== "session" || webEnv().NXT_WEB_SOURCE !== "api")
    return askError(404, "Not found.");
  return signInAsk(request);
}

export async function DELETE(request: NextRequest, { params }: Route) {
  if (!validOrigin(request)) return askError(403, "Ask requests must come from NXT.");
  const parts = (await params).path;
  if (parts.join("/") === "account" && webEnv().NXT_WEB_SOURCE === "api") {
    const body = z
      .object({ email: z.email().max(254), password: z.string().min(1).max(256) })
      .safeParse(await readAskJson(request));
    if (!body.success) return askError(400, "Enter your account email address and password.");
    return deleteAskAccount(request, body.data);
  }
  if (parts.join("/") === "session") return signOutAsk(request);
  const path = historyPath(parts);
  if (!path || parts.length !== 2 || webEnv().NXT_WEB_SOURCE !== "api")
    return askError(404, "Conversation not found.");
  return proxyAsk(request, path, { method: "DELETE" });
}

export async function PUT(request: NextRequest, { params }: Route) {
  if (!validOrigin(request)) return askError(403, "Ask requests must come from NXT.");
  if ((await params).path.join("/") !== "bookmarks" || webEnv().NXT_WEB_SOURCE !== "api")
    return askError(404, "Not found.");
  const sync = z
    .object({ slugs: z.array(slugSchema).max(500) })
    .safeParse(await readAskJson(request, 64_000));
  if (!sync.success) return askError(400, "Couldn’t read device bookmarks.");
  return proxyAsk(request, "/v1/ask/bookmarks", { method: "PUT", body: JSON.stringify(sync.data) });
}
