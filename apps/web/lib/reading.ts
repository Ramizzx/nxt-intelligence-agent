import type { Catalog, Category, Story } from "@nxt/schemas";

export type Duration = 1 | 5 | 10;
export type Locale = "en-US" | "en-GB";
const storyLimits: Record<Duration, number> = { 1: 1, 5: 6, 10: 8 };

export function bySlugs(stories: readonly Story[], slugs: readonly string[]) {
  const index = new Map(stories.map((story) => [story.slug, story]));
  return slugs.flatMap((slug) => index.get(slug) ?? []);
}

export function getBriefing(catalog: Catalog, duration: Duration, interests: readonly Category[]) {
  const essentials = bySlugs(catalog.stories, catalog.essentials).sort(
    (left, right) =>
      Number(interests.includes(right.category)) - Number(interests.includes(left.category)),
  );
  const feature = catalog.feature ? bySlugs(catalog.stories, [catalog.feature]) : [];
  return [...feature, ...essentials].slice(0, storyLimits[duration]);
}

export function formatDate(date: string, locale: Locale, long = false) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    ...(long
      ? { weekday: "long", month: "long", day: "numeric", year: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" }),
  }).format(new Date(date));
}

export function matchesStory(story: Story, query: string) {
  return [
    story.title,
    story.dek,
    story.category,
    ...story.tags,
    ...story.sources.map((item) => item.publisher),
  ]
    .join(" ")
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}
