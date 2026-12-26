import { z } from "zod";
import { benchmarkFactSchema, checkVisualEvidence, visualSchema } from "./visuals";

export * from "./radar";
export { visualMedia, type VisualGlyph, type VisualSpec, type VisualStep } from "./visuals";

export const categories = [
  "AI",
  "Technology",
  "Science",
  "Business",
  "Sports",
  "Entertainment",
] as const;
export const readingModes = ["simple", "professional", "technical"] as const;
export const storyKinds = ["Model", "Tool", "Research", "Story"] as const;
export const sectionLabels = {
  what: "What happened?",
  how: "How does it work?",
  why: "Why does it matter?",
  action: "What can I do with it?",
  limits: "Limitations and uncertainties",
} as const;

export const slugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(100);
const sourceSchema = z.object({
  publisher: z.string().min(1).max(100),
  author: z.string().min(1).max(180).nullish(),
  title: z.string().min(1).max(220),
  url: z
    .url({ protocol: /^https$/ })
    .max(2000)
    .refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password;
    }),
});
const explanation = z.record(z.enum(readingModes), z.string().min(15).max(1200));
export const storySchema = z
  .object({
    slug: slugSchema,
    title: z.string().min(1).max(130),
    dek: z.string().min(1).max(320),
    category: z.enum(categories),
    kind: z.enum(storyKinds),
    published_at: z.iso.date(),
    minutes: z.number().int().min(1).max(10),
    tags: z.array(z.string()).max(12),
    sources: z.array(sourceSchema).min(1).max(8),
    takeaway: explanation.nullish(),
    editorial_score: z.number().min(0).max(100).nullish(),
    visual: visualSchema.nullish(),
    evidence: z
      .object({
        claims: z
          .array(
            z.object({
              id: z.string().regex(/^c[1-9]\d*$/),
              text: z.string().max(280),
              measurement: z.enum(["none", "vendor_reported", "independently_measured"]),
              kind: z
                .enum([
                  "event",
                  "architecture",
                  "capability",
                  "availability",
                  "pricing",
                  "specification",
                  "benchmark",
                  "limitation",
                  "context",
                ])
                .nullish(),
              benchmark: benchmarkFactSchema.nullish(),
              milestone: z.iso.date().nullish(),
              source_urls: z
                .array(z.url({ protocol: /^https$/ }))
                .min(1)
                .max(8),
            }),
          )
          .max(12),
        fields: z.record(z.string(), z.array(z.string()).max(5)),
      })
      .nullish(),
    art: z
      .object({
        src: z.string().regex(/^\/images\/[a-z0-9-]+\.webp$/),
        alt: z.string().min(1).max(220),
        credit: z.string().min(1).max(220),
      })
      .nullable(),
    sections: z.object({
      what: explanation,
      how: explanation,
      why: explanation,
      action: explanation,
      limits: explanation,
    }),
  })
  .refine(
    (story) =>
      !story.visual ||
      checkVisualEvidence(
        story.visual,
        story.sources.map((source) => source.url),
        story.evidence?.claims ?? [],
      ),
    { path: ["visual"], message: "Visual data must match the story's evidence" },
  );

export const catalogSchema = z.object({
  mode: z.enum(["demo", "live"]),
  date: z.iso.date(),
  updated_at: z.iso.datetime({ offset: true }).nullable(),
  feature: slugSchema.nullable(),
  essentials: z.array(slugSchema),
  emerging: z.array(slugSchema),
  stories: z.array(storySchema).max(120),
});

export const askRequestSchema = z.object({
  question: z.string().trim().min(3).max(500),
  mode: z.enum(readingModes).default("simple"),
  context_slug: slugSchema.nullish(),
  context_models: z.array(slugSchema).max(2).default([]),
  conversation_id: z.uuid().nullish(),
  turn_id: z.uuid().nullish(),
});
export const askCitationSchema = sourceSchema.extend({
  story_slug: slugSchema.nullish(),
  model_id: slugSchema.nullish(),
  story_date: z.iso.date().nullish(),
  source_date: z.iso.date().nullish(),
  origin: z.string().max(80).nullish(),
});
export const askBlockSchema = z.object({
  kind: z.enum(["facts", "analysis", "uncertainty"]),
  text: z.string().min(1).max(1600),
  citations: z.array(z.number().int().min(1).max(24)).max(16),
});
export const askResponseSchema = z.object({
  answer: z.string().min(1).max(3000),
  citations: z.array(askCitationSchema).max(24),
  matched_story: slugSchema.nullable(),
  status: z.enum(["answered", "insufficient_evidence"]),
  blocks: z.array(askBlockSchema).max(12).default([]),
  follow_ups: z.array(z.string().max(500)).max(3).default([]),
  model_ids: z.array(slugSchema).max(4).default([]),
  conversation_id: z.uuid().nullish(),
});
export const askEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status"), message: z.string().max(240) }),
  z.object({ type: z.literal("block"), block: askBlockSchema }),
  z.object({ type: z.literal("done"), reply: askResponseSchema }),
  z.object({ type: z.literal("error"), message: z.string().max(240) }),
]);
export const askTurnSchema = z.object({
  id: z.uuid(),
  question: z.string().min(3).max(500),
  reply: askResponseSchema,
});
const askThreadSummary = z.object({
  id: z.uuid(),
  title: z.string().max(100),
  updated_at: z.iso.datetime({ offset: true }),
});
export const askThreadSchema = askThreadSummary.extend({
  turns: z.array(askTurnSchema).max(24),
  version: z.number().int(),
});
export const askHistorySchema = z.object({
  mode: z.enum(["demo", "live"]),
  account: z.uuid().nullish(),
  conversations: z.array(askThreadSummary).max(30),
});

export type Category = (typeof categories)[number];
export type ReadingMode = (typeof readingModes)[number];
export type Story = z.infer<typeof storySchema>;
export type Catalog = z.infer<typeof catalogSchema>;
export type AskRequest = z.infer<typeof askRequestSchema>;
export type AskResponse = z.infer<typeof askResponseSchema>;
export type AskBlock = z.infer<typeof askBlockSchema>;
export type AskTurn = z.infer<typeof askTurnSchema>;
export type AskHistory = z.infer<typeof askHistorySchema>;
