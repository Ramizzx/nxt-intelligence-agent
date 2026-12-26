import { z } from "zod";

const spec = z.object({
  NXT_WEB_SOURCE: z.enum(["demo", "api"]).default("demo"),
  NXT_API_URL: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:8000"),
  NXT_ASK_ORIGIN: z.url({ protocol: /^https?$/ }).optional(),
});

export function webEnv() {
  return spec.parse({
    NXT_WEB_SOURCE: process.env.NXT_WEB_SOURCE,
    NXT_API_URL: process.env.NXT_API_URL,
    NXT_ASK_ORIGIN: process.env.NXT_ASK_ORIGIN || undefined,
  });
}
