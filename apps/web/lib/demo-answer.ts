import type { AskBlock, AskRequest, AskResponse, RadarEntry, Story } from "@nxt/schemas";
import {
  latestSnapshot,
  matchedBenchmarks,
  matchedPrices,
  rateScope,
  rateText,
  scoreText,
} from "./radar";

const stop = new Set(
  "about after also are can could did does for from have how into its make more need new now one should show than that the their them there these they thing this use was were what when where which who why will with would you your tell help please much kind model models story stories work works happened matter compare does has latest today".split(
    " ",
  ),
);
function terms(text: string) {
  const normalized = text.toLowerCase();
  const words = normalized.match(/[a-z0-9]{3,}/g) ?? [];
  const compounds = normalized.match(/[a-z0-9]{2,}(?:-[a-z0-9]+)+/g) ?? [];
  return new Set([...words, ...compounds].filter((item) => !stop.has(item)));
}

type Source = AskResponse["citations"][number];
type Passage = { kind: AskBlock["kind"]; text: string; sources: Source[] };

function answer(
  passages: Passage[],
  matched_story: string | null = null,
  model_ids: string[] = [],
  follow_ups: string[] = [],
): AskResponse {
  const citations: Source[] = [];
  const blocks = passages.map(({ sources, ...block }) => ({
    ...block,
    citations: sources.map((source) => {
      const existing = citations.findIndex(
        (item) =>
          item.url === source.url &&
          item.story_slug === source.story_slug &&
          item.model_id === source.model_id,
      );
      return existing >= 0 ? existing + 1 : citations.push(source);
    }),
  }));
  return {
    answer: blocks
      .map(({ text }) => text)
      .join("\n\n")
      .slice(0, 3000),
    blocks,
    citations,
    matched_story,
    model_ids,
    follow_ups,
    status: citations.length ? "answered" : "insufficient_evidence",
  };
}

function storySources(story: Story): Source[] {
  return story.sources
    .slice(0, 4)
    .map((source) => ({ ...source, story_slug: story.slug, story_date: story.published_at }));
}

function radarSources(entry: RadarEntry, refs: string[]): Source[] {
  const snapshot = latestSnapshot(entry);
  return refs.map((id) => {
    const source = snapshot.sources[id];
    return { ...source, model_id: entry.id, source_date: source.published_on, origin: source.kind };
  });
}

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function radarMatches(question: string, entries: RadarEntry[], context: string[]) {
  let remaining = ` ${normalize(question)} `;
  const matched: RadarEntry[] = [];
  for (const entry of [...entries].sort(
    (left, right) =>
      latestSnapshot(right).identity.value.name.length -
      latestSnapshot(left).identity.value.name.length,
  )) {
    const name = ` ${normalize(latestSnapshot(entry).identity.value.name)} `;
    const key = ` ${normalize(entry.id)} `;
    if (remaining.includes(name) || remaining.includes(key)) {
      matched.push(entry);
      remaining = remaining.replace(name, " ").replace(key, " ");
    }
  }
  return matched.length
    ? matched.slice(0, 2)
    : /\b(their|them|both|those|it)\b/.test(question)
      ? entries.filter(({ id }) => context.includes(id)).slice(0, 2)
      : [];
}

