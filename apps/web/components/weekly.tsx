"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeading } from "@nxt/ui";
import type { Catalog } from "@nxt/schemas";
import { daysBefore } from "@/lib/briefing";
import { catchUpRecommendations } from "@/lib/personalization";
import { formatDate } from "@/lib/reading";
import { useReader } from "@/lib/reader";
import { includesTopic } from "@/lib/reader-profile";
import { EditionBadge } from "./today";

const resources = [
  {
    name: "Text search in PostgreSQL",
    source: "PostgreSQL documentation",
    url: "https://www.postgresql.org/docs/current/textsearch-controls.html",
    tags: ["search", "database", "retrieval"],
    professions: ["engineering", "research"],
    categories: ["Technology", "AI"],
    note: "Build a small index over a document collection and label results for a few queries.",
  },
  {
    name: "Vector retrieval",
    source: "pgvector documentation",
    url: "https://github.com/pgvector/pgvector",
    tags: ["embeddings", "retrieval", "search", "vector"],
    professions: ["engineering", "research"],
    categories: ["AI", "Science"],
    note: "Compare exact and approximate search on the same set of queries.",
  },
  {
    name: "Stateful AI workflows",
    source: "LangGraph documentation",
    url: "https://docs.langchain.com/oss/python/langgraph/overview",
    tags: ["agents", "ai", "workflows"],
    professions: ["engineering", "student"],
    categories: ["AI"],
    note: "Build a small graph with an explicit stop condition and test a failure in one step.",
  },
  {
    name: "Web accessibility",
    source: "W3C Web Accessibility Initiative",
    url: "https://www.w3.org/WAI/fundamentals/accessibility-intro/",
    tags: ["design", "accessibility", "web"],
    professions: ["product", "student"],
    categories: ["Technology", "Entertainment"],
    note: "Audit a reading flow using keyboard navigation and text resizing.",
  },
  {
    name: "AI risk management",
    source: "NIST",
    url: "https://www.nist.gov/itl/ai-risk-management-framework",
    tags: ["governance", "risk", "evaluation"],
    professions: ["business", "product", "research"],
    categories: ["Business", "AI"],
    note: "List the failure modes of one use case and decide how to measure them.",
  },
];

export function LearningRecommendations() {
  const reader = useReader();
  const personalized = resources
    .map((resource, index) => {
      const topic = reader.followedTopics.find((value) =>
        resource.tags.some((tag) => includesTopic(tag, value)),
      );
      const category = [...reader.preferredCategories, ...reader.interests].find((value) =>
        resource.categories.includes(value),
      );
      const profession = resource.professions.includes(reader.profession);
      return {
        ...resource,
        index,
        score: Number(!!topic) * 4 + Number(profession) * 3 + Number(!!category),
        reason: topic
          ? `You follow ${topic}.`
          : profession
            ? "Relevant to your selected profession."
            : category
              ? `Builds on your interest in ${category}.`
              : "A foundation for understanding technology.",
      };
    })
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, 3);
  return (
    <section className="reader-card" aria-labelledby="personal-learning">
      <h2 id="personal-learning">What to learn next</h2>
      <ul className="learning-list">
        {personalized.map(({ name, source, note, url, reason }) => (
          <li key={url}>
            <a className="text-link" href={url}>
              {name} <ArrowRight size={14} aria-hidden="true" />
            </a>
            <p>{note}</p>
            <small>
              {source} · {reason}
            </small>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WeeklyReport({ catalog }: { catalog: Catalog }) {
  const reader = useReader();
  const from = daysBefore(catalog.date, 7);
  const stories = catchUpRecommendations(catalog, reader, { from, through: catalog.date }, false);
  return (
    <>
      <PageHeading
        title="Weekly intelligence report"
        eyebrow={<EditionBadge mode={catalog.mode} />}
      >
        {formatDate(from, reader.locale)} through {formatDate(catalog.date, reader.locale)} ·{" "}
        {stories.length} verified developments
      </PageHeading>
      <section className="reader-card" aria-labelledby="weekly-developments">
        <h2 id="weekly-developments">The week in order</h2>
        {stories.length ? (
          <ol className="weekly-list">
            {stories.map(({ story, change }) => (
              <li key={story.slug}>
                <time dateTime={story.published_at}>
                  {formatDate(story.published_at, reader.locale)}
                </time>
                <h3>
                  <Link className="text-link" href={`/story/${story.slug}`}>
                    {story.title}
                  </Link>
                </h3>
                <p>{change ?? story.sections.what[reader.mode]}</p>
                <ul className="weekly-sources">
                  {story.sources.slice(0, 2).map((source) => (
                    <li key={source.url}>
                      <a href={source.url} className="text-link">
                        {source.publisher} · {source.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        ) : (
          <p>No verified developments are available for this week.</p>
        )}
      </section>
      <LearningRecommendations />
    </>
  );
}
