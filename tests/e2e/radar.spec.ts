import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("filter releases, view the timeline, and open a sourced model profile", async ({ page }) => {
  await page.goto("/radar");
  await expect(page.getByText(/Dated demo snapshots/)).toBeVisible();
  const releases = page.getByRole("region", { name: "Latest releases" });
  await releases.getByLabel("Weight access").selectOption("open-weight");
  await expect(releases.getByRole("article")).toHaveCount(2);
  await releases.getByLabel("Capability").selectOption("embeddings");
  await expect(releases.getByRole("article")).toHaveCount(1);
  await releases.getByRole("link", { name: "Qwen3-Embedding-0.6B" }).click();
  await expect(page.getByRole("heading", { name: "Qwen3-Embedding-0.6B", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Official documentation" })).toHaveAttribute(
    "href",
    "https://huggingface.co/Qwen/Qwen3-Embedding-0.6B",
  );
  const specs = page.getByRole("region", { name: "Verified profile" });
  await expect(specs.getByText("Apache 2.0", { exact: true })).toBeVisible();
  await expect(specs.getByText("Unknown", { exact: true }).first()).toBeVisible();
  await expect(specs.getByText(/Verified Dec/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who should use this?" })).toBeVisible();

  await page.getByRole("link", { name: "AI Radar", exact: true }).last().click();
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  const timeline = page.getByRole("region", { name: "Release timeline" });
  await expect(timeline.getByRole("listitem").first()).toContainText("GPT-5");
  await expect(timeline.getByRole("link", { name: "Codex cloud preview" })).toBeVisible();
});

test("compare compatible metrics, guard incompatible reports, and open a predecessor", async ({
  page,
}) => {
  await page.goto("/radar");
  await page.getByRole("button", { name: "Compare GPT-5", exact: true }).click();
  await page.getByRole("button", { name: "Compare GPT-5 mini", exact: true }).click();
  await page.getByRole("button", { name: "Compare selected models" }).click();
  const pricing = page.getByRole("table", { name: "Matched pricing rates" });
  await expect(pricing.getByRole("row", { name: /USD.*input/ })).toContainText("$1.25");
  await expect(pricing.getByRole("row", { name: /USD.*input/ })).toContainText("$0.25");
  const benchmarks = page.getByRole("table", { name: "Matched benchmark scores" });
  await expect(benchmarks.getByRole("row", { name: /GPQA Diamond/ })).toContainText("85.7%");
  await expect(benchmarks.getByRole("row", { name: /GPQA Diamond/ })).toContainText("82.3%");
  await page.getByLabel("Second model").selectOption("claude-sonnet-4");
  await expect(benchmarks).toHaveCount(0);
  await expect(page.getByText(/No compatible benchmark scores/)).toBeVisible();
  await page.getByLabel("Second model").selectOption("gpt-oss-20b");
  await expect(page.getByText(/No verified rates with matching billing units/)).toBeVisible();
  const dimensions = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(dimensions[0]).toBeLessThanOrEqual(dimensions[1]);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
  ).toEqual([]);

  await page.goto("/radar/claude-sonnet-4");
  await page.getByRole("link", { name: "Compare with Claude Sonnet 3.7" }).click();
  await expect(page.getByLabel("First model")).toHaveValue("claude-sonnet-4");
  await expect(page.getByLabel("Second model")).toHaveValue("claude-sonnet-3-7");
  await page.goto("/radar/gpt-5");
  const hype = page.getByRole("region", { name: "Hype vs. Reality" });
  await expect(hype.getByText(/OpenAI reported 74.9%/)).toBeVisible();
  await expect(hype.getByText(/METR estimated/)).toBeVisible();
});

test("watchlist persists and new verified snapshots can be reviewed and acknowledged", async ({
  page,
}) => {
  await page.goto("/radar/notebooklm-video-overviews");
  const name = "NotebookLM Video Overviews";
  await page.getByRole("button", { name: `Watch ${name}` }).click();
  await expect(page.getByRole("button", { name: `Unwatch ${name}` })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goto("/radar");
  await page.getByRole("button", { name: "Watchlist", exact: true }).click();
  await expect(page.getByRole("link", { name })).toBeVisible();
  await expect(page.getByText("No unread verified updates.")).toBeVisible();
  await page.evaluate(() => {
    const key = "nxt-reader-v1";
    const reader = JSON.parse(localStorage.getItem(key) ?? "{}");
    reader.radarWatch[0].acknowledged = "2025-07-29";
    localStorage.setItem(key, JSON.stringify(reader));
  });
  await page.reload();
  await page.getByRole("button", { name: "Watchlist (1 new)" }).click();
  await page.getByRole("link", { name: "View changes" }).click();
  const history = page.getByRole("region", { name: "Snapshot history" });
  await expect(history.getByText(/English rollout/)).toBeVisible();
  await expect(history.getByText(/expanded to more than 80 languages/)).toBeVisible();
  const spec = page.getByRole("region", { name: "Verified profile" });
  await spec.getByLabel("Snapshot").selectOption("2025-07-29");
  await expect(spec.getByText(/English rollout/)).toBeVisible();
  await page.getByRole("button", { name: "Mark updates as read" }).click();
  await page.goto("/radar");
  await page.getByRole("button", { name: "Watchlist", exact: true }).click();
  await expect(page.getByText("No unread verified updates.")).toBeVisible();
  await page.getByRole("button", { name: `Unwatch ${name}` }).click();
  await expect(page.getByRole("heading", { name: "Your watchlist is empty" })).toBeVisible();
});
