"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Activity, RefreshCw } from "lucide-react";
import { EmptyState } from "@nxt/ui";
import { ingestionOverview, type IngestionOverview } from "@/lib/ingestion";
import { useReader } from "@/lib/reader";
import styles from "./ingestion-dashboard.module.css";

export function IngestionDashboard({ connected }: { connected: boolean }) {
  const { locale } = useReader();
  const [token, setToken] = useState("");
  const [overview, setOverview] = useState<IngestionOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function refresh() {
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/ingestion", {
        headers: { Authorization: "Bearer " + token.trim() },
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.json();
        if (!controller.signal.aborted && (response.status === 401 || response.status === 404))
          setOverview(null);
        throw new Error(
          typeof body.message === "string" ? body.message : "Could not read ingestion status.",
        );
      }
      const payload = ingestionOverview.safeParse(await response.json());
      if (!payload.success) throw new Error("The ingestion API returned an invalid dashboard.");
      if (!controller.signal.aborted) setOverview(payload.data);
    } catch (problem) {
      if (!controller.signal.aborted) {
        const message =
          problem instanceof Error && !(problem instanceof SyntaxError)
            ? problem.message
            : "Could not read ingestion status.";
        setError(message);
      }
    } finally {
      if (request.current === controller) {
        setLoading(false);
        request.current = null;
      }
    }
  }

  function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void refresh();
  }

  function close() {
    request.current?.abort();
    request.current = null;
    setToken("");
    setOverview(null);
    setError("");
    setLoading(false);
  }

  if (!connected)
    return (
      <EmptyState
        icon={<Activity size={28} />}
        title="Live ingestion is unavailable in the standalone demo"
      >
        <p>Connect the web app to the live NXT API to view ingestion status.</p>
      </EmptyState>
    );

  if (!overview)
    return (
      <form className={styles.signIn} onSubmit={open}>
        <h2>Operator access</h2>
        <label htmlFor="operator-token">Operator token</label>
        <input
          id="operator-token"
          type="password"
          value={token}
          autoComplete="off"
          required
          minLength={32}
          maxLength={256}
          onChange={(event) => setToken(event.currentTarget.value)}
        />
        <button type="submit" className="button primary" disabled={loading}>
          {loading ? "Loading…" : "Open dashboard"}
        </button>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </form>
    );

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const number = new Intl.NumberFormat(locale);
  const { totals } = overview;
  const cards = [
    ["Enabled sources", totals.sources_enabled],
    ["Articles collected", totals.collected],
    ["Duplicates removed", totals.duplicates],
    ["Processing failures", totals.failures],
  ] as const;
  const publisher = new Map(overview.sources.map((source) => [source.id, source.publisher]));

  return (
    <div className={styles.dashboard}>
      <div className={styles.toolbar}>
        <p>
          Updated{" "}
          <time dateTime={overview.generated_at}>
            {date.format(new Date(overview.generated_at))}
          </time>
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className="button secondary"
            onClick={() => void refresh()}
            disabled={loading}
          >
            <RefreshCw size={16} aria-hidden="true" /> {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button type="button" className="button secondary" onClick={close}>
            Sign out
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <section aria-labelledby="ingestion-activity">
        <h2 id="ingestion-activity">Ingestion activity</h2>
        <p className={styles.note}>
          Past {overview.window_days} days · {number.format(totals.retry_attempts)} retries ·{" "}
          {number.format(totals.rejected)} rejected entries
        </p>
        <dl className={styles.metrics}>
          {cards.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{number.format(value)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="source-health">
        <h2 id="source-health">Source health</h2>
        {overview.sources.length ? (
          <ul className={styles.rows} role="list">
            {overview.sources.map((source) => (
              <li key={source.id}>
                <div>
                  <strong>{source.publisher}</strong>
                  <span className={styles.note}>
                    {source.connector}
                    {source.is_primary && " · Primary source"}
                  </span>
                </div>
                <div>
                  <span className={styles.label} data-status={source.health}>
                    {source.health}
                  </span>
                </div>
                <div>
                  <span className={styles.note}>Last successful fetch</span>
                  {source.last_success_at ? (
                    <time dateTime={source.last_success_at}>
                      {date.format(new Date(source.last_success_at))}
                    </time>
                  ) : (
                    <span>Awaiting first fetch</span>
                  )}
                </div>
                <div>
                  <span className={styles.note}>Next scheduled run</span>
                  {source.enabled ? (
                    <time dateTime={source.next_run_at}>
                      {date.format(new Date(source.next_run_at))}
                    </time>
                  ) : (
                    <span>Disabled</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>The scheduler has yet to register any sources.</p>
        )}
      </section>
      <section aria-labelledby="ingestion-runs">
        <h2 id="ingestion-runs">Recent runs</h2>
        {overview.runs.length ? (
          <ul className={styles.rows} role="list">
            {overview.runs.map((run) => (
              <li key={run.id}>
                <div>
                  <strong>
                    Run {run.id} · {publisher.get(run.source_id) ?? run.source_id}
                  </strong>
                  <span className={styles.note}>
                    {run.trigger_kind} ·{" "}
                    <time dateTime={run.queued_at}>{date.format(new Date(run.queued_at))}</time>
                  </span>
                </div>
                <div>
                  <span className={styles.label} data-status={run.status}>
                    {run.status}
                  </span>
                </div>
                <div>
                  <strong>{run.collected} collected</strong>
                  <span className={styles.note}>{run.discovered} discovered</span>
                </div>
                <div>
                  <strong>{run.duplicates} duplicates</strong>
                  <span className={styles.note}>{run.rejected} rejected</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>No runs have been queued yet.</p>
        )}
      </section>
      <section aria-labelledby="ingestion-errors">
        <h2 id="ingestion-errors">Recent processing errors</h2>
        {overview.errors.length ? (
          <ul className={styles.rows} role="list">
            {overview.errors.map((failure) => (
              <li key={String(failure.job_id) + ":" + String(failure.attempt)}>
                <div>
                  <strong>{failure.detail}</strong>
                  <span className={styles.note}>
                    {publisher.get(failure.source_id) ?? failure.source_id} · {failure.kind}
                  </span>
                </div>
                <div>
                  <span className={styles.label} data-status={failure.dead ? "failed" : "degraded"}>
                    {failure.dead ? "Dead letter" : "Retry"}
                  </span>
                </div>
                <div>
                  <strong>Job {failure.job_id}</strong>
                  <span className={styles.note}>
                    Run {failure.run_id} · Attempt {failure.attempt}
                  </span>
                </div>
                <div>
                  <time dateTime={failure.recorded_at}>
                    {date.format(new Date(failure.recorded_at))}
                  </time>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>No processing errors have been recorded.</p>
        )}
      </section>
    </div>
  );
}
