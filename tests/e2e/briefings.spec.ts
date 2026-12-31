import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Catalog } from "@nxt/schemas";
import rawCatalog from "../../packages/schemas/demo/catalog.json";
import { briefingCopy, briefingWordsPerMinute } from "../../apps/web/lib/briefing";
import { catchUpRecommendations, todayRecommendations } from "../../apps/web/lib/personalization";
import type { Preferences } from "../../apps/web/lib/reader";

const catalog = rawCatalog as unknown as Catalog;
const reader: Preferences = {
  name: "",
  interests: ["AI", "Technology"],
  preferredCategories: [],
  profession: "",
  followedCompanies: [],
  followedTopics: [],
  audioEnabled: true,
  useActivity: true,
  mode: "simple",
  locale: "en-US",
  theme: "system",
  duration: 5,
  bookmarks: [],
  followed: [],
  read: {},
  personalization: { topics: [], feedback: [], usefulness: [], sinceReset: null },
  radarWatch: [],
};

test("ranking budgets preserve exact copy, recognize prior reading and include an outside development", () => {
  for (const duration of [1, 5, 10] as const) {
    const selected = todayRecommendations(catalog, { ...reader, duration });
    const result = briefingCopy(selected, "technical", duration);
    expect(result.words).toBeLessThanOrEqual(duration * briefingWordsPerMinute);
    expect(result.minutes).toBeLessThanOrEqual(duration);
    expect(
      result.entries.every(({ story, text }) =>
        [story.dek, ...Object.values(story.sections).map((value) => value.technical)].some(
          (value) => text === "" || value.includes(text.split(/(?<=\.) /)[0]),
        ),
      ),
    ).toBeTruthy();
  }
  const days = { "2025-08-07": ["gpt-oss"] };
  const withHistory = todayRecommendations(catalog, { ...reader, read: days });
  const feature = todayRecommendations(catalog, { ...reader, read: days, useActivity: false });
  expect(withHistory[0].story.slug).not.toBe("gpt-oss");
  expect(feature[0].story.slug).toBe("gpt-oss");
  const bubble = todayRecommendations(catalog, {
    ...reader,
    interests: ["AI", "Technology", "Sports", "Entertainment"],
  });
  expect(bubble.some(({ story }) => story.category === "Science")).toBeTruthy();
  const rows = catchUpRecommendations(
    {
      ...catalog,
      stories: [
        ...catalog.stories,
        { ...catalog.stories[0], slug: "older-orchid-copy", published_at: "2025-08-04" },
      ],
    },
    reader,
    { from: "2025-08-01", through: "2025-08-08", company: "OpenAI" },
    false,
  );
  expect(rows.some(({ story }) => story.slug === "older-orchid-copy")).toBeFalsy();
  expect(rows.map(({ story }) => story.published_at)).toEqual(
    rows.map(({ story }) => story.published_at).sort(),
  );
});

test("optional onboarding updates preferences and exports only device data", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Set up your briefing" }).click();
  const setup = page.getByRole("dialog", { name: "Optional reader setup" });
  await setup.getByLabel("Profession", { exact: true }).selectOption("engineering");
  await setup.getByLabel("Daily reading time").selectOption("1");
  await setup.getByLabel("Preferred language").selectOption("en-GB");
  await setup.getByLabel("Reading level").selectOption("technical");
  await setup.getByRole("group", { name: "Companies to follow" }).getByLabel("OpenAI").check();
  await setup.getByLabel("Technology topics to follow").fill("local AI, local AI, embeddings");
  await setup.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByRole("button", { name: "1 min", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    Number(await page.locator(".briefing-estimate").getAttribute("data-words")),
  ).toBeLessThanOrEqual(145);
  await page.goto("/settings");
  const ready = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export device data" }).click();
  const download = await ready;
  const payload = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(payload.reader).toMatchObject({
    profession: "engineering",
    locale: "en-GB",
    mode: "technical",
    duration: 1,
    followedCompanies: ["OpenAI"],
    followedTopics: ["local AI", "embeddings"],
  });
  expect(payload).not.toHaveProperty("account");
  await page.getByRole("checkbox", { name: "Show optional audio briefings" }).uncheck();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Listen to briefing" })).toHaveCount(0);
  await page.goto("/story/gpt-oss");
  const usefulness = page.getByRole("group", { name: "Was this story useful?" });
  await usefulness.getByRole("button", { name: "Useful", exact: true }).click();
  await expect(usefulness.getByRole("button", { name: "Useful", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("catch-up filters dates, companies and technologies and links to verified changes", async ({
  page,
}) => {
  await page.goto("/catch-up");
  await page.getByLabel("Company", { exact: true }).selectOption("Google");
  await page.getByLabel("Technology", { exact: true }).fill("video");
  await expect(page.getByRole("heading", { name: /NotebookLM turns/ })).toBeVisible();
  await page.getByLabel("Through date").fill("2025-08-25");
  await expect(
    page.getByRole("heading", { name: "Verified model and product changes" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "NotebookLM Video Overviews" })).toHaveAttribute(
    "href",
    /#history$/,
  );
  await page.goto("/weekly");
  await expect(
    page.getByRole("heading", { name: "Weekly intelligence report", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "What to learn next" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
});
