import { askRequestSchema, askResponseSchema } from "@nxt/schemas";
import { apiFetch, demoCatalog } from "@/lib/catalog";
import { demoAnswer } from "@/lib/demo-answer";
import { webEnv } from "@/lib/env";

async function readBody(request: Request) {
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
      if (bytes > 4096) {
        await reader.cancel();
        return null;
      }
      content += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await readBody(request);
  } catch {
    body = null;
  }
  const parsed = askRequestSchema.safeParse(body);
  if (!parsed.success)
    return Response.json(
      { message: "Enter a question between 3 and 500 characters." },
      { status: 400 },
    );
  if (webEnv().NXT_WEB_SOURCE === "demo")
    return Response.json(demoAnswer(parsed.data, demoCatalog.stories));
  try {
    const result = await apiFetch("/v1/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
      signal: AbortSignal.timeout(35000),
    });
    if (!result.ok) throw new Error("Ask upstream unavailable");
    return Response.json(askResponseSchema.parse(await result.json()));
  } catch {
    return Response.json(
      { message: "Ask NXT is temporarily unavailable. Try again shortly." },
      { status: 503 },
    );
  }
}