function demoComparison(entries: RadarEntry[]): AskResponse {
  if (entries.length !== 2 || entries.some(({ kind }) => kind !== "model"))
    return answer([
      {
        kind: "uncertainty",
        text: "I couldn’t find enough evidence for two verified model profiles. Use exact names from AI Radar.",
        sources: [],
      },
    ]);
  const [left, right] = entries;
  const a = latestSnapshot(left);
  const b = latestSnapshot(right);
  const [first, second] = [a.identity.value.name, b.identity.value.name];
  const passages: Passage[] = entries.map((entry) => {
    const profile = latestSnapshot(entry);
    return {
      kind: "facts",
      text: `${profile.identity.value.name} · ${profile.identity.value.provider}. Released ${profile.release.value}.`,
      sources: radarSources(entry, profile.release.refs),
    };
  });
  if (a.context && b.context && a.context.value.scope === b.context.value.scope)
    passages.push({
      kind: "facts",
      text: `Documented ${a.context.value.scope}: ${first} ${a.context.value.tokens} tokens. ${second} ${b.context.value.tokens} tokens.`,
      sources: [...radarSources(left, a.context.refs), ...radarSources(right, b.context.refs)],
    });
  for (const { price, other } of matchedPrices(a, b).slice(0, 4)) {
    if (a.prices && b.prices)
      passages.push({
        kind: "facts",
        text: `${rateScope(price)}. ${first} ${rateText(price, "en-US")} as of ${a.as_of}. ${second} ${rateText(other, "en-US")} as of ${b.as_of}.`,
        sources: [...radarSources(left, a.prices.refs), ...radarSources(right, b.prices.refs)],
      });
  }
  const benchmarks = matchedBenchmarks(a, b);
  if (!benchmarks.length)
    passages.push({
      kind: "uncertainty",
      text: "These profiles have no benchmark scores from a matching evaluation.",
      sources: [],
    });
  for (const { item, other } of benchmarks.slice(0, 2))
    passages.push({
      kind: "facts",
      text: `${item.value.name}: ${first} ${scoreText(item.value, "en-US")}. ${second} ${scoreText(other.value, "en-US")}. ${item.value.methodology}`,
      sources: [...radarSources(left, item.refs), ...radarSources(right, other.refs)],
    });
  return answer(
    passages,
    null,
    entries.map(({ id }) => id),
    ["What are their limitations?"],
  );
}

