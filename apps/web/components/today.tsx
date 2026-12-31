"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, Check, Clock3, Newspaper } from "lucide-react";
import { Segments, EmptyState } from "@nxt/ui";
import type { Catalog, Category } from "@nxt/schemas";
import { bySlugs, formatDate, type Duration } from "@/lib/reading";
import { todayRecommendations } from "@/lib/personalization";
import { briefingCopy } from "@/lib/briefing";
import { updateReader, useReader } from "@/lib/reader";
import { AudioBriefing } from "./audio";
import { Feature, RadarPanel, StoryRow, StoryTile, TopicFilters } from "./stories";
import { ReaderSetup } from "./profile-setup";

const durations = ([1, 5, 10] as const).map((value) => ({ value, label: `${value} min` }));
const subscribeTime = () => () => {};

export function EditionBadge({ mode }: { mode: Catalog["mode"] }) {
  return mode === "demo" ? (
    <span className="edition-badge">
      <span aria-hidden="true" /> Demo edition
    </span>
  ) : null;
}

export function TodayView({ catalog }: { catalog: Catalog }) {
  const reader = useReader();
  const [category, setCategory] = useState<Category | "All">("All");
  const hour = useSyncExternalStore(
    subscribeTime,
    () => new Date().getHours(),
    () => 9,
  );
  const daytime = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const greeting = `Good ${daytime}${reader.name.trim() ? `, ${reader.name.trim()}` : ""}.`;
  const briefing = briefingCopy(
    todayRecommendations(catalog, reader),
    reader.mode,
    reader.duration,
  );
  const selected = briefing.entries;
  const [feature, ...essentials] = selected;
  const completed = selected.filter(({ story }) =>
    reader.read[catalog.date]?.includes(story.slug),
  ).length;
  const finished = selected.length > 0 && completed === selected.length;
  const filtered = essentials.filter(
    ({ story }) => category === "All" || story.category === category,
  );
  const emerging = bySlugs(catalog.stories, catalog.emerging);
  const radar = catalog.stories
    .filter((story) => story.category === "AI" && story.kind !== "Story")
    .sort((left, right) => right.published_at.localeCompare(left.published_at));
  const updated = catalog.updated_at
    ? new Intl.DateTimeFormat(reader.locale, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "UTC",
      }).format(new Date(catalog.updated_at))
    : null;

  return (
    <div className="today">
      <header className="today-heading">
        <div className="today-intro">
          <div className="metadata edition-meta">
            <CalendarDays size={15} aria-hidden="true" />
            <time dateTime={catalog.date}>{formatDate(catalog.date, reader.locale, true)}</time>
            <EditionBadge mode={catalog.mode} />
            {catalog.updated_at && updated && (
              <span className="edition-updated">
                Updated <time dateTime={catalog.updated_at}>{updated} UTC</time>
              </span>
            )}
          </div>
          <h1>{greeting}</h1>
          <p>Your daily briefing on AI, technology, and what comes next.</p>
          <div className="today-preferences">
            <ReaderSetup />
          </div>
        </div>
        {feature && reader.audioEnabled && (
          <AudioBriefing
            key={`${catalog.date}:${reader.duration}:${reader.locale}:${reader.mode}:${selected.map(({ story }) => story.slug).join()}`}
            script={briefing.script}
            locale={reader.locale}
          />
        )}
      </header>

      {feature ? (
        <>
          <div className="brief-strip">
            <div className="brief-controls">
              <span className="brief-label">
                <Clock3 size={17} aria-hidden="true" /> Briefing length
              </span>
              <Segments<Duration>
                items={durations}
                value={reader.duration}
                onChange={(duration) => {
                  updateReader({ duration });
                  setCategory("All");
                }}
                label="Briefing length"
              />
            </div>
            <div className="daily-progress">
              <div>
                <span>Daily progress</span>
                <span>
                  {completed} / {selected.length} read
                </span>
              </div>
              <progress
                value={completed}
                max={selected.length}
                aria-label="Daily reading progress"
              />
            </div>
          </div>
          <p className="briefing-estimate" data-words={briefing.words}>
            About {briefing.minutes} min for this briefing
          </p>
          <div
            className={
              essentials.length > 0 ? "editorial-spread" : "editorial-spread single-column"
            }
          >
            <Feature
              story={feature.story}
              reasons={feature.reasons}
              edition={catalog.date}
              briefingText={feature.text}
            />
            {essentials.length > 0 && (
              <section className="daily-essentials" aria-labelledby="essentials-heading">
                <div className="section-heading">
                  <h2 id="essentials-heading">The essentials</h2>
                  <Link className="text-link" href="/explore">
                    Explore all <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </div>
                <TopicFilters value={category} onChange={setCategory} />
                <div className="story-list">
                  {filtered.length > 0 ? (
                    filtered.map(({ story, reasons, text }) => (
                      <StoryRow
                        key={story.slug}
                        story={story}
                        reasons={reasons}
                        briefingText={text}
                        edition={catalog.date}
                        expanded={reader.duration === 10}
                      />
                    ))
                  ) : (
                    <EmptyState icon={<Newspaper size={25} />} title="No stories in this topic">
                      <p>Try another topic or change your briefing length.</p>
                    </EmptyState>
                  )}
                </div>
              </section>
            )}
          </div>
          <div className="edition-update">
            <Link className="text-link" href="/catch-up">
              Missed a few days? <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link className="text-link" href="/weekly">
              Weekly intelligence report <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <div aria-live="polite">
            {finished && (
              <section className="completion">
                <div className="completion-icon">
                  <Check size={24} aria-hidden="true" />
                </div>
                <div>
                  <h2>You&apos;re all caught up. Go enjoy your day.</h2>
                  <p>You finished this briefing.</p>
                </div>
              </section>
            )}
          </div>
          {reader.duration > 1 && (emerging.length > 0 || radar.length > 0) && (
            <div
              className={
                emerging.length && radar.length
                  ? "today-secondary"
                  : "today-secondary single-column"
              }
            >
              {emerging.length > 0 && (
                <section aria-labelledby="emerging-heading">
                  <div className="section-heading">
                    <h2 id="emerging-heading">Emerging technology</h2>
                  </div>
                  <div className="tile-grid">
                    {emerging.map((story) => (
                      <StoryTile key={story.slug} story={story} />
                    ))}
                  </div>
                </section>
              )}
              {radar.length > 0 && <RadarPanel stories={radar} />}
            </div>
          )}
        </>
      ) : (
        <EmptyState icon={<Newspaper size={30} />} title="A new edition is on the way">
          <p>Check back after the next editorial update.</p>
        </EmptyState>
      )}
      <footer className="page-footer">
        <span>NXT.</span>
        <span>Know what&apos;s next.</span>
      </footer>
    </div>
  );
}
