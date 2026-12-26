import { z } from "zod";
import mediaCatalog from "./visual-media.json";

const key = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const plain = (length: number) =>
  z
    .string()
    .min(1)
    .max(length)
    .refine(
      (value) =>
        !value.includes("<") &&
        !value.includes(">") &&
        [...value].every((character) => character.charCodeAt(0) >= 32),
    );
const label = plain(100);
const copy = plain(420);
const evidence = z
  .array(z.string().regex(/^(c[1-9]\d*|s[1-8])$/))
  .min(1)
  .max(5);
const unit = z.enum(["%", "ms", "tokens/s", "points"]);
const origin = z.enum(["vendor_reported", "independently_measured"]);
const value = z.number().nonnegative().max(1_000_000);
const https = z.url({ protocol: /^https$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password;
});
const glyph = z.enum([
  "input",
  "process",
  "output",
  "review",
  "storage",
  "network",
  "device",
  "science",
]);

export const benchmarkFactSchema = z
  .strictObject({
    model: label,
    metric: label,
    unit,
    value,
    conditions: label,
  })
  .refine((fact) => fact.unit !== "%" || fact.value <= 100);

const visualStep = z.strictObject({ id: key, label, detail: copy, glyph, evidence });
const base = z.strictObject({
  version: z.literal(1),
  title: label,
  caption: copy,
  accessibility_description: copy,
  evidence,
});
const benchmarkSeries = z
  .strictObject({
    id: key,
    label,
    metric: label,
    unit,
    conditions: label,
    origin,
    caption: copy,
    points: z.array(z.strictObject({ label, value, evidence })).min(2).max(8),
  })
  .refine(
    (series) =>
      distinct(series.points.map((point) => point.label)) &&
      (series.unit !== "%" || series.points.every((point) => point.value <= 100)),
  );

export const visualSchema = z
  .discriminatedUnion("type", [
    base.extend({
      type: z.enum(["workflow", "concept", "steps"]),
      steps: z.array(visualStep).min(2).max(5),
    }),
    base.extend({
      type: z.literal("timeline"),
      milestones: z
        .array(visualStep.extend({ date: z.iso.date() }))
        .min(2)
        .max(6),
    }),
    base.extend({ type: z.literal("before_after"), before: visualStep, after: visualStep }),
    base.extend({
      type: z.enum(["architecture", "knowledge_map"]),
      nodes: z.array(visualStep).min(2).max(5),
      connections: z
        .array(z.strictObject({ source: key, target: key, label }))
        .min(1)
        .max(8),
    }),
    base.extend({ type: z.literal("benchmark"), series: z.array(benchmarkSeries).min(1).max(4) }),
    base.extend({ type: z.literal("media"), asset_id: key }),
  ])
  .refine((visual) => {
    if ("steps" in visual) return distinct(visual.steps.map((step) => step.id));
    if ("milestones" in visual)
      return (
        distinct(visual.milestones.map((step) => step.id)) &&
        visual.milestones.every(
          (step, index) => index === 0 || step.date > visual.milestones[index - 1].date,
        )
      );
    if ("before" in visual) return visual.before.id !== visual.after.id;
    if ("series" in visual) return distinct(visual.series.map((series) => series.id));
    if ("nodes" in visual) {
      const ids = visual.nodes.map((node) => node.id);
      const linked = new Set(
        visual.connections.flatMap((connection) => [connection.source, connection.target]),
      );
      return (
        distinct(ids) &&
        ids.every((id) => linked.has(id)) &&
        linked.size === ids.length &&
        visual.connections.every((connection) => connection.source !== connection.target) &&
        distinct(
          visual.connections.map((connection) => connection.source + ":" + connection.target),
        )
      );
    }
    return true;
  });

function distinct(values: string[]) {
  return new Set(values).size === values.length;
}

const mediaBase = z.strictObject({
  origin: z.enum(["illustration", "documentary", "product_screenshot"]),
  alt: copy,
  credit: copy,
  url: https,
  license: label,
  license_url: https,
  policy_url: https,
});
const mediaSchema = z.discriminatedUnion("kind", [
  mediaBase.extend({
    kind: z.literal("image"),
    src: z.string().regex(/^\/images\/[a-z0-9-]+\.(?:webp|jpg|png)$/),
    width: z.number().int().positive().max(6000),
    height: z.number().int().positive().max(6000),
  }),
  mediaBase.extend({
    kind: z.literal("video"),
    src: z.string().regex(/^\/media\/[a-z0-9-]+\.(?:mp4|webm)$/),
    captions: z.string().regex(/^\/media\/[a-z0-9-]+\.vtt$/),
    transcript: z.string().min(1).max(6000),
  }),
]);
export const visualMedia = z.record(key, mediaSchema).parse(mediaCatalog);

export type VisualSpec = z.infer<typeof visualSchema>;
export type VisualStep = z.infer<typeof visualStep>;
export type VisualGlyph = z.infer<typeof glyph>;

type EvidenceClaim = {
  id: string;
  source_urls: string[];
  measurement: string;
  benchmark?: z.infer<typeof benchmarkFactSchema> | null;
  milestone?: string | null;
};

export function checkVisualEvidence(
  visual: VisualSpec,
  sourceUrls: string[],
  evidenceClaims: EvidenceClaim[],
): boolean {
  const claims = new Map(evidenceClaims.map((claim) => [claim.id, claim]));
  const urls = new Set(sourceUrls);
  const sourceIds = new Set(sourceUrls.map((_, index) => "s" + (index + 1)));
  const allRefs = [...visual.evidence];
  if ("steps" in visual) allRefs.push(...visual.steps.flatMap((step) => step.evidence));
  if ("before" in visual) allRefs.push(...visual.before.evidence, ...visual.after.evidence);
  if ("nodes" in visual) allRefs.push(...visual.nodes.flatMap((node) => node.evidence));
  if ("milestones" in visual) {
    if (
      visual.milestones.some(
        (item) => !item.evidence.some((ref) => claims.get(ref)?.milestone === item.date),
      )
    )
      return false;
    allRefs.push(...visual.milestones.flatMap((item) => item.evidence));
  }
  if ("series" in visual) {
    for (const series of visual.series) {
      let shared: Set<string> | undefined;
      for (const point of series.points) {
        allRefs.push(...point.evidence);
        const reports = new Set(
          point.evidence.flatMap((ref) => {
            const claim = claims.get(ref);
            const fact = claim?.benchmark;
            return claim?.measurement === series.origin &&
              fact?.model === point.label &&
              fact.metric === series.metric &&
              fact.value === point.value &&
              fact.unit === series.unit &&
              fact.conditions === series.conditions
              ? claim.source_urls
              : [];
          }),
        );
        shared = shared ? new Set([...shared].filter((report) => reports.has(report))) : reports;
        if (!shared.size) return false;
      }
    }
  }
  if (visual.type === "media" && !urls.has(visualMedia[visual.asset_id]?.url)) return false;
  return allRefs.every(
    (ref) => sourceIds.has(ref) || claims.get(ref)?.source_urls.every((url) => urls.has(url)),
  );
}
