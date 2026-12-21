import { defineConfig, devices } from "@playwright/test";

const port = 3100;
const baseURL = `http://127.0.0.1:${port}`;
const apiUrl = process.env.NXT_PLAYWRIGHT_API_URL;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  timeout: 45000,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL, browserName: "chromium", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: "mobile", use: { ...devices["iPhone 15"], browserName: "chromium" } },
  ],
  webServer: {
    command: `pnpm --filter @nxt/web start --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    timeout: 60000,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      NXT_WEB_SOURCE: apiUrl ? "api" : "demo",
      ...(apiUrl ? { NXT_API_URL: apiUrl } : {}),
    },
  },
});
