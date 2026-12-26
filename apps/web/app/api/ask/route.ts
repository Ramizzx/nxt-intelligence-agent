import type { NextRequest } from "next/server";
import { askRequestSchema } from "@nxt/schemas";
import { askError, browserResponse, proxyAsk, readAskJson, validOrigin } from "@/lib/ask-proxy";
import { demoCatalog } from "@/lib/catalog";
import { demoAnswer } from "@/lib/demo-answer";
import { demoRadar } from "@/lib/radar-data";
import { webEnv } from "@/lib/env";

export async function POST(request: NextRequest) {
  if (!validOrigin(request)) return askError(403, "Ask requests must come from NXT.");
  const parsed = askRequestSchema.safeParse(await readAskJson(request));
  if (!parsed.success) return askError(400, "Enter a question between 3 and 500 characters.");
  const stream = request.headers.get("Accept")?.includes("application/x-ndjson");
  if (webEnv().NXT_WEB_SOURCE === "api")
    return proxyAsk(request, stream ? "/v1/ask/stream" : "/v1/ask", {
      method: "POST",
      body: JSON.stringify(parsed.data),
    });
  const reply = demoAnswer(parsed.data, demoCatalog.stories, demoRadar.entries, demoCatalog.date);
  if (!stream) return browserResponse(JSON.stringify(reply));
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      function push(data: unknown) {
        controller.enqueue(encoder.encode(JSON.stringify(data) + "\n"));
      }
      push({ type: "status", message: "Checking verified sources…" });
      for (const block of reply.blocks) push({ type: "block", block });
      push({ type: "done", reply });
      controller.close();
    },
  });
  return browserResponse(body, 200, "application/x-ndjson");
}
