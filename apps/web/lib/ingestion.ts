import { z } from "zod";

const count = z.number().int().nonnegative();
const instant = z.iso.datetime({ offset: true });

export const ingestionOverview = z.object({
  window_days: count,
  generated_at: instant,
  totals: z.object({
    sources_enabled: count,
    collected: count,
    duplicates: count,
    rejected: count,
    failures: count,
    retry_attempts: count,
  }),
  sources: z.array(
    z.object({
      id: z.string(),
      publisher: z.string(),
      connector: z.string(),
      enabled: z.boolean(),
      is_primary: z.boolean(),
      next_run_at: instant,
      last_success_at: instant.nullable(),
      health: z.enum(["disabled", "pending", "healthy", "running", "degraded", "stale"]),
    }),
  ),
  runs: z.array(
    z.object({
      id: count,
      source_id: z.string(),
      trigger_kind: z.enum(["manual", "scheduled", "replay"]),
      status: z.enum(["queued", "running", "completed", "partial", "failed"]),
      queued_at: instant,
      finished_at: instant.nullable(),
      discovered: count,
      collected: count,
      duplicates: count,
      rejected: count,
    }),
  ),
  errors: z.array(
    z.object({
      job_id: count,
      run_id: count,
      source_id: z.string(),
      kind: z.enum(["fetch", "article", "draft"]),
      attempt: count,
      code: z.string(),
      detail: z.string(),
      recorded_at: instant,
      dead: z.boolean(),
    }),
  ),
});

export type IngestionOverview = z.infer<typeof ingestionOverview>;