export function demoAnswer(
  request: AskRequest,
  stories: readonly Story[],
  entries: RadarEntry[],
  today: string,
): AskResponse {
  const question = request.question.toLowerCase();
  if (/\b(compare|versus|vs\.?|side.by.side)\b/.test(question))
    return demoComparison(radarMatches(question, entries, request.context_models));
  if (/\b(learn|learning|upskill)\b/.test(question)) {
    return answer(
      [
        {
          kind: "analysis",
          text: "Start with search fundamentals. Build a small text index and evaluate relevance before tuning.",
          sources: [
            {
              publisher: "PostgreSQL",
              title: "Controlling text search",
              url: "https://www.postgresql.org/docs/current/textsearch-controls.html",
              origin: "documentation",
            },
          ],
        },
        {
          kind: "analysis",
          text: "Practice vector retrieval and measure recall. Then use typed graphs to build bounded multi-step workflows.",
          sources: [
            {
              publisher: "pgvector",
              title: "pgvector search and indexes",
              url: "https://github.com/pgvector/pgvector",
              origin: "documentation",
            },
            {
              publisher: "LangChain",
              title: "LangGraph overview",
              url: "https://docs.langchain.com/oss/python/langgraph/overview",
              origin: "documentation",
            },
          ],
        },
      ],
      null,
      [],
      ["What AI tools could help my startup?"],
    );
  }
  if (/\b(bookmarks?|reading list|saved stories)\b/.test(question))
    return answer([
      {
        kind: "uncertainty",
        text: "Connect your bookmarks from a signed-in account to search them.",
        sources: [],
      },
    ]);
  const modelQuestion =
    /\b(context window|benchmark|pricing|price|license|modalities|api availability|model profile)\b/.test(
      question,
    ) ||
    (request.context_models.length > 0 && /\b(it|their|both)\b/.test(question));
  if (modelQuestion) {
    const models = radarMatches(question, entries, request.context_models);
    if (models.length)
      return answer(
        models.flatMap((entry): Passage[] => {
          const item = latestSnapshot(entry);
          const result: Passage[] = [
            {
              kind: "facts",
              text: `${item.identity.value.name} · Released ${item.release.value}.`,
              sources: radarSources(entry, item.release.refs),
            },
          ];
          if (/limit/.test(question) && item.limitations)
            result.push({
              kind: "uncertainty",
              text: item.limitations.value.join(" "),
              sources: radarSources(entry, item.limitations.refs),
            });
          if (/price|pricing|cost/.test(question))
            result.push(
              item.prices
                ? {
                    kind: "facts",
                    text: item.prices.value
                      .map((price) => `${rateText(price, "en-US")} · ${rateScope(price)}`)
                      .join(". "),
                    sources: radarSources(entry, item.prices.refs),
                  }
                : {
                    kind: "uncertainty",
                    text: "The verified profile does not document pricing.",
                    sources: [],
                  },
            );
          if (/context/.test(question) && item.context)
            result.push({
              kind: "facts",
              text: `${item.context.value.tokens} tokens · ${item.context.value.scope}`,
              sources: radarSources(entry, item.context.refs),
            });
          if (/license/.test(question) && item.license)
            result.push({
              kind: "facts",
              text: item.license.value,
              sources: radarSources(entry, item.license.refs),
            });
          if (/\bapi\b/.test(question))
            result.push(
              item.api
                ? {
                    kind: "facts",
                    text: item.api.value,
                    sources: radarSources(entry, item.api.refs),
                  }
                : {
                    kind: "uncertainty",
                    text: "The verified profile does not document a developer API.",
                    sources: [],
                  },
            );
          if (/modalit/.test(question)) {
            for (const [label, field] of [
              ["Input", item.inputs],
              ["Output", item.outputs],
            ] as const)
              result.push(
                field
                  ? {
                      kind: "facts",
                      text: `${label} modalities: ${field.value.join(", ")}.`,
                      sources: radarSources(entry, field.refs),
                    }
                  : {
                      kind: "uncertainty",
                      text: `${label} modalities are undocumented.`,
                      sources: [],
                    },
              );
          }
          if (/benchmark/.test(question))
            for (const metric of item.benchmarks.slice(0, 2))
              result.push({
                kind: "facts",
                text: `${metric.value.name}: ${scoreText(metric.value, "en-US")}. ${metric.value.methodology}`,
                sources: radarSources(entry, metric.refs),
              });
          return result;
        }),
        null,
        models.map(({ id }) => id),
        ["What are their limitations?"],
      );
  }
  if (
    /\b(startup|my company|my team)\b/.test(question) &&
    /\b(tools?|recommend|help)\b/.test(question)
  ) {
    const tools = entries.filter(
      (entry) => entry.kind !== "model" && latestSnapshot(entry).release.value <= today,
    );
    return answer(
      tools.flatMap((entry): Passage[] => {
        const profile = latestSnapshot(entry);
        if (!profile.guidance) return [];
        return [
          {
            kind: "analysis",
            text: `${profile.identity.value.name}. ${profile.guidance.value.use_cases.join(" ")}`,
            sources: radarSources(entry, profile.guidance.refs),
          },
        ];
      }),
      null,
      tools.map(({ id }) => id),
    );
  }
  const days = /\b(?:last|past|previous)\s+(\d{1,3})\s+(day|week)s?\b/.exec(question);
  const since = new Date(today);
  let until = today;
  if (days)
    since.setUTCDate(
      since.getUTCDate() -
        Math.max(0, Math.min(365, Number(days[1]) * (days[2] === "week" ? 7 : 1)) - 1),
    );
  else if (question.includes("this month")) since.setUTCDate(1);
  else if (question.includes("last month")) {
    since.setUTCDate(0);
    until = since.toISOString().slice(0, 10);
    since.setUTCDate(1);
  } else if (question.includes("yesterday")) {
    since.setUTCDate(since.getUTCDate() - 1);
    until = since.toISOString().slice(0, 10);
  } else if (!question.includes("today")) since.setUTCDate(since.getUTCDate() - 6);
  const start = since.toISOString().slice(0, 10);
  const within = (value: string) => value >= start && value <= until;
  const noNews: Passage = {
    kind: "uncertainty",
    text: `I couldn’t find enough evidence for ${start} through ${until} in NXT’s verified catalog.`,
    sources: [],
  };
  if (
    /\b(models?|releases?)\b/.test(question) &&
    /\b(released|releases|new|latest|this month|last month)\b/.test(question)
  ) {
    const models = entries
      .filter((entry) => entry.kind === "model" && within(latestSnapshot(entry).release.value))
      .sort((left, right) =>
        latestSnapshot(right).release.value.localeCompare(latestSnapshot(left).release.value),
      )
      .slice(0, 5);
    return answer(
      models.length
        ? models.map((entry) => {
            const item = latestSnapshot(entry);
            return {
              kind: "facts",
              text: `${item.release.value} · ${item.identity.value.name} (${item.identity.value.provider}).`,
              sources: radarSources(entry, item.release.refs),
            };
          })
        : [noNews],
      null,
      models.slice(0, 4).map(({ id }) => id),
      ["Compare GPT-5 and GPT-5 mini."],
    );
  }
  if (
    /\b(catch me up|brief me|what happened|headlines|latest news|top stories)\b/.test(question) &&
    !question.includes("this story")
  ) {
    const matched = stories
      .filter(
        (story) =>
          within(story.published_at) && (!/\bai\b/.test(question) || story.category === "AI"),
      )
      .sort((left, right) => right.published_at.localeCompare(left.published_at))
      .slice(0, 5);
    return answer(
      matched.length
        ? matched.map((story) => ({
            kind: "facts",
            text: `${story.published_at} · ${story.title}. ${story.sections.what.simple}`,
            sources: storySources(story),
          }))
        : [noNews],
      matched[0]?.slug,
      [],
      ["Catch me up on the last 14 days."],
    );
  }
  const research = /\b(paper|research study|arxiv|doi\.org)\b/.test(question);
  if (research) stories = stories.filter((story) => story.kind === "Research");
  const url = request.question.match(/https:\/\/[^\s<>"']+/)?.[0]?.replace(/[.,);]+$/, "");
  const query = terms(question);
  const ranked = stories
    .map((story) => {
      const names = terms([story.slug, story.title, ...story.tags].join(" "));
      const copy = terms(`${story.dek} ${story.sections.what.simple}`);
      const score = [...query].reduce(
        (total, word) => total + (names.has(word) ? 3 : Number(copy.has(word))),
        0,
      );
      return { story, score };
    })
    .sort((left, right) => right.score - left.score);
  const context = /\b(it|its|this|that|they|their|them)\b/.test(question)
    ? stories.find((item) => item.slug === request.context_slug)
    : undefined;
  const scoped = !/\b(current|live|today's)\s+(price|score|weather|stock|exchange rate)/.test(
    question,
  );
  const best = scoped
    ? url
      ? stories.find((story) => story.sources.some((source) => source.url === url))
      : ranked[0]?.score >= 3
        ? ranked[0].story
        : context
    : undefined;
  if (!best)
    return answer([
      {
        kind: "uncertainty",
        text: research
          ? "I couldn’t find enough evidence about that paper. Try a title or source link from a verified NXT research story."
          : "I couldn’t find enough evidence in this edition to answer that. Try asking about a story in the briefing.",
        sources: [],
      },
    ]);

  let section: keyof Story["sections"] = "what";
  if (/\b(limit|limits|limitations|uncertain|uncertainty|risks?|reliable)\b/.test(question))
    section = "limits";
  else if (/\b(why|matter|benefits?|so what)\b/.test(question)) section = "why";
  else if (/\b(how (can i|do i|to)|try|install|start using)\b/.test(question)) section = "action";
  else if (/\b(how|laptop|memory|hardware|need|works?|offline)\b/.test(question)) section = "how";

  if (research) section = "how";
  if (/\b(timeline|chronology|milestones)\b/.test(question)) {
    const milestones = best.evidence?.claims.filter((claim) => claim.milestone) ?? [];
    if (milestones.length)
      return answer(
        milestones.slice(0, 5).map((claim) => ({
          kind: "facts",
          text: `${claim.milestone} · ${claim.text}`,
          sources: storySources(best).filter((item) => claim.source_urls.includes(item.url)),
        })),
        best.slug,
      );
  }
  return answer(
    [
      {
        kind:
          section === "limits"
            ? "uncertainty"
            : section === "why" || section === "action"
              ? "analysis"
              : "facts",
        text: best.sections[section][research ? "simple" : request.mode],
        sources: storySources(best),
      },
    ],
    best.slug,
    [],
    ["How does it work?", "Why does it matter?", "What are its limitations?"],
  );
}
