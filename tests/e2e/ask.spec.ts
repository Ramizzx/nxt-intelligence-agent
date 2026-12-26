import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("Ask streams sourced comparisons and keeps follow-ups and demo history", async ({ page }) => {
  await page.goto("/ask");
  const question = "Compare GPT-5 and GPT-5 mini.";
  const request = page.waitForResponse(
    (response) => response.url().endsWith("/api/ask") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: question }).click();
  const response = await request;
  expect(response.ok()).toBeTruthy();
  expect(response.headers()["content-type"]).toMatch(/application\/x-ndjson/);
  const origin = new URL(page.url()).origin;
  const wire = await page.request.post("/api/ask", {
    headers: { Origin: origin, Accept: "application/x-ndjson" },
    data: { question },
  });
  expect(wire.ok()).toBeTruthy();
  const events = (await wire.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(events[0].type).toBe("status");
  expect(events.slice(1, -1).every((item) => item.type === "block")).toBeTruthy();
  expect(events.at(-1).type).toBe("done");
  const messages = page.getByRole("log", { name: "Conversation messages" });
  await expect(messages.getByText(/GPQA Diamond/)).toBeVisible();
  await expect(messages.getByRole("link", { name: "Source 1", exact: true }).first()).toBeVisible();
  await expect(messages.getByRole("link", { name: "Open in AI Radar" })).toHaveAttribute(
    "href",
    /\/radar\?left=.+&right=.+/,
  );
  await expect(messages.getByText(/Published Aug 7, 2025/).first()).toBeVisible();
  await page.getByRole("button", { name: "What are their limitations?", exact: true }).click();
  await expect(messages.getByText(/128,000-token maximum/).first()).toBeVisible();

  await page.reload();
  await page
    .getByRole("complementary", { name: "Conversation history" })
    .getByRole("button", { name: question })
    .click();
  await expect(messages.getByText(/GPQA Diamond/)).toBeVisible();
  await page.getByRole("button", { name: "Start new conversation" }).click();
  await expect(page.getByRole("heading", { name: "Start with a question" })).toBeVisible();
  const size = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(size[0]).toBeLessThanOrEqual(size[1]);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(result.violations.map(({ id }) => id)).toEqual([]);
});

test("Ask gives dated catch-up and labeled advice with safe abstention", async ({ page }) => {
  await page.goto("/ask");
  const crossOrigin = await page.request.post("/api/ask", {
    headers: { Origin: "https://other.example.test" },
    data: { question: "What happened today?" },
  });
  expect(crossOrigin.status()).toBe(403);
  const messages = page.getByRole("log", { name: "Conversation messages" });
  await page.getByRole("button", { name: "Catch me up on the last 14 days.", exact: true }).click();
  await expect(messages.getByText(/2025-08-0[57]/).first()).toBeVisible();
  await expect(messages.getByRole("link", { name: "Read the story" })).toBeVisible();
  await page.getByRole("button", { name: "Start new conversation" }).click();
  await page
    .getByRole("button", { name: "What technologies should an AI engineer learn?" })
    .click();
  await expect(messages.getByText("Analysis", { exact: true }).first()).toBeVisible();
  await expect(
    messages.getByRole("link", { name: /PostgreSQL · Controlling text search/ }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Ask a question" })
    .fill("Explain this paper on an unknown topic simply.");
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(messages.getByText(/couldn’t find enough evidence about that paper/)).toBeVisible();
});
