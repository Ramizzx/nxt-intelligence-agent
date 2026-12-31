import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const editorialLead = "OpenAI brings AI to your laptop";
const scienceLead = "Webb spots a possible planet around a nearby star";
const apple = "Apple opens its on-device AI model to app developers";
const notebook = "NotebookLM turns your sources into narrated videos";

test("existing interests, bookmarks, and reading history change recommendations in both briefings", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("nxt-reader-v1") !== null) return;
    localStorage.setItem(
      "nxt-reader-v1",
      JSON.stringify({
        interests: ["Science"],
        bookmarks: ["webb-twa-7"],
        read: { "2025-08-07": ["genie-3"] },
      }),
    );
  });

  await page.goto("/");
  const feature = page.locator(".feature");
  await expect(feature.getByRole("heading", { name: scienceLead })).toBeVisible();
  await feature.getByText("Why this story?", { exact: true }).click();
  await expect(feature.getByText("Matches your interest in Science.")).toBeVisible();
  await expect(feature.getByText("You bookmarked this story.")).toBeVisible();

  const related = page
    .locator(".story-row")
    .filter({ has: page.getByRole("heading", { name: editorialLead }) });
  await related.getByText("Why this story?", { exact: true }).click();
  await expect(related.getByText("Related to stories you read in earlier editions.")).toBeVisible();

  await page.goto("/catch-up");
  await page.getByRole("button", { name: "6 months" }).click();
  const science = page
    .locator(".story-row")
    .filter({ has: page.getByRole("heading", { name: scienceLead }) });
  await expect(science).toBeVisible();
  await science.getByText("Why this story?", { exact: true }).click();
  await expect(science.getByText("Matches your interest in Science.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Unread only" }).check();
  await expect(page.getByText(/9 stories through/)).toBeVisible();
  await page.getByRole("button", { name: "Show more stories" }).click();
  await expect(
    page.locator(".story-row").getByRole("heading", { name: /Genie 3 makes/ }),
  ).toHaveCount(0);
});

test("story feedback changes ranking and reset clears learning while preserving progress and saves", async ({
  page,
}) => {
  await page.goto("/story/apple-foundation-models");
  await page.getByRole("button", { name: `Bookmark ${apple}` }).click();
  await page.getByRole("button", { name: `Mark as read: ${apple}` }).click();
  await page.goto("/");
  const feature = page.locator(".feature");
  await expect(feature.getByRole("heading", { name: apple })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "1");
  await page.getByRole("button", { name: "1 min", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "You're all caught up. Go enjoy your day." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "10 min", exact: true }).click();

  await page.goto("/story/apple-foundation-models");
  const less = page.getByRole("button", { name: "Less like this" });
  await less.click();
  await expect(less).toHaveAttribute("aria-pressed", "true");
  await page.goto("/");
  await expect(feature.getByRole("heading", { name: editorialLead })).toBeVisible();
  const lowered = page
    .locator(".story-row")
    .filter({ has: page.getByRole("heading", { name: apple }) });
  await lowered.getByText("Why this story?", { exact: true }).click();
  await expect(lowered.getByText("You asked for less coverage like this.")).toBeVisible();

  await page.goto("/story/notebooklm-video");
  const more = page.getByRole("button", { name: "More like this" });
  await more.click();
  await more.click();
  await expect(page.getByText("Feedback removed.")).toBeVisible();
  await more.click();
  await page.goto("/");
  await expect(feature.getByRole("heading", { name: notebook })).toBeVisible();
  await feature.getByText("Why this story?", { exact: true }).click();
  await expect(feature.getByText("You asked for more stories like this.")).toBeVisible();

  await page.goto("/catch-up");
  const historicalNotebook = page
    .locator(".story-row")
    .filter({ has: page.getByRole("heading", { name: notebook }) });
  await historicalNotebook.getByText("Why this story?", { exact: true }).click();
  await expect(historicalNotebook.getByText("You asked for more stories like this.")).toBeVisible();

  await page.goto("/settings");
  const reset = page.getByRole("button", { name: "Reset personalization" });
  const dialog = page.getByRole("dialog", { name: "Reset personalization?" });
  await reset.click();
  const dialogAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(dialogAccessibility.violations.map(({ id }) => id)).toEqual([]);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(
    page.getByRole("group", { name: "Interests" }).getByRole("button", { name: "AI", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await reset.click();
  await dialog.getByRole("button", { name: "Reset personalization" }).click();
  await expect(page.getByText("Personalization reset.")).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Interests" }).locator("[aria-pressed=true]"),
  ).toHaveCount(0);

  await page.goto("/");
  await expect(feature.getByRole("heading", { name: editorialLead })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "1");
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: apple })).toBeVisible();

  await page.goto("/story/notebooklm-video");
  await expect(more).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: `Bookmark ${notebook}` }).click();
  await page.goto("/");
  await expect(feature.getByRole("heading", { name: notebook })).toBeVisible();
  await feature.getByText("Why this story?", { exact: true }).click();
  await expect(feature.getByText("You bookmarked this story.")).toBeVisible();
});
