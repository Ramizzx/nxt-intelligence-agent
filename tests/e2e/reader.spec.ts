import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const feature = "OpenAI brings AI to your laptop";
const routes = [
  ["/", /Good (morning|afternoon|evening)/],
  ["/explore", "Explore"],
  ["/radar", "AI Radar"],
  ["/story/gpt-oss", feature],
  ["/ask", "Ask NXT"],
  ["/catch-up", "Catch Me Up"],
  ["/library", "Library"],
  ["/settings", "Settings"],
] as const;

for (const [path, name] of routes) {
  test(`${path} fits the viewport and passes automated accessibility checks`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const dimensions = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map((node) => node.target),
      })),
    ).toEqual([]);
  });
}

test("briefing length, category, progress, completion, and reading preferences", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Demo edition", { exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("max", "6");
  await page.getByRole("button", { name: "1 min", exact: true }).click();
  await expect(page.getByRole("heading", { name: "The essentials" })).toHaveCount(0);
  await page.getByRole("button", { name: `Mark as read: ${feature}` }).click();
  await expect(
    page.getByRole("heading", { name: "You're all caught up. Go enjoy your day." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "5 min", exact: true }).click();
  await expect(page.getByText("1 / 6 read")).toBeVisible();
  await page.getByRole("button", { name: "Science", exact: true }).click();
  await expect(page.locator(".story-row")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: /Webb spots/ })).toBeVisible();
  await page.getByRole("button", { name: "10 min", exact: true }).click();
  await expect(page.locator(".story-row")).toHaveCount(7);
  await page.getByRole("link", { name: "Read the story", exact: true }).click();
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  await expect(page.getByText(/sparse experts and low-precision weights/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Introducing gpt-oss", exact: false }),
  ).toHaveAttribute("href", "https://openai.com/index/introducing-gpt-oss/");
  await page.getByRole("button", { name: `Bookmark ${feature}` }).click();
  await page.getByRole("button", { name: "Follow", exact: true }).click();
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: feature })).toBeVisible();
  await page.getByRole("button", { name: "Following (1)" }).click();
  await expect(page.getByRole("heading", { name: feature })).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Technical", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("textbox", { name: "First name" }).fill("Reader");
  await page.getByRole("combobox", { name: "Language and voice" }).selectOption("en-GB");
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Good .+, Reader\.$/ })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "1");
  const dark = await new AxeBuilder({ page }).withTags(["wcag2aa"]).analyze();
  expect(dark.violations).toEqual([]);
});

test("keyboard search, mobile navigation, Radar filters, and date range", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search by topic or title" }).fill("TWA 7");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Explore", exact: true })).toBeVisible();
  await expect(page.locator(".story-tile")).toHaveCount(1);
  await page.getByRole("button", { name: "AI", exact: true }).click();
  await expect(page.getByRole("heading", { name: "No matching stories" })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("button", { name: "Show more stories" }).click();
  await expect(page.locator(".story-tile")).toHaveCount(11);
  const desktop = info.project.name === "desktop";
  await page
    .getByRole("navigation", { name: desktop ? "Main navigation" : "Mobile navigation" })
    .getByRole("link", { name: "AI Radar" })
    .click();
  await page.getByRole("button", { name: "Tools", exact: true }).click();
  await expect(page.locator(".story-tile")).toHaveCount(2);
  if (desktop) {
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Catch Me Up" })
      .click();
  } else {
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Catch Me Up" }).click();
  }
  await page.getByRole("button", { name: "7 days", exact: true }).click();
  await expect(page.locator(".story-row")).toHaveCount(3);
  await page.getByRole("button", { name: "6 months", exact: true }).click();
  await expect(page.getByText(/10 stories through/)).toBeVisible();
  await page.getByRole("button", { name: "Show more stories" }).click();
  await page.getByRole("button", { name: `Mark as read: ${feature}` }).click();
  await page.getByRole("checkbox", { name: "Unread only" }).check();
  await expect(page.getByText(/9 stories through/)).toBeVisible();
});

test("Ask NXT answers, follows context, abstains, and retries", async ({ page }) => {
  await page.goto("/ask");
  await page.getByRole("button", { name: "Can gpt-oss run on a laptop?" }).click();
  await expect(page.getByText(/16 GB of memory/)).toBeVisible();
  await expect(page.getByRole("link", { name: /OpenAI · Introducing gpt-oss/ })).toHaveAttribute(
    "href",
    "https://openai.com/index/introducing-gpt-oss/",
  );
  await page.getByRole("textbox", { name: "Ask a question" }).fill("What are its limitations?");
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByText(/computer with enough memory may still be slow/i)).toBeVisible();
  await page.route("/api/ask", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page
    .getByRole("textbox", { name: "Ask a question" })
    .fill("What is the current price of Apple stock?");
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("The answer couldn’t load");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(/couldn’t find enough evidence/)).toBeVisible();
  await page.getByRole("button", { name: "Start new conversation" }).click();
  await expect(page.getByRole("heading", { name: "Start with a question" })).toBeVisible();
});

test("Radar benchmark switches metrics, links the report, and exposes a score table", async ({
  page,
}) => {
  await page.goto("/radar");
  const comparison = page.getByRole("region", { name: "GPT-5 launch benchmarks" });
  const science = comparison.getByRole("list", { name: "GPQA Diamond scores" });
  await expect(science.getByRole("listitem").nth(1)).toContainText("o3 scored 83.3%");
  await expect(comparison.getByRole("link", { name: "OpenAI’s benchmark report" })).toHaveAttribute(
    "href",
    "https://openai.com/index/introducing-gpt-5-for-developers/",
  );

  const coding = comparison.getByRole("button", { name: "Coding", exact: true });
  await coding.focus();
  await page.keyboard.press("Enter");
  await expect(coding).toHaveAttribute("aria-pressed", "true");
  await expect(comparison.getByRole("heading", { name: "SWE-bench Verified" })).toBeVisible();
  await expect(comparison.getByText(/evaluated 477 of the 500 tasks/)).toBeVisible();
  await comparison.getByText("View scores as a table", { exact: true }).click();
  const table = comparison.getByRole("table", { name: "SWE-bench Verified scores" });
  await expect(table.getByRole("row", { name: /GPT-5 mini/ })).toContainText("71.0%");
  await expect(table.getByRole("row", { name: /GPT-5 nano/ })).toContainText("54.7%");
  await page.getByRole("button", { name: "Toggle color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const dark = await new AxeBuilder({ page })
    .include(".model-comparison")
    .withTags(["wcag2aa"])
    .analyze();
  expect(dark.violations.map(({ id }) => id)).toEqual([]);
});

test("audio controls and share hand off to browser capabilities", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(public text: string) {}
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [{ lang: "en-US", localService: true }],
        speak: (utterance: SpeechSynthesisUtterance) => {
          document.documentElement.dataset.spoken = utterance.text;
        },
        pause: () => {
          document.documentElement.dataset.audioAction = "pause";
        },
        resume: () => {
          document.documentElement.dataset.audioAction = "resume";
        },
        cancel: () => {
          document.documentElement.dataset.audioAction = "cancel";
        },
      },
    });
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Listen to briefing" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-spoken",
    /OpenAI brings AI to your laptop/,
  );
  await page.getByRole("button", { name: "Pause audio" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-audio-action", "pause");
  await page.getByRole("button", { name: "Resume audio" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-audio-action", "resume");
  await page.getByRole("button", { name: "Stop audio" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-audio-action", "cancel");
  await page.getByRole("link", { name: "Read the story" }).click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-copied", /\/story\/gpt-oss$/);
});
