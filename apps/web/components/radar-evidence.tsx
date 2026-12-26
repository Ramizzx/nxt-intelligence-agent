"use client";

import type { ReactNode } from "react";
import { Bell, ExternalLink } from "lucide-react";
import type { RadarEntry, RadarPrice, RadarSnapshot } from "@nxt/schemas";
import {
  availabilityName,
  capabilityName,
  latestSnapshot,
  rateScope,
  rateText,
  weightsName,
  type ChangeField,
} from "@/lib/radar";
import { toggleRadarWatch, useReader } from "@/lib/reader";
import { formatDate, type Locale } from "@/lib/reading";

export type EvidenceField = { checked_on: string; refs: string[] };

export function Evidence({
  field,
  snapshot,
  locale,
}: {
  field: EvidenceField;
  snapshot: RadarSnapshot;
  locale: Locale;
}) {
  return (
    <small className="radar-evidence">
      <span>
        Verified <time dateTime={field.checked_on}>{formatDate(field.checked_on, locale)}</time>
      </span>
      {field.refs.map((ref) => {
        const source = snapshot.sources[ref];
        return (
          <a key={ref} href={source.url} title={source.title}>
            {source.publisher} · {source.title}
          </a>
        );
      })}
    </small>
  );
}

export function WatchButton({ entry }: { entry: RadarEntry }) {
  const { radarWatch } = useReader();
  const saved = radarWatch.some(({ id }) => id === entry.id);
  const snapshot = latestSnapshot(entry);
  const name = snapshot.identity.value.name;
  const label = saved ? "Unwatch" : "Watch";
  return (
    <button
      type="button"
      className="button secondary radar-watch-button"
      aria-pressed={saved}
      aria-label={`${label} ${name}`}
      onClick={() => toggleRadarWatch(entry.id, name, snapshot.as_of)}
    >
      <Bell size={16} aria-hidden="true" /> {label}
    </button>
  );
}

export function OfficialActions({ snapshot }: { snapshot: RadarSnapshot }) {
  const { docs, try_it } = snapshot.links.value;
  return (
    <div className="radar-actions">
      <a className="button secondary" href={snapshot.sources[docs].url}>
        Official documentation <ExternalLink size={14} aria-hidden="true" />
      </a>
      {try_it && (
        <a className="button primary" href={snapshot.sources[try_it].url}>
          Try It Now <ExternalLink size={14} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

export function PriceList({ prices, locale }: { prices: RadarPrice[]; locale: Locale }) {
  return (
    <ul className="radar-plain-list">
      {prices.map((price) => (
        <li key={rateScope(price)}>
          <strong>{rateText(price, locale)}</strong> <span>{rateScope(price)}</span>
        </li>
      ))}
    </ul>
  );
}

export function fieldValue(snapshot: RadarSnapshot, field: ChangeField, locale: Locale): ReactNode {
  switch (field) {
    case "availability":
      return (
        snapshot.availability && (
          <>
            <strong>{availabilityName[snapshot.availability.value.status]}</strong> ·{" "}
            {snapshot.availability.value.scope}
          </>
        )
      );
    case "weights":
      return snapshot.weights && weightsName[snapshot.weights.value];
    case "inputs":
    case "outputs":
      return snapshot[field]?.value.join(", ");
    case "context":
      return (
        snapshot.context && (
          <>
            {typeof snapshot.context.value.tokens === "number"
              ? snapshot.context.value.tokens.toLocaleString(locale)
              : snapshot.context.value.tokens}{" "}
            tokens · {snapshot.context.value.scope}
          </>
        )
      );
    case "prices":
      return snapshot.prices && <PriceList prices={snapshot.prices.value} locale={locale} />;
    case "capabilities":
      return snapshot.capabilities?.value
        .map((capability) => capabilityName[capability])
        .join(", ");
    case "license":
    case "api":
      return snapshot[field]?.value;
  }
}

export const profileSpec: { field: ChangeField; label: string }[] = [
  { field: "availability", label: "Verified availability" },
  { field: "weights", label: "Weight access" },
  { field: "inputs", label: "Input modalities" },
  { field: "outputs", label: "Output modalities" },
  { field: "context", label: "Context window" },
  { field: "prices", label: "Pricing" },
  { field: "license", label: "License" },
  { field: "api", label: "Developer API" },
  { field: "capabilities", label: "Supported capabilities" },
];

export function SourcedValue({
  snapshot,
  field,
  locale,
}: {
  snapshot: RadarSnapshot;
  field: ChangeField;
  locale: Locale;
}) {
  const evidence = snapshot[field];
  return evidence ? (
    <>
      <div>{fieldValue(snapshot, field, locale)}</div>
      <Evidence field={evidence} snapshot={snapshot} locale={locale} />
    </>
  ) : (
    <span className="radar-unknown">Unknown</span>
  );
}
