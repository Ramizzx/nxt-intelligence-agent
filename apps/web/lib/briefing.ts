import type { ReadingMode, Story } from "@nxt/schemas";
import type { Recommendation } from "./personalization";
import type { Duration } from "./reading";

export const briefingWordsPerMinute = 145;
const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export function textWithinBudget(
  story: Story,
  mode: ReadingMode,
  duration: Duration,
  budget: number,
) {
  const sections = [story.sections.what[mode], story.sections.why[mode]];
  if (duration === 10) sections.push(story.sections.how[mode], story.sections.limits[mode]);
  const source = sections.join(" ");
  let remaining = budget;
  const parts: string[] = [];
  for (const sentence of sentences.segment(source)) {
    const size = countWords(sentence.segment);
    if (size > remaining) break;
    if (size > 0) parts.push(sentence.segment.trim());
    remaining -= size;
  }
  if (parts.length) return parts.join(" ");
  return countWords(story.dek) <= budget ? story.dek : "";
}

export function briefingCopy(items: Recommendation[], mode: ReadingMode, duration: Duration) {
  const cap = duration * briefingWordsPerMinute;
  const note = "Your NXT briefing.";
  const available =
    cap - countWords(note) - items.reduce((sum, { story }) => sum + countWords(story.title), 0);
  let remaining = Math.max(0, available);
  const entries = items.map((item, index) => {
    const text = textWithinBudget(
      item.story,
      mode,
      duration,
      Math.floor(remaining / (items.length - index)),
    );
    remaining -= countWords(text);
    return { ...item, text };
  });
  const script = [note, ...entries.map(({ story, text }) => `${story.title}. ${text}`.trim())].join(
    " ",
  );
  const words = countWords(script);
  return {
    entries,
    script,
    words,
    minutes: Math.max(1, Math.ceil(words / briefingWordsPerMinute)),
  };
}

export function daysBefore(date: string, days: number) {
  const start = new Date(date);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return start.toISOString().slice(0, 10);
}
