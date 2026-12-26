import { z } from "zod";

export const radarKeySchema = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
export const radarKinds = ["model", "tool", "product"] as const;
export const radarCapabilities = [
  "reasoning",
  "coding",
  "tool-calling",
  "structured-output",
  "embeddings",
  "video-generation",
] as const;

const day = z.iso.date();
const key = radarKeySchema;
const text = z.string().trim().min(1).max(640);
const source = z.strictObject({
  title: text,
  publisher: text,
  url: z
    .url({ protocol: /^https$/ })
    .max(1024)
    .refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return !url.username && !url.password && !/[\s\\]/.test(value);
    }),
  kind: z.enum(["official", "independent"]),
  published_on: day.nullish(),
});
const verified = <T extends z.ZodType>(value: T) =>
  z.strictObject({
    value,
    checked_on: day,
    refs: z.array(key).min(1).max(6),
  });
const modality = z.enum(["text", "image", "audio", "video", "embedding"]);
const price = z
  .strictObject({
    amount: z.number().nonnegative(),
    currency: z.enum(["USD", "EUR", "GBP"]),
    unit: z.enum(["million tokens", "request", "second", "month"]),
    direction: z.enum(["input", "output", "service"]),
    basis: z.enum(["standard", "cached", "batch", "subscription"]),
    band: text,
  })
  .refine(
    (value) =>
      (value.unit === "million tokens") === (value.direction !== "service") &&
      (value.unit === "month") === (value.basis === "subscription"),
  );
const benchmark = z
  .strictObject({
    name: text,
    suite: key,
    cohort: key.nullish(),
    methodology: text,
    configuration: text,
    score: z.number().nonnegative(),
    unit: z.enum(["percent", "points", "minutes"]),
  })
  .refine((value) => value.unit !== "percent" || value.score <= 100);

const fieldSchemas = {
  identity: verified(z.strictObject({ name: text, provider: text })),
  release: verified(day),
  availability: verified(
    z.strictObject({
      status: z.enum(["available", "preview", "rolling-out", "withdrawn"]),
      scope: text,
    }),
  ).nullish(),
  weights: verified(z.enum(["open-weight", "proprietary"])).nullish(),
  inputs: verified(z.array(modality).min(1).max(5)).nullish(),
  outputs: verified(z.array(modality).min(1).max(5)).nullish(),
  context: verified(
    z.strictObject({
      tokens: z.union([
        z.number().int().positive().max(100_000_000),
        z.string().regex(/^[1-9][0-9]{0,2}(\.[0-9]{1,3})?[KMB]$/),
      ]),
      scope: z.enum(["total context", "input limit", "sequence limit"]),
    }),
  ).nullish(),
  prices: verified(z.array(price).min(1).max(16)).nullish(),
  license: verified(text).nullish(),
  api: verified(text).nullish(),
  capabilities: verified(z.array(z.enum(radarCapabilities)).min(1).max(6)).nullish(),
  limitations: verified(z.array(text).min(1).max(12)).nullish(),
  links: verified(z.strictObject({ docs: key, try_it: key.nullish() })),
  predecessor: verified(z.strictObject({ id: key, change: text })).nullish(),
  guidance: verified(
    z.strictObject({ audience: text, use_cases: z.array(text).min(1).max(5) }),
  ).nullish(),
  benchmarks: z.array(verified(benchmark)).max(12).default([]),
  claims: z.array(verified(text)).max(8).default([]),
  independent: z.array(verified(text)).max(8).default([]),
  open_questions: z.array(verified(text)).max(8).default([]),
};

export const radarSnapshotSchema = z
  .strictObject({
    as_of: day,
    sources: z.record(key, source),
    ...fieldSchemas,
  })
  .superRefine((snapshot, context) => {
    const today = new Date().toISOString().slice(0, 10);
    if (snapshot.release.value > snapshot.as_of || snapshot.as_of > today) {
      context.addIssue({ code: "custom", path: ["as_of"], message: "Invalid snapshot chronology" });
    }
    for (const name of Object.keys(fieldSchemas) as (keyof typeof fieldSchemas)[]) {
      const value = snapshot[name];
      if (!value) continue;
      for (const field of Array.isArray(value) ? value : [value]) {
        const sources = field.refs.map((ref) => snapshot.sources[ref]);
        const expected = name === "independent" ? "independent" : "official";
        if (
          field.checked_on < snapshot.release.value ||
          field.checked_on > today ||
          new Set(field.refs).size !== field.refs.length ||
          sources.some(
            (item) => !item || (item.published_on && item.published_on > field.checked_on),
          ) ||
          (name === "benchmarks"
            ? sources.length !== 1
            : name !== "open_questions" && sources.some((item) => item?.kind !== expected))
        )
          context.addIssue({
            code: "custom",
            path: [name],
            message: "Invalid or missing field evidence",
          });
      }
    }
    const {
      refs,
      value: { docs, try_it },
    } = snapshot.links;
    if (!refs.includes(docs) || (try_it && !refs.includes(try_it))) {
      context.addIssue({
        code: "custom",
        path: ["links"],
        message: "Official links must be sourced",
      });
    }
  });

export const radarEntrySchema = z
  .strictObject({
    id: key,
    kind: z.enum(radarKinds),
    snapshots: z.array(radarSnapshotSchema).min(1).max(50),
  })
  .refine(
    ({ snapshots, id }) =>
      snapshots.every(
        (item, index) =>
          item.release.value === snapshots[0].release.value &&
          (!index || item.as_of > snapshots[index - 1].as_of) &&
          item.predecessor?.value.id !== id,
      ),
    "Snapshots must be chronological with a consistent release date",
  );
const mode = z.enum(["demo", "live"]);
export const radarCatalogSchema = z
  .strictObject({
    mode,
    entries: z.array(radarEntrySchema).max(100),
  })
  .refine(({ entries }) => new Set(entries.map(({ id }) => id)).size === entries.length);
export const radarProfileSchema = z.strictObject({ mode, entry: radarEntrySchema });

export type RadarCatalog = z.infer<typeof radarCatalogSchema>;
export type RadarEntry = z.infer<typeof radarEntrySchema>;
export type RadarSnapshot = z.infer<typeof radarSnapshotSchema>;
export type RadarPrice = z.infer<typeof price>;
