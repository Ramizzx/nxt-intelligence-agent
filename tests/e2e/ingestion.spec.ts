import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const operator = "synthetic-test-dashboard-token-for-browser-fixtures";
const date = "2025-08-08T12:00:00Z";
const overview = {
  window_days: 7,
  generated_at: date,
  totals: {
    sources_enabled: 1,
    collected: 3,
    duplicates: 2,
    rejected: 0,
    failures: 1,
    retry_attempts: 3,
  },
  sources: [
    {
      id: "fixture",
      publisher: "Fixture Publisher",
      connector: "rss",
      enabled: true,
      is_primary: true,
      next_run_at: date,
      last_success_at: date,
      health: "degraded",
    },
  ],
  runs: [
    {
      id: 19,
      source_id: "fixture",
      trigger_kind: "manual",
      status: "partial",
      queued_at: date,
      finished_at: date,
      discovered: 5,
      collected: 3,
      duplicates: 2,
      rejected: 0,
    },
  ],
  errors: [
    {
      job_id: 91,
      run_id: 19,
      source_id: "fixture",
      kind: "article",
      attempt: 5,
      code: "invalid_payload",
      detail: "The processing payload failed validation",
      recorded_at: date,
      dead: true,
    },
  ],
};

test("ingestion dashboard displays protected source and run status", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Ingestion dashboard" }).click();
  await expect(
    page.getByRole("heading", { name: "Ingestion dashboard", exact: true }),
  ).toBeVisible();
  if (process.env.NXT_PLAYWRIGHT_API_URL) {
    await page.route("**/api/admin/ingestion", (route) =>
      route.fulfill(
        route.request().headers().authorization === "Bearer " + operator
          ? { json: overview }
          : { status: 401, json: { message: "The operator token was rejected." } },
      ),
    );
    await page.getByLabel("Operator token").fill("incorrect-synthetic-token-that-meets-the-length");
    await page.getByRole("button", { name: "Open dashboard" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      "The operator token was rejected.",
    );
    await page.getByLabel("Operator token").fill(operator);
    await page.getByRole("button", { name: "Open dashboard" }).click();
    await expect(page.getByRole("region", { name: "Source health" })).toContainText(
      "Fixture Publisher",
    );
    await expect(page.getByRole("region", { name: "Recent runs" })).toContainText("2 duplicates");
    await expect(page.getByRole("region", { name: "Recent processing errors" })).toContainText(
      "Dead letter",
    );
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled();
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(operator);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Operator token")).toHaveValue("");
  } else {
    await expect(page.getByText(/Connect the web app to the live NXT API/)).toBeVisible();
  }
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(accessibility.violations.map(({ id }) => id)).toEqual([]);
});
