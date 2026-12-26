"use client";

import { useState } from "react";
import { ArrowDownWideNarrow, Radar, Search } from "lucide-react";
import { EmptyState, PageHeading, Segments } from "@nxt/ui";
import type { Catalog, Category, Story } from "@nxt/schemas";
import { matchesStory } from "@/lib/reading";
import { EditionBadge } from "./today";
import { StoryTile, TopicFilters } from "./stories";
import { BenchmarkChart } from "./visuals/benchmark";

const perPage = 6;

export function ExploreView({ catalog, initial }: { catalog: Catalog; initial: string }) {
  const [query, setQuery] = useState(initial);
  const [category, setCategory] = useState<Category | "All">("All");
  const [sort, setSort] = useState("newest");
  const [limit, setLimit] = useState(perPage);
  const results = catalog.stories
    .filter(
      (story) => (category === "All" || category === story.category) && matchesStory(story, query),
    )
    .sort((left, right) =>
      sort === "newest"
        ? right.published_at.localeCompare(left.published_at)
        : left.published_at.localeCompare(right.published_at),
    );

  function reset() {
    setQuery("");
    setCategory("All");
    setLimit(perPage);
  }

  return (
    <>
      <PageHeading title="Explore" eyebrow={<EditionBadge mode={catalog.mode} />}>
        Make time for the topics you’re curious about.
      </PageHeading>
      <div className="explore-controls">
        <label className="search-input">
          <Search size={19} aria-hidden="true" />
          <span className="sr-only">Search the edition</span>
          <input
            maxLength={120}
            type="search"
            placeholder="Search by topic or title"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(perPage);
            }}
          />
        </label>
        <label className="sort-control">
          <ArrowDownWideNarrow size={17} aria-hidden="true" />
          <span className="sr-only">Sort stories</span>
          <select
            value={sort}
            onChange={(event) => {
              setSort(event.target.value);
              setLimit(perPage);
            }}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </div>
      <TopicFilters
        value={category}
        onChange={(value) => {
          setCategory(value);
          setLimit(perPage);
        }}
      />
      <p className="result-count" aria-live="polite">
        {results.length} {results.length === 1 ? "story" : "stories"}
      </p>
      {results.length > 0 ? (
        <>
          <div className="tile-grid explore-results">
            {results.slice(0, limit).map((story) => (
              <StoryTile key={story.slug} story={story} compactOnMobile />
            ))}
          </div>
          {results.length > limit && (
            <div className="show-more">
              <button
                className="button secondary"
                onClick={() => setLimit((previous) => previous + perPage)}
              >
                Show more stories
              </button>
            </div>
          )}
        </>
      ) : (
        <EmptyState icon={<Search size={27} />} title="No matching stories">
          <p>Try a broader search or another topic.</p>
          <button className="button secondary" onClick={reset}>
            Clear filters
          </button>
        </EmptyState>
      )}
    </>
  );
}

const radarKinds = ["All", "Model", "Tool", "Research"] as const;

export function RadarView({ catalog }: { catalog: Catalog }) {
  const [kind, setKind] = useState<(typeof radarKinds)[number]>("All");
  const [limit, setLimit] = useState(perPage);
  const benchmark = catalog.stories.find((story) => story.visual?.type === "benchmark");
  const feed: Story[] = catalog.stories
    .filter(
      (story) =>
        ["AI", "Technology"].includes(story.category) &&
        story.kind !== "Story" &&
        (kind === "All" || story.kind === kind),
    )
    .sort((left, right) => right.published_at.localeCompare(left.published_at));
  return (
    <>
      <PageHeading title="AI Radar" eyebrow={<EditionBadge mode={catalog.mode} />}>
        Keep up with model releases, new tools, and AI research.
      </PageHeading>
      {benchmark?.visual?.type === "benchmark" && (
        <BenchmarkChart story={benchmark} visual={benchmark.visual} />
      )}
      <section className="radar-feed" aria-labelledby="radar-feed-heading">
        <div className="section-heading">
          <h2 id="radar-feed-heading">Release and research feed</h2>
        </div>
        <Segments
          items={radarKinds.map((item) => ({
            value: item,
            label: item === "Model" ? "Models" : item === "Tool" ? "Tools" : item,
          }))}
          value={kind}
          onChange={(value) => {
            setKind(value);
            setLimit(perPage);
          }}
          label="Radar type"
          className="topic-filters"
        />
        <p className="result-count" aria-live="polite">
          {feed.length} {feed.length === 1 ? "update" : "updates"}
        </p>
        {feed.length > 0 ? (
          <>
            <div className="tile-grid">
              {feed.slice(0, limit).map((story) => (
                <StoryTile key={story.slug} story={story} />
              ))}
            </div>
            {feed.length > limit && (
              <div className="show-more">
                <button
                  className="button secondary"
                  onClick={() => setLimit((previous) => previous + perPage)}
                >
                  Show more updates
                </button>
              </div>
            )}
          </>
        ) : (
          <EmptyState icon={<Radar size={28} />} title="No updates in this view">
            <p>Choose a different release type.</p>
          </EmptyState>
        )}
      </section>
    </>
  );
}
