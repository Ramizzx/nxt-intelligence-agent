"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowRight, GitFork, RefreshCw } from "lucide-react";
import { EmptyState } from "@nxt/ui";
import {
  workflowDetails,
  workflowOverview,
  type WorkflowDetails,
  type WorkflowOverview,
} from "@/lib/intelligence";
import { useReader } from "@/lib/reader";
import styles from "./intelligence-dashboard.module.css";

const steps = [
  ["discovery", "Discovery"],
  ["research", "Research"],
  ["verification", "Verification"],
  ["editorial", "Editorial ranking"],
  ["summarization", "Summarization"],
  ["quality_control", "Quality control"],
  ["visual_planning", "Visual planning"],
] as const;
const rankFactors = {
  importance: "Importance",
  novelty: "Novelty",
  recency: "Recency",
  impact: "Practical impact",
  reliability: "Source reliability",
  relevance: "AI and technology relevance",
} as const;
const wording = (status: string) => status.replaceAll("_", " ");
const runStatus = {
  ready: "Verified draft",
  review: "Needs review",
  running: "Processing",
  withheld: "Withheld",
};
const reasons: Record<string, string> = {
  insufficient_evidence: "The evidence does not establish the event.",
  mixed_evidence: "Some claims need editorial judgment before drafting can continue.",
  verification_unavailable: "The model did not return a usable claim extraction.",
  quality_failed: "The draft did not pass its bounded quality checks.",
  workflow_timeout: "The run timed out. The next attempt can resume at its checkpoint.",
  below_editorial_threshold: "The story scored below the editorial threshold.",
  editor_withheld: "An editor withheld this story.",
  invalid_candidate: "The story metadata failed discovery checks.",
  superseded: "New evidence superseded this run.",
};

function StageMap({ run }: { run?: WorkflowDetails | null }) {
  const finished = new Map(run?.traces.map((trace) => [trace.stage, trace]));
  return (
    <section aria-labelledby="workflow-stages" className={styles.stageMap}>
      <h2 id="workflow-stages">Graph stages</h2>
      <ol className={styles.stages}>
        {steps.map(([key, label], index) => (
          <li
            key={key}
            className={styles.stage}
            data-state={finished.has(key) ? "complete" : "pending"}
          >
            <strong>{label}</strong>
            <span>
              {run
                ? finished.has(key)
                  ? wording(finished.get(key)!.outcome)
                  : "Pending"
                : "Awaiting run"}
            </span>
            {index < steps.length - 1 && (
              <ArrowRight className={styles.connector} size={14} aria-hidden="true" />
            )}
          </li>
        ))}
      </ol>
      <div className={styles.reviewBranch}>
        <ArrowDown size={16} aria-hidden="true" />
        <strong>Human review</strong>
        <span>
          {run?.status === "review"
            ? "Awaiting decision"
            : run?.decision
              ? wording(run.decision)
              : "Evidence or quality exception"}
        </span>
      </div>
    </section>
  );
}

