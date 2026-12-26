"use client";

import { useId, useState } from "react";
import dynamic from "next/dynamic";
import { Segments } from "@nxt/ui";
import type { Story, VisualSpec } from "@nxt/schemas";
import { useReader } from "@/lib/reader";
import { formatDate } from "@/lib/reading";
import { linkedSources, VisualEvidence } from "./evidence";
import styles from "./story-visual.module.css";

const BenchmarkPlot = dynamic(() => import("./benchmark-plot"), {
  ssr: false,
  loading: () => <div className={styles.chartPlaceholder} aria-hidden="true" />,
});

type Benchmark = Extract<VisualSpec, { type: "benchmark" }>;

export function BenchmarkChart({ story, visual }: { story: Story; visual: Benchmark }) {
  const [metric, setMetric] = useState(visual.series[0].id);
  const [model, setModel] = useState("");
  const { locale } = useReader();
  const metricId = useId();
  const heading = useId();
  const series = visual.series.find((item) => item.id === metric) ?? visual.series[0];
  const scores = [...series.points].sort((left, right) => right.value - left.value);
  const selected = scores.find((point) => point.label === model) ?? scores[0];
  const sourcesByPoint = scores.map((point) => linkedSources(story, point.evidence));
  const report = story.sources.find((source) =>
    sourcesByPoint.every((sources) => sources.some((item) => item.url === source.url)),
  );
  const format = (value: number) =>
    series.unit === "%"
      ? `${value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 6 })}%`
      : `${value.toLocaleString(locale, { maximumFractionDigits: 6 })} ${series.unit}`;
  return (
    <section
      className={`model-comparison ${styles.visual}`}
      aria-labelledby={heading}
      id="story-visual"
    >
      <header className={styles.heading}>
        <div>
          <p className={styles.kicker}>Benchmark comparison</p>
          <h2 id={heading}>{visual.title}</h2>
          <p>
            <time dateTime={story.published_at}>{formatDate(story.published_at, locale)}</time> ·{" "}
            {series.origin === "vendor_reported"
              ? "Vendor-reported results"
              : "Independently measured results"}
          </p>
        </div>
        {visual.series.length > 1 && (
          <Segments
            items={visual.series.map(({ id, label }) => ({ value: id, label }))}
            label="Benchmark"
            value={metric}
            onChange={setMetric}
            className="topic-filters"
          />
        )}
      </header>
      <figure aria-labelledby={metricId} className={styles.fig}>
        <figcaption aria-live="polite" className={styles.figcaption}>
          <h3 id={metricId}>{series.metric}</h3>
          <p>{series.caption}</p>
          {series.conditions !== series.caption && (
            <p className={styles.muted}>{series.conditions}</p>
          )}
        </figcaption>
        <div className={styles.chart}>
          <BenchmarkPlot
            rows={scores.map((point) => ({
              ...point,
              display: format(point.value),
              active: point.label === selected.label,
            }))}
            unit={series.unit}
          />
        </div>
        <ol className="sr-only" role="list" aria-label={`${series.metric} scores`}>
          {scores.map((point) => (
            <li key={point.label}>
              {point.label} scored {format(point.value)}
            </li>
          ))}
        </ol>
        <div className={styles.chartControls}>
          <label>
            Inspect model
            <select value={selected.label} onChange={(event) => setModel(event.target.value)}>
              {scores.map((point) => (
                <option key={point.label}>{point.label}</option>
              ))}
            </select>
          </label>
          <p aria-live="polite">
            <strong>{selected.label}</strong> · {format(selected.value)}
          </p>
        </div>
        <p className={styles.captionNote}>{visual.caption}</p>
      </figure>
      <div className={styles.chartSource}>
        {report && (
          <a className="text-link" href={report.url} target="_blank" rel="noreferrer">
            {report.title}
          </a>
        )}
        <VisualEvidence story={story} refs={selected.evidence} exclude={report?.url} />
      </div>
      <details className={styles.values}>
        <summary>View scores as a table</summary>
        <table>
          <caption className="sr-only">{series.metric} scores</caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">Score</th>
            </tr>
          </thead>
          <tbody>
            {scores.map((point) => (
              <tr key={point.label}>
                <th scope="row">{point.label}</th>
                <td>{format(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="sr-only">{visual.accessibility_description}</p>
    </section>
  );
}
