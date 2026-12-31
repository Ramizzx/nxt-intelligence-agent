"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Bell } from "lucide-react";
import { PageHeading } from "@nxt/ui";
import type { RadarCatalog, RadarEntry, RadarSnapshot } from "@nxt/schemas";
import { acknowledgeRadarUpdates, useReader } from "@/lib/reader";
import { formatDate, type Locale } from "@/lib/reading";
import { kindName, latestSnapshot, radarHistory, scoreText, verifiedUpdates } from "@/lib/radar";
import { EditionBadge } from "./today";
import { FollowCompany } from "./profile-setup";
import {
  Evidence,
  OfficialActions,
  profileSpec,
  SourcedValue,
  WatchButton,
} from "./radar-evidence";

function RadarEvaluation({ snapshot, locale }: { snapshot: RadarSnapshot; locale: Locale }) {
  return (
    <section className="radar-section" aria-labelledby="evaluations">
      <h2 id="evaluations">Benchmark results</h2>
      {snapshot.benchmarks.length ? (
        <div className="radar-eval-grid">
          {snapshot.benchmarks.map((item) => {
            const { name, methodology, configuration } = item.value;
            return (
              <article className="radar-panel" key={`${item.refs[0]}:${name}:${configuration}`}>
                <span className="radar-kicker">
                  {snapshot.sources[item.refs[0]].kind === "official"
                    ? "Company-reported"
                    : "Independent evaluation"}
                </span>
                <h3>{name}</h3>
                <strong className="radar-score">{scoreText(item.value, locale)}</strong>
                <p>{methodology}</p>
                <p>{configuration}</p>
                <Evidence field={item} snapshot={snapshot} locale={locale} />
              </article>
            );
          })}
        </div>
      ) : (
        <p className="radar-muted">No benchmark results verified for this snapshot.</p>
      )}
    </section>
  );
}

