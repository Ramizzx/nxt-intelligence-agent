"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Bell, Radar } from "lucide-react";
import { EmptyState, PageHeading, Segments } from "@nxt/ui";
import { radarCapabilities, radarKinds, type RadarCatalog, type RadarEntry } from "@nxt/schemas";
import {
  availabilityName,
  capabilityName,
  kindName,
  latestSnapshot,
  verifiedUpdates,
  weightsName,
} from "@/lib/radar";
import { acknowledgeRadarUpdates, toggleRadarWatch, useReader } from "@/lib/reader";
import { formatDate, type Locale } from "@/lib/reading";
import { EditionBadge } from "./today";
import { RadarCompare, type Pair } from "./radar-compare";
import { WatchButton } from "./radar-evidence";

const tabs = [
  { value: "releases", label: "Releases" },
  { value: "compare", label: "Compare" },
  { value: "timeline", label: "Timeline" },
  { value: "watchlist", label: "Watchlist" },
] as const;
const pageSize = 9;

function ReleaseCard({
  entry,
  locale,
  selected,
  onCompare,
}: {
  entry: RadarEntry;
  locale: Locale;
  selected: boolean;
  onCompare: () => void;
}) {
  const snapshot = latestSnapshot(entry);
  const { name, provider } = snapshot.identity.value;
  return (
    <article className="radar-release">
      <div className="radar-release-meta">
        <span className="radar-kicker">{kindName[entry.kind]}</span>
        <time dateTime={snapshot.release.value}>{formatDate(snapshot.release.value, locale)}</time>
      </div>
      <h3>
        <Link href={`/radar/${entry.id}`}>
          {name} <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
      </h3>
      <p className="radar-muted">{provider}</p>
      <p>{snapshot.availability?.value.scope ?? "Availability unknown."}</p>
      <div className="radar-release-tags">
        {snapshot.availability && (
          <span>{availabilityName[snapshot.availability.value.status]}</span>
        )}
        {snapshot.weights && <span>{weightsName[snapshot.weights.value]}</span>}
        {snapshot.capabilities?.value.slice(0, 2).map((item) => (
          <span key={item}>{capabilityName[item]}</span>
        ))}
      </div>
      <div className="radar-release-actions">
        <WatchButton entry={entry} />
        {entry.kind === "model" && (
          <button
            type="button"
            className="button secondary"
            aria-label={`Compare ${name}`}
            aria-pressed={selected}
            onClick={onCompare}
          >
            {selected ? "Selected" : "Compare"}
          </button>
        )}
      </div>
    </article>
  );
}

