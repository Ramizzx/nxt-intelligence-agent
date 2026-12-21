import { z } from "zod";

const spec = z.object({
  NXT_WEB_SOURCE: z.enum(["demo", "api"]).default("demo"),
  NXT_API_URL: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:8000"),
});

export function webEnv() {
  return spec.parse({
    NXT_WEB_SOURCE: process.env.NXT_WEB_SOURCE,
    NXT_API_URL: process.env.NXT_API_URL,
  });
}
