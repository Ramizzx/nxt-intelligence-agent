import { askEventSchema, type AskBlock, type AskResponse } from "@nxt/schemas";

export async function readAskStream(
  response: Response,
  update: (block: AskBlock) => void,
  status: (message: string) => void,
): Promise<AskResponse> {
  const reader = response.body?.getReader();
  if (!reader || !response.headers.get("Content-Type")?.includes("application/x-ndjson"))
    throw new Error("Invalid Ask stream");
  const decoder = new TextDecoder();
  let buffered = "";
  let bytes = 0;
  let count = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("The answer ended before its citations arrived");
      bytes += value.byteLength;
      if (bytes > 160_000) throw new Error("The answer exceeded its size limit");
      buffered += decoder.decode(value, { stream: true });
      const lines = buffered.split("\n");
      buffered = lines.pop() ?? "";
      for (const line of lines) {
        if (!line) continue;
        if (++count > 20) throw new Error("Too many Ask events");
        const event = askEventSchema.parse(JSON.parse(line));
        if (event.type === "status") status(event.message);
        if (event.type === "block") update(event.block);
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "done") return event.reply;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
