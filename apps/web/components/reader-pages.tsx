"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Bell, Bookmark, Check, History, Monitor, Moon, Sun } from "lucide-react";
import { EmptyState, PageHeading, Segments } from "@nxt/ui";
import { categories, readingModes, type Catalog } from "@nxt/schemas";
import { bySlugs, formatDate, type Locale } from "@/lib/reading";
import { toggleSlug, updateReader, useReader } from "@/lib/reader";
import { EditionBadge } from "./today";
import { CategoryMark, StoryRow, StoryTile } from "./stories";

export function LibraryView({ catalog }: { catalog: Catalog }) {
  const reader = useReader();
  const [tab, setTab] = useState<"bookmarks" | "followed">("bookmarks");
  const slugs = reader[tab];
  const items = bySlugs(catalog.stories, slugs);
  const missing = slugs.filter((slug) => !items.some((story) => story.slug === slug));
  return (
    <>
      <PageHeading title="Library">Come back to stories you’ve saved or followed.</PageHeading>
      <Segments
        label="Library collections"
        value={tab}
        onChange={setTab}
        items={[
          { value: "bookmarks", label: `Bookmarks (${reader.bookmarks.length})` },
          { value: "followed", label: `Following (${reader.followed.length})` },
        ]}
      />
      {slugs.length > 0 ? (
        <div className="library-stories">
          {items.length > 0 && (
            <div className="tile-grid">
              {items.map((story) => (
                <StoryTile key={story.slug} story={story} />
              ))}
            </div>
          )}
          {missing.map((slug) => (
            <div className="archived-item" key={slug}>
              <Link className="text-link" href={`/story/${slug}`}>
                {slug.replaceAll("-", " ")} <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <button
                type="button"
                className="button secondary"
                onClick={() => toggleSlug(tab, slug)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={tab === "bookmarks" ? <Bookmark size={27} /> : <Bell size={27} />}
          title={
            tab === "bookmarks"
              ? "Your reading list is empty"
              : "You aren’t following any stories yet"
          }
        >
          <p>
            {tab === "bookmarks"
              ? "Bookmark a story to save it for later."
              : "Follow a story from its article page to find it here."}
          </p>
          <Link href="/explore" className="button secondary">
            Explore stories <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </EmptyState>
      )}
    </>
  );
}

const windows = [
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
  { value: 180, label: "6 months" },
] as const;

export function CatchUpView({ catalog }: { catalog: Catalog }) {
  const reader = useReader();
  const [days, setDays] = useState<(typeof windows)[number]["value"]>(30);
  const [unread, setUnread] = useState(false);
  const [limit, setLimit] = useState(6);
  const edition = Date.parse(catalog.date);
  const seen = new Set(Object.values(reader.read).flat());
  const matched = catalog.stories
    .filter((story) => {
      const age = (edition - Date.parse(story.published_at)) / 86400000;
      return age >= 0 && age < days && (!unread || !seen.has(story.slug));
    })
    .sort(
      (left, right) =>
        Number(reader.interests.includes(right.category)) -
          Number(reader.interests.includes(left.category)) ||
        right.published_at.localeCompare(left.published_at),
    );

  return (
    <>
      <PageHeading title="Catch Me Up" eyebrow={<EditionBadge mode={catalog.mode} />}>
        See what happened while you were away, starting with the topics you follow.
      </PageHeading>
      <section className="catch-panel" aria-label="Historical briefing controls">
        <div>
          <span className="field-label">How far back?</span>
          <Segments
            label="Catch-up window"
            items={windows}
            value={days}
            onChange={(value) => {
              setDays(value);
              setLimit(6);
            }}
          />
        </div>
        <label className="check-field">
          <input
            type="checkbox"
            checked={unread}
            onChange={(event) => {
              setUnread(event.target.checked);
              setLimit(6);
            }}
          />{" "}
          Unread only
        </label>
      </section>
      <section className="catch-results" aria-labelledby="catch-heading">
        <div className="section-heading">
          <h2 id="catch-heading">Your catch-up briefing</h2>
        </div>
        <p className="result-count" aria-live="polite">
          {matched.length} {matched.length === 1 ? "story" : "stories"} through{" "}
          {formatDate(catalog.date, reader.locale)}
        </p>
        {matched.length > 0 ? (
          <>
            <div className="story-list">
              {matched.slice(0, limit).map((story) => (
                <StoryRow story={story} edition={catalog.date} expanded key={story.slug} />
              ))}
            </div>
            {matched.length > limit && (
              <div className="show-more">
                <button
                  className="button secondary"
                  onClick={() => setLimit((previous) => previous + 6)}
                >
                  Show more stories
                </button>
              </div>
            )}
          </>
        ) : (
          <EmptyState icon={<History size={28} />} title="You’re caught up for this period">
            <p>Choose a longer window or include stories you’ve read.</p>
          </EmptyState>
        )}
      </section>
    </>
  );
}

export function SettingsView() {
  const reader = useReader();
  return (
    <>
      <PageHeading title="Settings">
        Set up your briefing. Preferences are saved on this device.
      </PageHeading>
      <div className="settings-grid">
        <section className="settings-card">
          <h2>Your briefing</h2>
          <label className="settings-field">
            First name{" "}
            <input
              autoComplete="given-name"
              maxLength={30}
              value={reader.name}
              onChange={(event) => updateReader({ name: event.target.value })}
              placeholder="Optional"
            />
          </label>
          <div className="settings-field">
            <span>Interests</span>
            <p>Give these topics priority in your daily and catch-up briefings.</p>
            <div className="interests" role="group" aria-label="Interests">
              {categories.map((category) => {
                const selected = reader.interests.includes(category);
                return (
                  <button
                    type="button"
                    key={category}
                    aria-pressed={selected}
                    onClick={() =>
                      updateReader((current) => ({
                        interests: selected
                          ? current.interests.filter((item) => item !== category)
                          : [...current.interests, category],
                      }))
                    }
                  >
                    <CategoryMark category={category} size={18} />
                    {category}
                    {selected && <Check size={15} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="settings-field">
            <span>Default briefing length</span>
            <Segments
              label="Default briefing length"
              value={reader.duration}
              onChange={(duration) => updateReader({ duration })}
              items={[
                { value: 1, label: "1 min" },
                { value: 5, label: "5 min" },
                { value: 10, label: "10 min" },
              ]}
            />
          </div>
        </section>
        <section className="settings-card">
          <h2>Reading and display</h2>
          <div className="settings-field">
            <span>Reading complexity</span>
            <Segments
              label="Reading complexity"
              value={reader.mode}
              onChange={(mode) => updateReader({ mode })}
              items={readingModes.map((value) => ({
                value,
                label: value[0].toUpperCase() + value.slice(1),
              }))}
            />
          </div>
          <label className="settings-field">
            Language and voice{" "}
            <select
              value={reader.locale}
              onChange={(event) => updateReader({ locale: event.target.value as Locale })}
            >
              <option value="en-US">English (United States)</option>
              <option value="en-GB">English (United Kingdom)</option>
            </select>
            <span className="field-help">Used for dates and spoken briefings.</span>
          </label>
          <div className="settings-field">
            <span>Color theme</span>
            <Segments
              label="Color theme"
              value={reader.theme}
              onChange={(theme) => updateReader({ theme })}
              items={[
                {
                  value: "system",
                  label: (
                    <>
                      <Monitor size={16} aria-hidden="true" /> System
                    </>
                  ),
                },
                {
                  value: "light",
                  label: (
                    <>
                      <Sun size={16} aria-hidden="true" /> Light
                    </>
                  ),
                },
                {
                  value: "dark",
                  label: (
                    <>
                      <Moon size={16} aria-hidden="true" /> Dark
                    </>
                  ),
                },
              ]}
            />
          </div>
        </section>
      </div>
      <p className="result-count">
        <Link className="text-link" href="/admin/ingestion">
          Ingestion dashboard <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </p>
      <p className="result-count">
        <Link className="text-link" href="/admin/intelligence">
          Intelligence workflow <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </p>
    </>
  );
}