export function ModelRadar({ catalog, initialPair }: { catalog: RadarCatalog; initialPair: Pair }) {
  const { locale, radarWatch } = useReader();
  const [tab, setTab] = useState<(typeof tabs)[number]["value"]>(
    initialPair.every(Boolean) ? "compare" : "releases",
  );
  const [kind, setKind] = useState("all");
  const [weight, setWeight] = useState("all");
  const [capability, setCapability] = useState("all");
  const [limit, setLimit] = useState(pageSize);
  const [pair, setPair] = useState<Pair>(initialPair);

  const entries = [...catalog.entries].sort((left, right) => {
    const a = latestSnapshot(left).release.value;
    const b = latestSnapshot(right).release.value;
    return b.localeCompare(a) || left.id.localeCompare(right.id);
  });
  const index = new Map(entries.map((entry) => [entry.id, entry]));
  const watched = radarWatch.map((watch) => {
    const entry = index.get(watch.id);
    return { watch, entry, updates: entry ? verifiedUpdates(entry, watch) : [] };
  });
  const updateCount = watched.reduce((sum, { updates }) => sum + updates.length, 0);
  const visible = entries.filter((entry) => {
    const snapshot = latestSnapshot(entry);
    return (
      (kind === "all" || entry.kind === kind) &&
      (weight === "all" || snapshot.weights?.value === weight) &&
      (capability === "all" || snapshot.capabilities?.value.some((value) => value === capability))
    );
  });

  function selectModel(id: string) {
    if (pair[0] === id) setPair(["", pair[1]]);
    else if (pair[1] === id) setPair([pair[0], ""]);
    else if (!pair[0]) setPair([id, pair[1]]);
    else if (!pair[1]) setPair([pair[0], id]);
    else setPair([pair[0], id]);
  }

  return (
    <div className="model-radar">
      <PageHeading title="AI Radar" eyebrow={<EditionBadge mode={catalog.mode} />}>
        Track model releases, developer tools, and AI products through their official sources.
      </PageHeading>
      {catalog.mode === "demo" && (
        <p className="radar-demo-note">
          Dated demo snapshots. Availability and prices reflect the dates shown.
        </p>
      )}
      <Segments
        label="Radar views"
        items={tabs.map(({ value, label }) => ({
          value,
          label: value === "watchlist" && updateCount ? `${label} (${updateCount} new)` : label,
        }))}
        value={tab}
        onChange={(value) => {
          setTab(value);
          setLimit(pageSize);
        }}
        className="segments radar-tabs"
      />
      {tab === "releases" && (
        <section className="radar-section" aria-labelledby="releases">
          <div className="radar-section-heading">
            <h2 id="releases">Latest releases</h2>
            {pair.every(Boolean) && (
              <button type="button" className="button primary" onClick={() => setTab("compare")}>
                Compare selected models
              </button>
            )}
          </div>
          <div className="radar-controls">
            <label className="radar-control">
              Release type
              <select
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value);
                  setLimit(pageSize);
                }}
              >
                <option value="all">All release types</option>
                {radarKinds.map((value) => (
                  <option key={value} value={value}>
                    {kindName[value]}
                  </option>
                ))}
              </select>
            </label>
            <label className="radar-control">
              Weight access
              <select
                value={weight}
                onChange={(event) => {
                  setWeight(event.target.value);
                  setLimit(pageSize);
                }}
              >
                <option value="all">All weight access</option>
                {Object.entries(weightsName).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="radar-control">
              Capability
              <select
                value={capability}
                onChange={(event) => {
                  setCapability(event.target.value);
                  setLimit(pageSize);
                }}
              >
                <option value="all">All capabilities</option>
                {radarCapabilities.map((value) => (
                  <option key={value} value={value}>
                    {capabilityName[value]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="result-count" aria-live="polite">
            {visible.length} {visible.length === 1 ? "release" : "releases"}
          </p>
          {visible.length ? (
            <div className="radar-release-grid">
              {visible.slice(0, limit).map((entry) => (
                <ReleaseCard
                  key={entry.id}
                  entry={entry}
                  locale={locale}
                  selected={pair.includes(entry.id)}
                  onCompare={() => selectModel(entry.id)}
                />
              ))}
            </div>
          ) : (
            <EmptyState icon={<Radar size={27} />} title="No matching releases">
              <p>Change the filters to see other verified releases.</p>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setKind("all");
                  setWeight("all");
                  setCapability("all");
                  setLimit(pageSize);
                }}
              >
                Clear Radar filters
              </button>
            </EmptyState>
          )}
        </section>
      )}
      {tab === "compare" && (
        <RadarCompare entries={entries} locale={locale} pair={pair} onChange={setPair} />
      )}
      {tab === "timeline" && (
        <section className="radar-section" aria-labelledby="release-timeline">
          <h2 id="release-timeline">Release timeline</h2>
          {entries.length ? (
            <ol className="radar-timeline">
              {entries.slice(0, limit).map((entry) => {
                const snapshot = latestSnapshot(entry);
                return (
                  <li key={entry.id}>
                    <time dateTime={snapshot.release.value}>
                      {formatDate(snapshot.release.value, locale, true)}
                    </time>
                    <div>
                      <Link className="text-link" href={`/radar/${entry.id}`}>
                        {snapshot.identity.value.name}
                      </Link>
                      <p className="radar-muted">
                        {snapshot.identity.value.provider} · {kindName[entry.kind]}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="radar-empty-note">No verified releases yet.</p>
          )}
        </section>
      )}
      {tab === "watchlist" && (
        <section className="radar-section" aria-labelledby="watchlist">
          <h2 id="watchlist">Model watchlist</h2>
          <p className="radar-muted">
            Verified changes appear here for the releases you watch on this device.
          </p>
          {watched.length ? (
            <ul className="radar-watch-list">
              {watched.map(({ watch, entry, updates }) => (
                <li className="radar-panel" key={watch.id}>
                  <div className="radar-section-heading">
                    <h3>
                      <Link href={`/radar/${watch.id}`} className="text-link">
                        {watch.name}
                      </Link>
                    </h3>
                    <button
                      type="button"
                      className="button secondary"
                      aria-label={`Unwatch ${watch.name}`}
                      onClick={() => toggleRadarWatch(watch.id, watch.name, watch.acknowledged)}
                    >
                      Unwatch
                    </button>
                  </div>
                  {updates.length && entry ? (
                    <>
                      <ul className="radar-plain-list">
                        {updates.map(({ date, fields }) => (
                          <li key={date}>
                            <time dateTime={date}>{formatDate(date, locale)}</time> ·{" "}
                            {fields.join(", ")}
                          </li>
                        ))}
                      </ul>
                      <div className="radar-actions">
                        <Link className="text-link" href={`/radar/${entry.id}#history`}>
                          View changes
                        </Link>
                        <button
                          className="button secondary"
                          type="button"
                          onClick={() =>
                            acknowledgeRadarUpdates(entry.id, latestSnapshot(entry).as_of)
                          }
                        >
                          Mark updates as read
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="radar-muted">
                      {entry
                        ? "No unread verified updates."
                        : "This release is outside the recent feed."}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Bell size={27} />} title="Your watchlist is empty">
              <button type="button" className="button secondary" onClick={() => setTab("releases")}>
                Browse releases
              </button>
            </EmptyState>
          )}
        </section>
      )}
      {(tab === "releases" ? visible.length : tab === "timeline" ? entries.length : 0) > limit && (
        <div className="show-more">
          <button
            type="button"
            className="button secondary"
            onClick={() => setLimit(limit + pageSize)}
          >
            Show more releases
          </button>
        </div>
      )}
    </div>
  );
}
