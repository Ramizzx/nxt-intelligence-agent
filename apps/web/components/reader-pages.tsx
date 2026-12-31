"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Bell, Bookmark, Check, History, Monitor, Moon, Sun } from "lucide-react";
import { EmptyState, PageHeading, Segments } from "@nxt/ui";
import { categories, readingModes, type Catalog, type RadarCatalog } from "@nxt/schemas";
import { bySlugs, formatDate, type Locale } from "@/lib/reading";
import { catchUpRecommendations } from "@/lib/personalization";
import { daysBefore } from "@/lib/briefing";
import { companies, includesTopic } from "@/lib/reader-profile";
import { latestSnapshot, radarHistory } from "@/lib/radar";
import { toggleSlug, updateReader, useReader } from "@/lib/reader";
import { EditionBadge } from "./today";
import { PersonalizationReset } from "./recommendations";
import { CategoryMark, StoryRow, StoryTile } from "./stories";
import { ReaderSetup } from "./profile-setup";
import { ReaderPrivacy } from "./reader-privacy";
import { LearningRecommendations } from "./weekly";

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

export function CatchUpView({ catalog, radar }: { catalog: Catalog; radar: RadarCatalog }) {
  const reader = useReader();
  const [days, setDays] = useState<(typeof windows)[number]["value"] | 0>(30);
  const [unread, setUnread] = useState(false);
  const [limit, setLimit] = useState(6);
  const [from, setFrom] = useState(daysBefore(catalog.date, 30));
  const [through, setThrough] = useState(catalog.date);
  const [company, setCompany] = useState("");
  const [topic, setTopic] = useState("");
  const maxDate = radar.entries.reduce((latest, entry) => {
    const date = latestSnapshot(entry).as_of;
    return date > latest ? date : latest;
  }, catalog.date);
  const validDates = !!from && !!through && from <= through && through <= maxDate;
  const matched = validDates
    ? catchUpRecommendations(catalog, reader, { from, through, company, topic }, unread)
    : [];
  const changes = validDates
    ? radar.entries
        .flatMap((entry) => {
          const profile = latestSnapshot(entry).identity.value;
          if (company && profile.provider !== company) return [];
          if (
            topic &&
            !includesTopic(
              `${profile.name} ${latestSnapshot(entry).capabilities?.value.join(" ") ?? ""}`,
              topic,
            )
          )
            return [];
          return radarHistory(entry)
            .filter(
              ({ snapshot, changes }) =>
                snapshot.as_of >= from && snapshot.as_of <= through && changes.length > 0,
            )
            .map(({ snapshot, changes }) => ({
              id: entry.id,
              name: profile.name,
              date: snapshot.as_of,
              changes,
            }));
        })
        .sort((left, right) => left.date.localeCompare(right.date))
        .slice(0, 8)
    : [];

  return (
    <>
      <PageHeading title="Catch Me Up" eyebrow={<EditionBadge mode={catalog.mode} />}>
        Follow the meaningful developments in order and see what changed.
      </PageHeading>
      <section className="catch-panel" aria-label="Historical briefing controls">
        <div>
          <span className="field-label">How far back?</span>
          <Segments
            label="Catch-up window"
            items={windows}
            value={days}
            onChange={(value) => {
              if (!value) return;
              setDays(value);
              setFrom(daysBefore(catalog.date, value));
              setThrough(catalog.date);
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
      <div className="catch-filters" aria-label="Catch-up filters">
        <label>
          From date{" "}
          <input
            type="date"
            max={maxDate}
            value={from}
            onChange={(event) => {
              setDays(0);
              setFrom(event.target.value);
              setLimit(6);
            }}
          />
        </label>
        <label>
          Through date{" "}
          <input
            type="date"
            min={from}
            max={maxDate}
            value={through}
            onChange={(event) => {
              setDays(0);
              setThrough(event.target.value);
              setLimit(6);
            }}
          />
        </label>
        <label>
          Company{" "}
          <select
            aria-label="Company"
            value={company}
            onChange={(event) => {
              setCompany(event.target.value);
              setLimit(6);
            }}
          >
            <option value="">All companies</option>
            {companies.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          Technology{" "}
          <input
            value={topic}
            maxLength={60}
            placeholder="All technologies"
            onChange={(event) => {
              setTopic(event.target.value);
              setLimit(6);
            }}
          />
        </label>
      </div>
      {!validDates && (
        <p role="alert">Choose dates within the available story and model archive.</p>
      )}
      {changes.length > 0 && (
        <section className="catch-results" aria-labelledby="profile-changes">
          <h2 id="profile-changes">Verified model and product changes</h2>
          <ol className="catch-changes">
            {changes.map(({ id, name, date, changes }) => (
              <li key={`${id}-${date}`}>
                <time dateTime={date}>{formatDate(date, reader.locale)}</time>
                <Link className="text-link" href={`/radar/${id}#history`}>
                  {name}
                </Link>
                <span>{changes.map(({ label }) => label).join(", ")}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section className="catch-results" aria-labelledby="catch-heading">
        <div className="section-heading">
          <h2 id="catch-heading">Your catch-up briefing</h2>
        </div>
        <p className="result-count" aria-live="polite">
          {matched.length} {matched.length === 1 ? "story" : "stories"} through{" "}
          {validDates ? formatDate(through, reader.locale) : "the selected dates"}
        </p>
        {matched.length > 0 ? (
          <>
            <div className="story-list">
              {matched.slice(0, limit).map(({ story, reasons, change, changeSources }) => (
                <div className="catch-story" key={story.slug}>
                  <time dateTime={story.published_at}>
                    {formatDate(story.published_at, reader.locale)}
                  </time>
                  <StoryRow
                    story={story}
                    reasons={reasons}
                    edition={catalog.date}
                    briefingText={story.sections.what[reader.mode]}
                  />
                  {change && (
                    <p className="catch-change">
                      <strong>What changed</strong> · {change}{" "}
                      {story.sources
                        .filter(({ url }) => changeSources?.includes(url))
                        .map(({ url, publisher }) => (
                          <a className="text-link" href={url} key={url}>
                            {publisher}
                          </a>
                        ))}
                    </p>
                  )}
                </div>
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
          <ReaderSetup label="Edit reader profile" />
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
          <PersonalizationReset />
          <label className="settings-field check-field">
            <input
              type="checkbox"
              checked={reader.useActivity}
              onChange={(event) => updateReader({ useActivity: event.target.checked })}
            />{" "}
            Personalize from my bookmarks and reading progress
          </label>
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
          <label className="settings-field check-field">
            <input
              type="checkbox"
              checked={reader.audioEnabled}
              onChange={(event) => updateReader({ audioEnabled: event.target.checked })}
            />{" "}
            Show optional audio briefings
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
      <LearningRecommendations />
      <ReaderPrivacy />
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