function RunDetails({ run, locale }: { run: WorkflowDetails; locale: string }) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const format = (value: string) => date.format(new Date(value));
  const inputTokens = run.usage.reduce((sum, item) => sum + (item.input_tokens ?? 0), 0);
  const outputTokens = run.usage.reduce((sum, item) => sum + (item.output_tokens ?? 0), 0);
  const costs = run.usage.flatMap((item) =>
    item.estimated_usd === null ? [] : [item.estimated_usd],
  );
  const someUsageMissing = run.usage.some(
    (item) => item.input_tokens === null || item.output_tokens === null,
  );
  return (
    <article className={styles.details} aria-labelledby="workflow-run-title">
      <header>
        <p className={styles.quiet}>
          Cluster {run.cluster_id} · <time dateTime={run.updated_at}>{format(run.updated_at)}</time>
        </p>
        <h2 id="workflow-run-title">{run.candidate_title}</h2>
        <p>
          <strong>{runStatus[run.status]}</strong>
          {run.reason && <> · {reasons[run.reason] ?? wording(run.reason)}</>}
        </p>
        <p className={styles.quiet}>
          Run <code>{run.id}</code>
        </p>
      </header>
      <StageMap run={run} />
      {run.rank && (
        <section aria-labelledby="workflow-rank">
          <h2 id="workflow-rank">
            Editorial score <span className={styles.score}>{run.rank.score.toFixed(1)} / 100</span>
          </h2>
          <dl className={styles.metrics}>
            {Object.entries(rankFactors).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{Math.round(run.rank![key as keyof typeof rankFactors] * 100)}%</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section aria-labelledby="workflow-evidence">
        <h2 id="workflow-evidence">Source ledger</h2>
        {run.ledger.length ? (
          <ul className={styles.records} role="list">
            {run.ledger.map((entry) => (
              <li key={entry.id} id={`ledger-${entry.id}`}>
                <div className={styles.recordHeader}>
                  <strong>
                    {entry.id.toUpperCase()} ·{" "}
                    <a href={entry.url} target="_blank" rel="noreferrer">
                      {entry.title}
                    </a>
                  </strong>
                  <span data-state={entry.status}>{wording(entry.status)}</span>
                </div>
                <p className={styles.quiet}>
                  {entry.publisher}
                  {entry.author && <> · {entry.author}</>} · {wording(entry.role)}
                </p>
                <p className={styles.quiet}>
                  Published <time dateTime={entry.published_at}>{format(entry.published_at)}</time>{" "}
                  · Retrieved{" "}
                  <time dateTime={entry.retrieved_at}>{format(entry.retrieved_at)}</time>
                </p>
                {entry.excerpt && <blockquote>{entry.excerpt}</blockquote>}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.quiet}>No evidence has been recorded.</p>
        )}
      </section>
      <section aria-labelledby="workflow-claims">
        <h2 id="workflow-claims">Claim verification</h2>
        {run.claims.length ? (
          <ul className={styles.records} role="list">
            {run.claims.map((claim) => (
              <li key={claim.id}>
                <div className={styles.recordHeader}>
                  <strong>
                    {claim.id.toUpperCase()} · {claim.text}
                  </strong>
                  <span data-state={claim.status}>{wording(claim.status)}</span>
                </div>
                <p className={styles.quiet}>
                  {wording(claim.kind)}
                  {claim.measurement !== "none" && <> · {wording(claim.measurement)}</>}
                </p>
                {claim.evidence.length > 0 && (
                  <ul className={styles.quotes}>
                    {claim.evidence.map((quote, index) => (
                      <li key={quote.source_id + index}>
                        <a href={`#ledger-${quote.source_id}`}>{quote.source_id.toUpperCase()}</a>{" "}
                        {quote.relation} · “{quote.quote}”
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.quiet}>No claims have been evaluated.</p>
        )}
      </section>
      <section aria-labelledby="workflow-trace">
        <h2 id="workflow-trace">Execution trace</h2>
        <p className={styles.quiet}>
          {run.fetches} research fetch attempts · {run.attempt} drafts attempted · {run.cache_hits}{" "}
          cache hits
        </p>
        {run.traces.length > 0 && (
          <ol className={styles.records}>
            {run.traces.map((trace, index) => (
              <li key={index} className={styles.trace}>
                <strong>{wording(trace.stage)}</strong>
                <span>
                  {wording(trace.outcome)}
                  {trace.detail && <> · {wording(trace.detail)}</>}
                </span>
                <span className={styles.quiet}>
                  {trace.duration_ms.toLocaleString(locale)} ms · {format(trace.started_at)}
                </span>
              </li>
            ))}
          </ol>
        )}
        {run.issues.length > 0 && (
          <p className={styles.quiet}>Quality issues · {run.issues.map(wording).join(" · ")}</p>
        )}
      </section>
      <section aria-labelledby="workflow-usage">
        <h2 id="workflow-usage">Model usage</h2>
        {run.usage.length ? (
          <>
            <p>
              {inputTokens.toLocaleString(locale)} input tokens ·{" "}
              {outputTokens.toLocaleString(locale)} output tokens
              {someUsageMissing && " · Partial usage reporting"}
            </p>
            <p className={styles.quiet}>
              {costs.length
                ? `Estimated cost $${costs.reduce((sum, value) => sum + value, 0).toFixed(6)}${costs.length < run.usage.length ? " · Partial estimate" : ""}`
                : "Cost estimate unavailable"}
            </p>
            <ul className={styles.records} role="list">
              {run.usage.map((item, index) => (
                <li key={index} className={styles.trace}>
                  <strong>{item.model}</strong>
                  <span>
                    {wording(item.stage)} · {item.provider} · {wording(item.outcome)}
                  </span>
                  <span className={styles.quiet}>
                    {item.input_tokens ?? "—"} in · {item.output_tokens ?? "—"} out
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className={styles.quiet}>No model calls have been recorded.</p>
        )}
      </section>
    </article>
  );
}

export function IntelligenceDashboard({ connected }: { connected: boolean }) {
  const { locale } = useReader();
  const [token, setToken] = useState("");
  const [overview, setOverview] = useState<WorkflowOverview | null>(null);
  const [detail, setDetail] = useState<WorkflowDetails | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function read(runId?: string, index = true) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    async function load(id?: string) {
      const response = await fetch(`/api/admin/intelligence${id ? "?run=" + id : ""}`, {
        cache: "no-store",
        signal: controller.signal,
        headers: { Authorization: "Bearer " + token.trim() },
      });
      const data = await response.json();
      if (!response.ok) {
        if (!controller.signal.aborted && response.status === 401) {
          setOverview(null);
          setDetail(null);
        }
        throw new Error(
          typeof data.message === "string" ? data.message : "Could not load workflow status.",
        );
      }
      return data;
    }
    try {
      const listing = index ? workflowOverview.parse(await load()) : overview;
      const selected = listing?.runs.find((run) => run.id === runId)?.id ?? listing?.runs[0]?.id;
      const next = selected ? workflowDetails.parse(await load(selected)) : null;
      if (!controller.signal.aborted) {
        setOverview(listing);
        setDetail(next);
      }
    } catch (problem) {
      if (!controller.signal.aborted)
        setError(
          problem instanceof Error && problem.name === "Error"
            ? problem.message
            : "Could not load workflow status.",
        );
    } finally {
      if (request.current === controller) setBusy(false);
    }
  }

  function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void read();
  }

  function signOut() {
    request.current?.abort();
    request.current = null;
    setToken("");
    setOverview(null);
    setDetail(null);
    setError("");
    setBusy(false);
  }

  if (!connected)
    return (
      <div className={styles.dashboard}>
        <StageMap />
        <EmptyState icon={<GitFork size={27} />} title="Live traces require the NXT API">
          <p>Connect the live API to see run status, evidence, and model usage.</p>
        </EmptyState>
      </div>
    );

  return (
    <div className={styles.dashboard}>
      {!overview ? (
        <form className={styles.signIn} onSubmit={open}>
          <h2>Operator access</h2>
          <label htmlFor="workflow-token">Operator token</label>
          <input
            id="workflow-token"
            type="password"
            autoComplete="off"
            required
            minLength={32}
            maxLength={256}
            value={token}
            onChange={(event) => setToken(event.currentTarget.value)}
          />
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? "Loading…" : "Open workflow"}
          </button>
        </form>
      ) : (
        <section className={styles.controls} aria-label="Run selection">
          <label>
            Recent runs
            <select
              value={detail?.id ?? ""}
              onChange={(event) => void read(event.currentTarget.value, false)}
              disabled={busy || !overview.runs.length}
            >
              {overview.runs.length ? (
                overview.runs.map((run) => (
                  <option key={run.id} value={run.id}>
                    {run.candidate_title} · {runStatus[run.status]}
                  </option>
                ))
              ) : (
                <option value="">No runs yet</option>
              )}
            </select>
          </label>
          <div>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void read(detail?.id)}
            >
              <RefreshCw size={16} aria-hidden="true" /> {busy ? "Loading…" : "Refresh"}
            </button>
            <button type="button" className="button secondary" onClick={signOut}>
              Sign out
            </button>
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {overview?.usage && (
        <section className="reader-card" aria-labelledby="cost-usage-heading">
          <h2 id="cost-usage-heading">Workflow usage and cost</h2>
          <p>
            Last {overview.usage.days} days · {overview.usage.runs} runs · {overview.usage.ready}{" "}
            ready for publication
          </p>
          <dl className="operational-metrics">
            <div>
              <dt>Model attempts</dt>
              <dd>{overview.usage.attempts}</dd>
            </div>
            <div>
              <dt>Failed attempts</dt>
              <dd>{overview.usage.failed_attempts}</dd>
            </div>
            <div>
              <dt>Fallback attempts</dt>
              <dd>{overview.usage.fallback_attempts}</dd>
            </div>
            <div>
              <dt>Quality retries</dt>
              <dd>{overview.usage.quality_retries}</dd>
            </div>
            <div>
              <dt>Cache hits</dt>
              <dd>{overview.usage.cache_hits}</dd>
            </div>
            <div>
              <dt>Reported token usage</dt>
              <dd>
                {overview.usage.reported_input_tokens.toLocaleString(locale)} input ·{" "}
                {overview.usage.reported_output_tokens.toLocaleString(locale)} output
              </dd>
            </div>
            <div>
              <dt>Estimated spend</dt>
              <dd>
                {overview.usage.estimated_usd == null
                  ? "Unknown"
                  : `$${overview.usage.estimated_usd.toFixed(4)} USD`}
              </dd>
              <small>
                {overview.usage.priced_attempts} of {overview.usage.attempts} attempts priced
              </small>
            </div>
            <div>
              <dt>Estimated cost per ready story</dt>
              <dd>
                {overview.usage.estimated_usd_per_ready_story == null
                  ? "Unknown"
                  : `$${overview.usage.estimated_usd_per_ready_story.toFixed(4)} USD`}
              </dd>
              <small>{overview.usage.fully_priced_ready} ready stories with complete pricing</small>
            </div>
          </dl>
        </section>
      )}
      {detail ? <RunDetails run={detail} locale={locale} /> : <StageMap />}
    </div>
  );
}
