"use client";

import { useState, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { Segments } from "@nxt/ui";
import { useReader } from "@/lib/reader";
import { formatDate } from "@/lib/reading";

const publishedDate = "2025-08-07";
const source = "https://openai.com/index/introducing-gpt-5-for-developers/";

const benchmarks = {
  science: {
    label: "Science reasoning",
    name: "GPQA Diamond",
    description: "Graduate-level science questions answered without tools.",
  },
  coding: {
    label: "Coding",
    name: "SWE-bench Verified",
    description:
      "Software issues resolved in existing repositories. OpenAI evaluated 477 of the 500 tasks.",
  },
} as const;

type Benchmark = keyof typeof benchmarks;

const scores = [
  { model: "GPT-5", science: 85.7, coding: 74.9 },
  { model: "GPT-5 mini", science: 82.3, coding: 71.0 },
  { model: "GPT-5 nano", science: 71.2, coding: 54.7 },
  { model: "o3", science: 83.3, coding: 69.1 },
  { model: "o4-mini", science: 81.4, coding: 68.1 },
];

const choices = (Object.keys(benchmarks) as Benchmark[]).map((value) => ({
  value,
  label: benchmarks[value].label,
}));

export function ModelComparison() {
  const [metric, setMetric] = useState<Benchmark>("science");
  const { locale } = useReader();
  const benchmark = benchmarks[metric];
  const ranked = [...scores].sort((left, right) => right[metric] - left[metric]);

  return (
    <section className="model-comparison" aria-labelledby="benchmark-heading">
      <div className="benchmark-heading">
        <div>
          <h2 id="benchmark-heading">GPT-5 launch benchmarks</h2>
          <p>
            <time dateTime={publishedDate}>{formatDate(publishedDate, locale)}</time> · OpenAI
            evaluation
          </p>
        </div>
        <Segments
          items={choices}
          label="Benchmark"
          value={metric}
          onChange={setMetric}
          className="topic-filters"
        />
      </div>
      <figure className="benchmark-figure" aria-labelledby="benchmark-metric">
        <figcaption className="benchmark-caption" aria-live="polite">
          <h3 id="benchmark-metric">{benchmark.name}</h3>
          <p>{benchmark.description}</p>
        </figcaption>
        <div className="benchmark-chart">
          <div className="benchmark-scale" aria-hidden="true">
            {[100, 75, 50, 25, 0].map((value) => (
              <span key={value}>{value}%</span>
            ))}
          </div>
          <ol className="benchmark-bars" role="list" aria-label={`${benchmark.name} scores`}>
            {ranked.map((row) => {
              const score = `${row[metric].toFixed(1)}%`;
              return (
                <li className="benchmark-column" key={row.model}>
                  <div className="benchmark-track" aria-hidden="true">
                    <div
                      className="benchmark-bar"
                      data-featured={row.model === "GPT-5"}
                      style={{ "--benchmark-score": score } as CSSProperties}
                    >
                      <span>{score}</span>
                    </div>
                  </div>
                  <span className="benchmark-model" aria-hidden="true">
                    {row.model}
                  </span>
                  <span className="sr-only">
                    {row.model} scored {score}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </figure>
      <div className="benchmark-notes">
        <p>Vendor-reported scores at high reasoning effort.</p>
        <a href={source} target="_blank" rel="noreferrer" className="text-link">
          OpenAI’s benchmark report <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </div>
      <details className="benchmark-details">
        <summary>View scores as a table</summary>
        <table>
          <caption className="sr-only">{benchmark.name} scores</caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">Score</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((row) => (
              <tr key={row.model}>
                <th scope="row">{row.model}</th>
                <td>{row[metric].toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
