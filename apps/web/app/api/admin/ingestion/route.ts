import { apiFetch } from "@/lib/catalog";
import { webEnv } from "@/lib/env";
import { ingestionOverview } from "@/lib/ingestion";

const privateHeaders = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (webEnv().NXT_WEB_SOURCE !== "api") {
    return Response.json(
      { message: "Connect the web app to the live API." },
      { status: 404, headers: privateHeaders },
    );
  }
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^Bearer [\x21-\x7e]{32,256}$/i.test(authorization)) {
    return Response.json(
      { message: "Enter a valid operator token." },
      { status: 401, headers: privateHeaders },
    );
  }
  try {
    const upstream = await apiFetch("/v1/admin/ingestion", {
      headers: { Authorization: authorization },
      redirect: "error",
    });
    if (upstream.status === 401) {
      return Response.json(
        { message: "The operator token was rejected." },
        { status: 401, headers: privateHeaders },
      );
    }
    if (upstream.status === 404) {
      return Response.json(
        { message: "Enable ingestion administration on the live API." },
        { status: 404, headers: privateHeaders },
      );
    }
    if (!upstream.ok) throw new Error("Ingestion API unavailable");
    return Response.json(ingestionOverview.parse(await upstream.json()), {
      headers: privateHeaders,
    });
  } catch {
    return Response.json(
      { message: "Ingestion status is temporarily unavailable." },
      { status: 503, headers: privateHeaders },
    );
  }
}
