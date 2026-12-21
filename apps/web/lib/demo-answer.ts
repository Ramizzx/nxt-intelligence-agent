import type { AskRequest, AskResponse, Story } from "@nxt/schemas";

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

export function demoAnswer(request: AskRequest, stories: readonly Story[]): AskResponse {
  const question = request.question.toLowerCase();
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
  const best = scoped ? (ranked[0]?.score >= 3 ? ranked[0].story : context) : undefined;
  if (!best)
    return {
      answer:
        "I couldn’t find enough evidence in this edition to answer that. Try asking about a story in the briefing.",
      citations: [],
      matched_story: null,
      status: "insufficient_evidence",
    };

  let section: keyof Story["sections"] = "what";
  if (/\b(limit|limits|limitations|uncertain|uncertainty|risks?|reliable)\b/.test(question))
    section = "limits";
  else if (/\b(why|matter|benefits?|so what)\b/.test(question)) section = "why";
  else if (/\b(how (can i|do i|to)|try|install|start using)\b/.test(question)) section = "action";
  else if (/\b(how|laptop|memory|hardware|need|works?|offline)\b/.test(question)) section = "how";

  return {
    answer: best.sections[section][request.mode],
    citations: best.sources.map((source) => ({ ...source, story_slug: best.slug })),
    matched_story: best.slug,
    status: "answered",
  };
}
