import { z } from "zod";

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const run = z.object({
  id: z.uuid(),
  cluster_id: count,
  candidate_title: z.string(),
  status: z.enum(["running", "review", "withheld", "ready"]),
  reason: z.string(),
  cache_hits: count,
  created_at: instant,
  updated_at: instant,
  expires_at: instant,
  score: z.number().nullable(),
});
export const workflowOverview = z.object({ runs: z.array(run).max(30) });
export const workflowDetails = run.extend({
  rank: z
    .object({
      importance: z.number(),
      novelty: z.number(),
      recency: z.number(),
      impact: z.number(),
      reliability: z.number(),
      relevance: z.number(),
      score: z.number(),
    })
    .nullable(),
  ledger: z.array(
    z.object({
      id: z.string(),
      url: z.url({ protocol: /^https$/ }),
      title: z.string(),
      publisher: z.string(),
      author: z.string().nullish(),
      role: z.string(),
      status: z.string(),
      published_at: instant,
      retrieved_at: instant,
      excerpt: z.string(),
    }),
  ),
  claims: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      kind: z.string(),
      status: z.string(),
      measurement: z.string(),
      evidence: z.array(
        z.object({
          source_id: z.string(),
          quote: z.string(),
          relation: z.enum(["supports", "contradicts"]),
        }),
      ),
    }),
  ),
  traces: z.array(
    z.object({
      stage: z.string(),
      started_at: instant,
      duration_ms: count,
      outcome: z.string(),
      detail: z.string(),
    }),
  ),
  usage: z.array(
    z.object({
      stage: z.string(),
      model: z.string(),
      provider: z.string(),
      outcome: z.string(),
      input_tokens: count.nullable(),
      output_tokens: count.nullable(),
      estimated_usd: z.number().nonnegative().nullable(),
    }),
  ),
  issues: z.array(z.string()),
  fetches: count,
  attempt: count,
  decision: z.string().nullable(),
});
export type WorkflowOverview = z.infer<typeof workflowOverview>;
export type WorkflowDetails = z.infer<typeof workflowDetails>;
