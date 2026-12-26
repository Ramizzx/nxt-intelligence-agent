import type { Story } from "@nxt/schemas";
import styles from "./story-visual.module.css";

export function linkedSources(story: Story, refs: string[]) {
  const urls = new Set(
    refs.flatMap((ref) =>
      ref.startsWith("s")
        ? [story.sources[Number(ref.slice(1)) - 1]?.url]
        : (story.evidence?.claims.find((claim) => claim.id === ref)?.source_urls ?? []),
    ),
  );
  return story.sources.filter((source) => urls.has(source.url));
}

export function VisualEvidence({
  story,
  refs,
  exclude,
}: {
  story: Story;
  refs: string[];
  exclude?: string;
}) {
  const sources = linkedSources(story, refs).filter((source) => source.url !== exclude);
  if (!sources.length) return null;
  return (
    <ul className={styles.evidence} role="list" aria-label="Evidence for this visual">
      {sources.map((source) => (
        <li key={source.url}>
          <a
            href={source.url}
            target="_blank"
            rel="noreferrer"
            title={source.title}
            aria-label={`${source.publisher}, evidence source ${story.sources.indexOf(source) + 1}`}
          >
            {source.publisher}
          </a>
        </li>
      ))}
    </ul>
  );
}
