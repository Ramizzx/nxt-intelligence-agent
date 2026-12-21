import path from "node:path";
import { existsSync } from "node:fs";
import type { NextConfig } from "next";
import { webEnv } from "./lib/env";

const root = path.join(import.meta.dirname, "../..");
const envFile = path.join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
webEnv();

const config: NextConfig = {
  poweredByHeader: false,
  output: process.env.NXT_STANDALONE === "1" ? "standalone" : undefined,
  outputFileTracingRoot: root,
  turbopack: { root },
  transpilePackages: ["@nxt/schemas", "@nxt/ui"],
};

export default config;
