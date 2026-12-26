import type { RadarEntry, RadarPrice, RadarSnapshot } from "@nxt/schemas";

export const kindName = { model: "Model", tool: "Developer tool", product: "AI product" };
export const capabilityName = {
  reasoning: "Reasoning",
  coding: "Coding",
  "tool-calling": "Tool calling",
  "structured-output": "Structured output",
  embeddings: "Embeddings",
  "video-generation": "Video generation",
};
export const availabilityName = {
  available: "Available",
  preview: "Preview",
  "rolling-out": "Rolling out",
  withdrawn: "Withdrawn",
};
export const weightsName = {
  "open-weight": "Open-weight",
  proprietary: "Proprietary",
};

export const latestSnapshot = (entry: RadarEntry) => entry.snapshots[entry.snapshots.length - 1];

export function priceKey(price: RadarPrice) {
  return JSON.stringify([price.currency, price.unit, price.direction, price.basis, price.band]);
}

export function rateText(price: RadarPrice, locale: string) {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: price.currency,
    maximumFractionDigits: 20,
    minimumFractionDigits: 2,
  }).format(price.amount);
}

export function rateScope(price: RadarPrice) {
  const direction = price.direction === "service" ? "" : ` ${price.direction}`;
  return `${price.currency} / ${price.unit}${direction} · ${price.basis} · ${price.band}`;
}

export function matchedPrices(left: RadarSnapshot, right: RadarSnapshot) {
  const index = new Map(right.prices?.value.map((price) => [priceKey(price), price]));
  return (left.prices?.value ?? []).flatMap((price) => {
    const other = index.get(priceKey(price));
    return other ? [{ price, other }] : [];
  });
}

type Evaluation = RadarSnapshot["benchmarks"][number];
function benchmarkKey(item: Evaluation, snapshot: RadarSnapshot) {
  const { suite, unit, cohort, methodology, configuration } = item.value;
  if (!cohort) return null;
  const { kind, publisher, url } = snapshot.sources[item.refs[0]];
  return JSON.stringify([suite, unit, cohort, methodology, configuration, kind, publisher, url]);
}

export function matchedBenchmarks(left: RadarSnapshot, right: RadarSnapshot) {
  const index = new Map(right.benchmarks.map((item) => [benchmarkKey(item, right), item]));
  return left.benchmarks.flatMap((item) => {
    const key = benchmarkKey(item, left);
    const other = key && index.get(key);
    return other ? [{ item, other }] : [];
  });
}

export function scoreText(result: Evaluation["value"], locale: string) {
  const score = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(result.score);
  return result.unit === "percent" ? `${score}%` : `${score} ${result.unit}`;
}

const changeFields = {
  availability: "Availability",
  prices: "Pricing",
  capabilities: "Capabilities",
  api: "Developer API",
  weights: "Weight access",
  license: "License",
  inputs: "Input modalities",
  outputs: "Output modalities",
  context: "Context window",
} as const;

export type ChangeField = keyof typeof changeFields;
export type RadarChange = { field: ChangeField; label: string };
const trackedFields = Object.keys(changeFields) as ChangeField[];

function comparable(field: ChangeField, snapshot: RadarSnapshot) {
  const value = snapshot[field]?.value;
  if (field === "prices")
    return snapshot.prices?.value.map((price) => [priceKey(price), price.amount]).sort() ?? null;
  return Array.isArray(value) ? [...value].sort() : (value ?? null);
}

export function radarHistory(entry: RadarEntry) {
  return entry.snapshots
    .slice(1)
    .map((snapshot, index) => {
      const before = entry.snapshots[index];
      const changes = trackedFields
        .filter(
          (field) =>
            JSON.stringify(comparable(field, before)) !==
            JSON.stringify(comparable(field, snapshot)),
        )
        .map((field) => ({ field, label: changeFields[field] }));
      return { snapshot, before, changes };
    })
    .reverse();
}

export type Watch = { id: string; acknowledged: string; name: string };

export function verifiedUpdates(entry: RadarEntry, watch: Watch | undefined) {
  if (!watch) return [];
  return radarHistory(entry).flatMap(({ snapshot, changes }) => {
    const fields = changes.filter(({ field }) => snapshot[field]).map(({ label }) => label);
    return snapshot.as_of > watch.acknowledged && fields.length
      ? [{ date: snapshot.as_of, fields }]
      : [];
  });
}
