import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const token = "synthetic-workflow-operator-token-for-browser-tests";
const now = "2025-08-14T12:00:00Z";
const run = {
  id: "4e63295a-7103-4e9a-976c-6d0f3367462a",
  cluster_id: 7,
  candidate_title: "Fictional Orchid developer preview",
  status: "review",
  reason: "mixed_evidence",
  cache_hits: 0,
  created_at: now,
  updated_at: now,
  expires_at: now,
  score: 82,
};
const excerpt = "The fictional Orchid team opened a developer preview on invitation.";
const details = {
  ...run,
  rank: {
    importance: 0.8,
    novelty: 0.9,
    recency: 1,
    impact: 0.8,
    reliability: 0.8,
    relevance: 1,
    score: 82,
  },
  traces: [
    { stage: "discovery", duration_ms: 3, started_at: now, outcome: "completed", detail: "" },
    {
      stage: "verification",
      duration_ms: 36,
      started_at: now,
      outcome: "review",
      detail: "mixed_evidence",
    },
  ],
  ledger: [
    {
      id: "s1",
      url: "https://publisher.example/orchid",
      title: "Orchid preview announcement",
      publisher: "Synthetic publisher",
      author: null,
      role: "announcement",
      status: "retrieved",
      published_at: now,
      retrieved_at: now,
      excerpt,
    },
  ],
  claims: [
    {
      id: "c1",
      text: excerpt,
      kind: "event",
      status: "verified",
      measurement: "none",
      evidence: [{ source_id: "s1", quote: excerpt, relation: "supports" }],
    },
  ],
  usage: [
    {
      stage: "verification",
      model: "synthetic-editor",
      provider: "fallback",
      outcome: "ok",
      input_tokens: 100,
      output_tokens: 20,
      estimated_usd: 0.0003,
    },
  ],
  issues: [],
  fetches: 1,
  attempt: 0,
  decision: null,
};

test("the intelligence workflow displays its graph and protected run evidence", async ({
  page,
}) => {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Intelligence workflow" }).click();
  await expect(
    page.getByRole("heading", { name: "Intelligence workflow", exact: true }),
  ).toBeVisible();
  if (process.env.NXT_PLAYWRIGHT_API_URL) {
    await page.route("**/api/admin/intelligence**", (route) => {
      const active = route.request().headers().authorization === "Bearer " + token;
      return route.fulfill(
        !active
          ? { status: 401, json: { message: "The operator token was rejected." } }
          : {
              json: new URL(route.request().url()).searchParams.has("run")
                ? details
                : { runs: [run] },
            },
      );
    });
    await page.getByLabel("Operator token").fill("invalid-synthetic-token-of-sufficient-length");
    await page.getByLabel("Operator token").press("Enter");
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      "The operator token was rejected.",
    );
    await page.getByLabel("Operator token").fill(token);
    await page.getByRole("button", { name: "Open workflow" }).click();
    await expect(page.getByRole("region", { name: "Graph stages" })).toContainText(
      "Awaiting decision",
    );
    await expect(page.getByRole("region", { name: "Source ledger" })).toContainText(
      "Synthetic publisher",
    );
    await expect(page.getByRole("region", { name: "Claim verification" })).toContainText(
      "verified",
    );
    await expect(page.getByRole("region", { name: "Execution trace" })).toContainText("36 ms");
    await expect(page.getByRole("region", { name: "Model usage" })).toContainText(
      "100 input tokens",
    );
    await page.getByRole("link", { name: "S1", exact: true }).click();
    await expect(page).toHaveURL(/#ledger-s1$/);
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page.getByRole("button", { name: "Refresh" })).toBeEnabled();
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(token);
  } else {
    await expect(page.getByText("Live traces require the NXT API")).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(result.violations.map(({ id }) => id)).toEqual([]);
  if (process.env.NXT_PLAYWRIGHT_API_URL) {
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Operator token")).toHaveValue("");
  }
});