function HypeReality({ snapshot, locale }: { snapshot: RadarSnapshot; locale: Locale }) {
  return (
    <section className="radar-section" aria-labelledby="hype">
      <h2 id="hype">Hype vs. Reality</h2>
      <div className="radar-hype-grid">
        {(
          [
            ["Company claims", snapshot.claims, "No sourced company claims recorded."],
            [
              "Independent evaluations",
              snapshot.independent,
              "No independent evaluations verified.",
            ],
          ] as const
        ).map(([label, items, empty]) => (
          <article className="radar-panel" key={label}>
            <h3>{label}</h3>
            {items.length ? (
              <ul className="radar-plain-list">
                {items.map((item) => (
                  <li key={item.value}>
                    {item.value}
                    <Evidence field={item} snapshot={snapshot} locale={locale} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="radar-muted">{empty}</p>
            )}
          </article>
        ))}
        <article className="radar-panel">
          <h3>Limitations and open questions</h3>
          {snapshot.limitations ? (
            <>
              <ul className="radar-plain-list">
                {snapshot.limitations.value.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <Evidence field={snapshot.limitations} snapshot={snapshot} locale={locale} />
            </>
          ) : (
            <p className="radar-muted">Limitations are unknown from the available evidence.</p>
          )}
          {snapshot.open_questions.length > 0 && (
            <ul className="radar-plain-list">
              {snapshot.open_questions.map((item) => (
                <li key={item.value}>
                  <strong>Open question</strong> · {item.value}
                  <Evidence field={item} snapshot={snapshot} locale={locale} />
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}

export function RadarProfileView({
  entry,
  mode,
  predecessor,
}: {
  entry: RadarEntry;
  mode: RadarCatalog["mode"];
  predecessor: { id: string; name: string } | null;
}) {
  const { locale, radarWatch } = useReader();
  const latest = latestSnapshot(entry);
  const [selected, setSelected] = useState(latest.as_of);
  const snapshot = entry.snapshots.find(({ as_of }) => as_of === selected) ?? latest;
  const { name, provider } = snapshot.identity.value;
  const guidance = snapshot.guidance;
  const previous = snapshot.predecessor;
  const updates = verifiedUpdates(
    entry,
    radarWatch.find(({ id }) => id === entry.id),
  );
  const history = radarHistory(entry);
  return (
    <div className="radar-profile">
      <Link href="/radar" className="text-link radar-back">
        <ArrowLeft size={17} aria-hidden="true" /> AI Radar
      </Link>
      <PageHeading title={name} eyebrow={<EditionBadge mode={mode} />}>
        {provider} · {kindName[entry.kind]}
      </PageHeading>
      <div className="radar-profile-actions">
        <OfficialActions snapshot={snapshot} />
        <WatchButton entry={entry} />
        <FollowCompany name={provider} />
      </div>
      {updates.length > 0 && (
        <section className="radar-notice" aria-label="Verified watchlist updates">
          <Bell size={19} aria-hidden="true" />
          <div>
            <strong>
              {updates.length} verified {updates.length === 1 ? "update" : "updates"}
            </strong>
            <ul className="radar-plain-list">
              {updates.map(({ date, fields }) => (
                <li key={date}>
                  {formatDate(date, locale)} · {fields.join(", ")}
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className="button secondary"
            onClick={() => acknowledgeRadarUpdates(entry.id, latest.as_of)}
          >
            Mark updates as read
          </button>
        </section>
      )}
      <section className="radar-section" aria-labelledby="specs">
        <div className="radar-section-heading">
          <h2 id="specs">Verified profile</h2>
          {entry.snapshots.length > 1 ? (
            <label className="radar-control">
              Snapshot
              <select value={selected} onChange={(event) => setSelected(event.target.value)}>
                {[...entry.snapshots].reverse().map(({ as_of }) => (
                  <option key={as_of} value={as_of}>
                    {formatDate(as_of, locale)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="radar-muted">
              As of <time dateTime={snapshot.as_of}>{formatDate(snapshot.as_of, locale)}</time>
            </span>
          )}
        </div>
        <dl className="radar-spec-grid">
          <div>
            <dt>Provider</dt>
            <dd>
              {provider}
              <Evidence field={snapshot.identity} snapshot={snapshot} locale={locale} />
            </dd>
          </div>
          <div>
            <dt>Release date</dt>
            <dd>
              <time dateTime={snapshot.release.value}>
                {formatDate(snapshot.release.value, locale)}
              </time>
              <Evidence field={snapshot.release} snapshot={snapshot} locale={locale} />
            </dd>
          </div>
          {profileSpec.map(({ field, label }) => (
            <div key={field}>
              <dt>{label}</dt>
              <dd>
                <SourcedValue snapshot={snapshot} field={field} locale={locale} />
              </dd>
            </div>
          ))}
          <div>
            <dt>Official links</dt>
            <dd>
              <Evidence field={snapshot.links} snapshot={snapshot} locale={locale} />
            </dd>
          </div>
        </dl>
      </section>
      <section className="radar-section" aria-labelledby="changes">
        <h2 id="changes">What’s different?</h2>
        {previous ? (
          <div className="radar-panel">
            <p>{previous.value.change}</p>
            <Evidence field={previous} snapshot={snapshot} locale={locale} />
            {predecessor?.id === previous.value.id && (
              <Link
                href={`/radar?left=${entry.id}&right=${predecessor.id}`}
                className="text-link radar-inline-link"
              >
                Compare with {predecessor.name} <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
        ) : (
          <p className="radar-muted">No verified predecessor comparison for this release.</p>
        )}
      </section>
      <section className="radar-section" aria-labelledby="use-cases">
        <h2 id="use-cases">Who should use this?</h2>
        {guidance ? (
          <div className="radar-panel">
            <p>{guidance.value.audience}</p>
            <ul>
              {guidance.value.use_cases.map((useCase) => (
                <li key={useCase}>{useCase}</li>
              ))}
            </ul>
            <Evidence field={guidance} snapshot={snapshot} locale={locale} />
          </div>
        ) : (
          <p className="radar-muted">No editorial use cases recorded.</p>
        )}
      </section>
      <RadarEvaluation snapshot={snapshot} locale={locale} />
      <HypeReality snapshot={snapshot} locale={locale} />
      <section className="radar-section" id="history" aria-labelledby="history-title">
        <h2 id="history-title">Snapshot history</h2>
        <ol className="radar-history">
          {history.map(({ snapshot: after, before, changes }) => (
            <li className="radar-panel" key={after.as_of}>
              <h3>
                <time dateTime={after.as_of}>{formatDate(after.as_of, locale, true)}</time>
              </h3>
              {changes.length ? (
                <dl className="radar-diff">
                  {changes.map(({ field, label }) => (
                    <div key={field}>
                      <dt>{label}</dt>
                      <dd>
                        <span>Previous</span>
                        <SourcedValue snapshot={before} field={field} locale={locale} />
                      </dd>
                      <dd>
                        <span>Updated</span>
                        <SourcedValue snapshot={after} field={field} locale={locale} />
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="radar-muted">
                  Reviewed snapshot. Tracked values match the previous snapshot.
                </p>
              )}
            </li>
          ))}
          <li className="radar-panel">
            <h3>
              <time dateTime={entry.snapshots[0].as_of}>
                {formatDate(entry.snapshots[0].as_of, locale, true)}
              </time>
            </h3>
            <p className="radar-muted">Earliest snapshot in this view</p>
          </li>
        </ol>
      </section>
    </div>
  );
}
