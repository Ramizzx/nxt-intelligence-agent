import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Download } from "@playwright/test";

async function png(download: Download, width: number, height: number) {
  const stream = await download.createReadStream();
  expect(stream).toBeTruthy();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const data = Buffer.concat(chunks);
  expect(data.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect(data.readUInt32BE(16)).toBe(width);
  expect(data.readUInt32BE(20)).toBe(height);
  expect(data.length).toBeGreaterThan(10_000);
}

test("the workflow plays, pauses, and supports reduced-motion manual navigation", async ({
  page,
}) => {
  await page.goto("/story/notebooklm-video");
  const workflow = page.getByRole("region", { name: "From reading material to narrated slides" });
  await workflow.getByRole("button", { name: "Play animation" }).click();
  await expect(workflow.getByText("Step 2 of 3")).toBeVisible();
  await workflow.getByRole("button", { name: "Pause animation" }).click();
  await workflow.getByRole("button", { name: "Next step" }).click();
  await expect(workflow.getByRole("heading", { name: "Review narrated slides" })).toBeVisible();
  await expect(workflow.getByRole("link", { name: /Google/ }).first()).toHaveAttribute(
    "href",
    /blog\.google/,
  );

  await page.emulateMedia({ reducedMotion: "reduce" });
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  await page.goto("/story/gemini-flash");
  const concept = page.getByRole("region", { name: "What a thinking budget changes" });
  await expect(concept.getByRole("button", { name: "Play animation" })).toHaveCount(0);
  const next = concept.getByRole("button", { name: "Next step" });
  await expect(next).toBeEnabled();
  await next.press("Enter");
  await expect(concept.getByRole("heading", { name: "Set the thinking budget" })).toBeVisible();
  const access = await new AxeBuilder({ page })
    .include("#story-visual")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(access.violations.map(({ id }) => id)).toEqual([]);
  expect(browserErrors).toEqual([]);
});

test("comparisons, architecture, timelines and documentary evidence are interactive", async ({
  page,
}) => {
  await page.goto("/story/gpt-oss");
  const comparison = page.getByRole("region", { name: "Where does the model run?" });
  await comparison.getByRole("button", { name: "Local inference" }).click();
  await expect(comparison.getByRole("heading", { name: "Local inference" })).toBeVisible();
  await expect(
    comparison.getByText(/compatible runner loads the downloaded weights/),
  ).toBeVisible();

  await page.goto("/story/apple-foundation-models");
  const arch = page.getByRole("group", { name: "Architecture components" });
  await arch.getByRole("button", { name: "On-device model" }).focus();
  await page.keyboard.press("Enter");
  await expect(arch.getByRole("button", { name: "On-device model" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("heading", { name: "On-device model", exact: true })).toBeVisible();
  await expect(page.getByText("Runs inference locally", { exact: true })).toBeVisible();

  await page.goto("/story/genie-3");
  const timeline = page.getByRole("list", { name: "Technology milestones" });
  await timeline.getByRole("button", { name: /Genie 2/ }).click();
  await expect(timeline.locator("button[aria-pressed='true'] time")).toHaveAttribute(
    "datetime",
    "2024-12-04",
  );
  await expect(page.getByRole("heading", { name: "Genie 2", exact: true })).toBeVisible();

  await page.goto("/story/crane-clean-energy");
  const map = page.getByRole("group", { name: "Knowledge map topics" });
  await map.getByRole("button", { name: "Regulatory review" }).click();
  await expect(page.getByText("Restart conditions", { exact: true })).toBeVisible();

  await page.goto("/story/blue-ghost");
  const steps = page.getByRole("region", { name: "How the cameras studied lunar dust" });
  await steps.getByRole("button", { name: "Next step" }).click();
  await expect(
    steps.getByRole("heading", { name: "Cameras capture the interaction" }),
  ).toBeVisible();

  await page.goto("/story/webb-twa-7");
  const media = page.getByRole("region", { name: "Find the candidate planet in the observation" });
  await expect(media.getByText("Documentary observation")).toBeVisible();
  const photo = media.getByRole("img", { name: /TWA 7 observation/ });
  await photo.scrollIntoViewIfNeeded();
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expect(
    media.getByRole("link", { name: "ESA/Webb, NASA, CSA, A.M. Lagrange, M. Zamani (ESA/Webb)" }),
  ).toHaveAttribute("href", "https://esawebb.org/images/weic2512/");
  await expect(media.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute(
    "href",
    "https://creativecommons.org/licenses/by/4.0/",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("the story benchmark draws verified scores and supports model inspection", async ({
  page,
}) => {
  await page.goto("/story/gpt-5");
  const chart = page.getByRole("region", { name: "GPT-5 launch benchmarks" });
  await chart.scrollIntoViewIfNeeded();
  await expect(chart.locator(".recharts-bar-rectangle rect")).toHaveCount(5);
  await chart.getByLabel("Inspect model").selectOption("o3");
  await expect(chart.getByText("o3 · 83.3%", { exact: true })).toBeVisible();
  await chart.getByRole("button", { name: "Coding", exact: true }).click();
  await expect(chart.getByText("o3 · 69.1%", { exact: true })).toBeVisible();
  await chart.getByText("View scores as a table", { exact: true }).click();
  await expect(chart.getByRole("table", { name: "SWE-bench Verified scores" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("both social layouts export monochrome PNG files with the right dimensions", async ({
  page,
}) => {
  await page.goto("/story/gpt-oss");
  await page.getByRole("button", { name: "Social card" }).click();
  const dialog = page.getByRole("dialog", { name: "Share an intelligence card" });
  await expect(dialog.getByRole("listitem")).toHaveCount(3);
  await expect(dialog.getByText(/Sources · OpenAI/)).toBeAttached();
  const button = dialog.getByRole("button", { name: "Download PNG" });
  await expect(button).toBeEnabled();
  const canvas = dialog.locator("canvas");
  const pixels = await canvas.evaluate((element: HTMLCanvasElement) => {
    const pixels = element.getContext("2d")!.getImageData(0, 0, element.width, element.height).data;
    let hasInk = false;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (pixels[offset] !== pixels[offset + 1] || pixels[offset] !== pixels[offset + 2])
        return "color";
      hasInk ||= pixels[offset] < 100 && pixels[offset + 3] === 255;
    }
    return hasInk ? "monochrome" : "blank";
  });
  expect(pixels).toBe("monochrome");
  const [square] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(square.suggestedFilename()).toBe("nxt-gpt-oss-linkedin.png");
  await png(square, 1200, 1200);
  await dialog.getByRole("button", { name: "X landscape" }).click();
  await expect(button).toBeEnabled();
  const [wide] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(wide.suggestedFilename()).toBe("nxt-gpt-oss-x.png");
  await png(wide, 1600, 900);
  await dialog.getByRole("button", { name: "Close social card" }).click();
  await expect(dialog).not.toBeVisible();
});
