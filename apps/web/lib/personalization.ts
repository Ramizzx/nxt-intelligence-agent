import type { Catalog, Story } from "@nxt/schemas";
import type { Preferences } from "./reader";
import { bySlugs, type Duration } from "./reading";

export type Recommendation = { story: Story; reasons: string[] };
type Ranked = Recommendation & { score: number; index: number };
type Signal = { weight: number; reason: string };
type Topic = Pick<Story, "slug" | "category" | "tags">;
type Context = "today" | "catch-up";
const limits: Record<Duration, number> = { 1: 1, 5: 6, 10: 8 };
const day = 86_400_000;

export function readSlugs(history: Preferences["read"], before?: string) {
  return new Set(
    Object.entries(history)
      .filter(([edition]) => before === undefined || edition < before)
      .flatMap(([, slugs]) => slugs),
  );
}

function similarity(story: Topic, other: Topic | undefined) {
  if (!other || other.slug === story.slug) return 0;
  const tags = new Set(other.tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean));
  if (story.tags.some((tag) => tags.has(tag.trim().toLowerCase()))) return 1;
  return story.category === other.category ? 0.4 : 0;
}

function strongest(story: Story, slugs: Iterable<string>, topics: Map<string, Topic>) {
  let match = 0;
  for (const slug of slugs) {
    match = Math.max(match, similarity(story, topics.get(slug)));
    if (match === 1) break;
  }
  return match;
}

function ageInDays(story: Story, catalog: Catalog) {
  return (Date.parse(catalog.date) - Date.parse(story.published_at)) / day;
}

function rank(
  candidates: Story[],
  catalog: Catalog,
  reader: Preferences,
  context: Context,
): Ranked[] {
  const { personalization, interests } = reader;
  const currentTopics = new Map<string, Topic>(
    personalization.topics.map((topic) => [topic.slug, topic]),
  );
  for (const story of catalog.stories) currentTopics.set(story.slug, story);
  const bookmarks = new Set(personalization.sinceReset?.bookmarks ?? reader.bookmarks);
  const history = readSlugs(
    personalization.sinceReset?.read ?? reader.read,
    context === "today" ? catalog.date : undefined,
  );
  const more = new Set(
    personalization.feedback.filter(({ choice }) => choice === "more").map(({ slug }) => slug),
  );
  const less = new Set(
    personalization.feedback.filter(({ choice }) => choice === "less").map(({ slug }) => slug),
  );

  return candidates
    .map((story, index) => {
      const signals: Signal[] = [];
      if (context === "today" && catalog.feature === story.slug) {
        signals.push({ weight: 4, reason: "Selected by NXT for this edition." });
      }
      if (interests.includes(story.category)) {
        signals.push({ weight: 5, reason: `Matches your interest in ${story.category}.` });
      }
      const saved = bookmarks.has(story.slug);
      const bookmarkMatch = strongest(story, bookmarks, currentTopics);
      if (saved) signals.push({ weight: 8, reason: "You bookmarked this story." });
      else if (bookmarkMatch) {
        signals.push({ weight: 3 * bookmarkMatch, reason: "Related to stories you bookmarked." });
      }
      const historyMatch = strongest(story, history, currentTopics);
      if (historyMatch) {
        signals.push({
          weight: 3 * historyMatch,
          reason:
            context === "today"
              ? "Related to stories you read in earlier editions."
              : "Related to stories you marked as read.",
        });
      }
      if (context === "catch-up" && history.has(story.slug)) {
        signals.push({ weight: -5, reason: "You already marked this story as read." });
      }
      const moreMatch = strongest(story, more, currentTopics);
      if (more.has(story.slug))
        signals.push({ weight: 9, reason: "You asked for more stories like this." });
      else if (moreMatch)
        signals.push({
          weight: 5 * moreMatch,
          reason: "Similar to stories you asked to see more of.",
        });
      const lessMatch = strongest(story, less, currentTopics);
      if (less.has(story.slug))
        signals.push({ weight: -30, reason: "You asked for less coverage like this." });
      else if (lessMatch)
        signals.push({
          weight: -6 * lessMatch,
          reason: "Similar to stories you asked to see less of.",
        });

      const editorial =
        context === "today"
          ? 0
          : Math.max(0, 4 - ageInDays(story, catalog) / 14) + (story.editorial_score ?? 0) / 100;
      const score = editorial + signals.reduce((sum, signal) => sum + signal.weight, 0);
      const reasons = signals
        .sort((left, right) => Math.abs(right.weight) - Math.abs(left.weight))
        .slice(0, 3)
        .map((signal) => signal.reason);
      if (reasons.length === 0)
        reasons.push(
          context === "today"
            ? "Part of NXT’s editorial briefing."
            : "Within your selected time window.",
        );
      return { story, score, reasons, index };
    })
    .sort(
      (left, right) =>
        right.score - left.score ||
        (context === "catch-up"
          ? right.story.published_at.localeCompare(left.story.published_at)
          : 0) ||
        left.index - right.index,
    );
}

export function todayRecommendations(catalog: Catalog, reader: Preferences): Recommendation[] {
  const slugs = new Set(
    catalog.feature ? [catalog.feature, ...catalog.essentials] : catalog.essentials,
  );
  return rank(bySlugs(catalog.stories, [...slugs]), catalog, reader, "today").slice(
    0,
    limits[reader.duration],
  );
}

export function catchUpRecommendations(
  catalog: Catalog,
  reader: Preferences,
  days: number,
  unreadOnly: boolean,
): Recommendation[] {
  const seen = unreadOnly ? readSlugs(reader.read) : new Set<string>();
  const candidates = catalog.stories.filter((story) => {
    const age = ageInDays(story, catalog);
    return age >= 0 && age < days && !seen.has(story.slug);
  });
  return rank(candidates, catalog, reader, "catch-up");
}
