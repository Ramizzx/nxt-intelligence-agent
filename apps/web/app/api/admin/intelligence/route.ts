import { z } from "zod";
import { apiFetch } from "@/lib/catalog";
import { webEnv } from "@/lib/env";
import { workflowDetails, workflowOverview } from "@/lib/intelligence";

const headers = { "Cache-Control": "no-store" };

function message(text: string, status: number) {
  return Response.json({ message: text }, { status, headers });
}

export async function GET(request: Request) {
  if (webEnv().NXT_WEB_SOURCE !== "api") return message("Connect to the live NXT API.", 404);
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^Bearer [\x21-\x7e]{32,256}$/i.test(authorization))
    return message("Enter a valid operator token.", 401);
  const id = new URL(request.url).searchParams.get("run");
  if (id && !z.uuid().safeParse(id).success) return message("Select a valid run.", 400);
  try {
    const upstream = await apiFetch(`/v1/admin/intelligence${id ? "/" + id : ""}`, {
      headers: { Authorization: authorization },
      redirect: "error",
    });
    if (upstream.status === 401) return message("The operator token was rejected.", 401);
    if (upstream.status === 404)
      return message(
        id ? "The run is unavailable." : "Enable operator access on the live API.",
        404,
      );
    if (!upstream.ok) return message("Workflow status is temporarily unavailable.", 503);
    const schema = id ? workflowDetails : workflowOverview;
    return Response.json(schema.parse(await upstream.json()), { headers });
  } catch {
    return message("Workflow status is temporarily unavailable.", 503);
  }
}
