import type { Catalog, Story } from "@nxt/schemas";
import type { Preferences } from "./reader";
import { bySlugs, type Duration } from "./reading";
import { includesTopic, normalizeTopic, type Profession } from "./reader-profile";

export type Recommendation = { story: Story; reasons: string[] };
export type CatchUpRecommendation = Recommendation & { change?: string; changeSources?: string[] };
type Ranked = Recommendation & {
  score: number;
  index: number;
  importance: number;
  usual: boolean;
  suppressed: boolean;
};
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

function importance(story: Story, catalog: Catalog) {
  if (story.editorial_score != null) return story.editorial_score;
  if (story.slug === catalog.feature) return 78;
  return story.category === "AI" || story.category === "Technology"
    ? 65
    : story.kind === "Research"
      ? 63
      : 52;
}

const professionKinds: Record<Profession, Story["kind"][]> = {
  "": [],
  engineering: ["Model", "Tool"],
  research: ["Research"],
  product: ["Tool"],
  business: ["Story"],
  student: ["Research", "Tool"],
};

export function storyTopicText(story: Story) {
  return [
    story.title,
    story.dek,
    story.category,
    ...story.tags,
    ...story.sources.map(({ publisher, title }) => `${publisher} ${title}`),
  ].join(" ");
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
  const bookmarks = new Set(
    reader.useActivity ? (personalization.sinceReset?.bookmarks ?? reader.bookmarks) : [],
  );
  const history = readSlugs(
    reader.useActivity ? (personalization.sinceReset?.read ?? reader.read) : {},
    context === "today" ? catalog.date : undefined,
  );
  const more = new Set(
    personalization.feedback.filter(({ choice }) => choice === "more").map(({ slug }) => slug),
  );
  const less = new Set(
    personalization.feedback.filter(({ choice }) => choice === "less").map(({ slug }) => slug),
  );
  const useful = personalization.usefulness
    .filter(({ choice }) => choice === "useful")
    .map(({ slug }) => slug);
  const unhelpful = personalization.usefulness
    .filter(({ choice }) => choice === "not-useful")
    .map(({ slug }) => slug);
  const usualCategories = new Set([...interests, ...reader.preferredCategories]);

  return candidates
    .map((story, index) => {
      const signals: Signal[] = [];
      if (context === "today" && catalog.feature === story.slug) {
        signals.push({ weight: 4, reason: "Selected by NXT for this edition." });
      }
      if (interests.includes(story.category)) {
        signals.push({ weight: 5, reason: `Matches your interest in ${story.category}.` });
      }
      if (reader.preferredCategories.includes(story.category)) {
        signals.push({ weight: 3, reason: `From your preferred ${story.category} category.` });
      }
      const text = storyTopicText(story);
      const company = reader.followedCompanies.find((value) => includesTopic(text, value));
      const topic = reader.followedTopics.find((value) => includesTopic(text, value));
      if (company) signals.push({ weight: 5, reason: `You follow ${company}.` });
      if (topic) signals.push({ weight: 5, reason: `You follow ${topic}.` });
      if (reader.followed.includes(story.slug))
        signals.push({ weight: 4, reason: "You follow this evolving story." });
      const model = reader.radarWatch.find(
        ({ name, id }) => includesTopic(text, name) || includesTopic(text, id),
      );
      if (model) signals.push({ weight: 3, reason: `You watch ${model.name}.` });
      if (professionKinds[reader.profession].includes(story.kind)) {
        signals.push({ weight: 1.5, reason: "Relevant to your selected profession." });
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
      if (history.has(story.slug)) {
        signals.push({ weight: -6, reason: "You already marked this story as read." });
      }
      const moreMatch = strongest(story, more, currentTopics);
      const usefulMatch = strongest(story, useful, currentTopics);
      const unhelpfulMatch = strongest(story, unhelpful, currentTopics);
      if (usefulMatch)
        signals.push({ weight: 2 * usefulMatch, reason: "Related to stories you found useful." });
      if (unhelpfulMatch)
        signals.push({
          weight: -2 * unhelpfulMatch,
          reason: "Related to stories you found less useful.",
        });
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

      const priority = importance(story, catalog);
      const age = Math.max(0, ageInDays(story, catalog));
      const novelty = age < 3 && !history.has(story.slug) && historyMatch < 1 ? 0.65 : 0;
      const editorial = (priority - 60) / 20 + Math.max(0, 2 - age / 28) + novelty;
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
      return {
        story,
        score,
        reasons,
        index,
        importance: priority,
        suppressed: less.has(story.slug),
        usual: usualCategories.has(story.category) || !!topic || !!company || !!model,
      };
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
  const ranked = rank(bySlugs(catalog.stories, [...slugs]), catalog, reader, "today");
  const selected = ranked.slice(0, limits[reader.duration]);
  if (
    reader.duration > 1 &&
    selected.length > 1 &&
    !selected.some(({ usual, importance: priority }) => !usual && priority >= 60)
  ) {
    const recentOutside = catalog.stories.filter((story) => {
      const age = ageInDays(story, catalog);
      return !slugs.has(story.slug) && age >= 0 && age < 7 && importance(story, catalog) >= 60;
    });
    const outside = [...ranked, ...rank(recentOutside, catalog, reader, "today")]
      .filter((item) => !item.suppressed && !item.usual && item.importance >= 60)
      .sort((left, right) => right.importance - left.importance || right.score - left.score)[0];
    if (outside)
      selected[selected.length - 1] = {
        ...outside,
        reasons: [
          "An important development outside your usual interests.",
          ...outside.reasons.slice(0, 2),
        ],
      };
  }
  return selected;
}

export function catchUpRecommendations(
  catalog: Catalog,
  reader: Preferences,
  range: { from: string; through: string; company?: string; topic?: string },
  unreadOnly: boolean,
): CatchUpRecommendation[] {
  const seen = unreadOnly ? readSlugs(reader.read) : new Set<string>();
  const candidates = catalog.stories.filter((story) => {
    return (
      story.published_at >= range.from &&
      story.published_at <= range.through &&
      !seen.has(story.slug) &&
      (!range.company || includesTopic(storyTopicText(story), range.company)) &&
      (!range.topic || includesTopic(storyTopicText(story), range.topic))
    );
  });
  const unique = new Map<string, Ranked>();
  const sources = new Set<string>();
  for (const item of rank(candidates, catalog, reader, "catch-up").sort(
    (left, right) =>
      right.story.published_at.localeCompare(left.story.published_at) || right.score - left.score,
  )) {
    const primary = item.story.sources[0]?.url.split("#")[0];
    const key = normalizeTopic(item.story.title);
    if (unique.has(key) || (primary && sources.has(primary))) continue;
    unique.set(key, item);
    if (primary) sources.add(primary);
  }
  return [...unique.values()]
    .sort((left, right) => right.score - left.score)
    .slice(0, 40)
    .sort(
      (left, right) =>
        left.story.published_at.localeCompare(right.story.published_at) || right.score - left.score,
    )
    .map(({ story, reasons }) => {
      const earlier = catalog.stories.filter(
        (old) =>
          old.published_at < story.published_at &&
          (normalizeTopic(old.title) === normalizeTopic(story.title) ||
            old.sources[0]?.url === story.sources[0]?.url),
      );
      const earlierClaims = new Set(
        earlier.flatMap(
          (old) => old.evidence?.claims.map(({ text }) => normalizeTopic(text)) ?? [],
        ),
      );
      const changed = earlierClaims.size
        ? story.evidence?.claims.find(({ text }) => !earlierClaims.has(normalizeTopic(text)))
        : undefined;
      return { story, reasons, change: changed?.text, changeSources: changed?.source_urls };
    });
}
