"use client";

import Link from "next/link";
import { EmptyState } from "@nxt/ui";
import { Columns2 } from "lucide-react";
import type { RadarEntry } from "@nxt/schemas";
import { formatDate, type Locale } from "@/lib/reading";
import {
  latestSnapshot,
  matchedBenchmarks,
  matchedPrices,
  rateScope,
  rateText,
  scoreText,
} from "@/lib/radar";
import { Evidence, profileSpec, SourcedValue } from "./radar-evidence";

export type Pair = [string, string];

export function RadarCompare({
  entries,
  pair,
  onChange,
  locale,
}: {
  entries: RadarEntry[];
  pair: Pair;
  onChange: (pair: Pair) => void;
  locale: Locale;
}) {
  const models = entries.filter((entry) => entry.kind === "model");
  if (models.length < 2)
    return (
      <EmptyState icon={<Columns2 size={26} />} title="Two verified models are needed">
        <p>Comparisons appear once two model profiles are available.</p>
      </EmptyState>
    );
  const [left, right] = pair.map((id) => models.find((entry) => entry.id === id));
  const a = left && latestSnapshot(left);
  const b = right && latestSnapshot(right);
  const rates = a && b ? matchedPrices(a, b) : [];
  const benchmarks = a && b ? matchedBenchmarks(a, b) : [];
  const names = [a?.identity.value.name, b?.identity.value.name];
  const modelHeads = names.map((name) => (
    <th key={name} scope="col">
      {name}
    </th>
  ));

  return (
    <section className="radar-section" aria-labelledby="compare-models">
      <h2 id="compare-models">Compare models</h2>
      <div className="radar-controls radar-compare-picker">
        {(["First model", "Second model"] as const).map((label, index) => (
          <label className="radar-control" key={label}>
            {label}
            <select
              value={pair[index]}
              onChange={(event) =>
                onChange(
                  index === 0 ? [event.target.value, pair[1]] : [pair[0], event.target.value],
                )
              }
            >
              <option value="">Select a model</option>
              {models.map((model) => {
                const { name, provider } = latestSnapshot(model).identity.value;
                return (
                  <option disabled={pair[1 - index] === model.id} key={model.id} value={model.id}>
                    {name} · {provider}
                  </option>
                );
              })}
            </select>
          </label>
        ))}
      </div>
      {left && right && a && b ? (
        <>
          <table className="radar-table">
            <caption>Model specifications</caption>
            <thead>
              <tr>
                <th scope="col">Specification</th>
                {[left, right].map((entry) => (
                  <th key={entry.id} scope="col">
                    <Link className="text-link" href={`/radar/${entry.id}`}>
                      {latestSnapshot(entry).identity.value.name}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Release date</th>
                {[a, b].map((snapshot, index) => (
                  <td key={pair[index]}>
                    {formatDate(snapshot.release.value, locale)}
                    <Evidence field={snapshot.release} snapshot={snapshot} locale={locale} />
                  </td>
                ))}
              </tr>
              {profileSpec
                .filter(({ field }) => field !== "prices")
                .map(({ field, label }) => (
                  <tr key={field}>
                    <th scope="row">{label}</th>
                    <td>
                      <SourcedValue snapshot={a} field={field} locale={locale} />
                    </td>
                    <td>
                      <SourcedValue snapshot={b} field={field} locale={locale} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <section className="radar-section" aria-labelledby="pricing-comparison">
            <h3 id="pricing-comparison">Pricing comparison</h3>
            <p className="radar-muted">
              Matched by currency, billing unit, direction, billing basis, and token or service
              scope. Rates apply to each dated snapshot.
            </p>
            {rates.length ? (
              <table className="radar-table">
                <caption className="sr-only">Matched pricing rates</caption>
                <thead>
                  <tr>
                    <th scope="col">Billing scope</th>
                    {modelHeads}
                  </tr>
                </thead>
                <tbody>
                  {rates.map(({ price, other }) => (
                    <tr key={rateScope(price)}>
                      <th scope="row">{rateScope(price)}</th>
                      <td>
                        <strong>{rateText(price, locale)}</strong>
                        {a.prices && <Evidence field={a.prices} snapshot={a} locale={locale} />}
                      </td>
                      <td>
                        <strong>{rateText(other, locale)}</strong>
                        {b.prices && <Evidence field={b.prices} snapshot={b} locale={locale} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="radar-empty-note">
                No verified rates with matching billing units and scope.
              </p>
            )}
          </section>
          <section className="radar-section" aria-labelledby="benchmark-comparison">
            <h3 id="benchmark-comparison">Benchmark comparison</h3>
            <p className="radar-muted">
              Scores require the same evaluation report, cohort, methodology, unit, and model
              settings.
            </p>
            {benchmarks.length ? (
              <table className="radar-table">
                <caption className="sr-only">Matched benchmark scores</caption>
                <thead>
                  <tr>
                    <th scope="col">Evaluation</th>
                    {modelHeads}
                  </tr>
                </thead>
                <tbody>
                  {benchmarks.map(({ item, other }) => (
                    <tr key={`${item.value.suite}:${item.value.cohort}`}>
                      <th scope="row">
                        {item.value.name}
                        <small>
                          {item.value.methodology} {item.value.configuration}.
                        </small>
                        <small>
                          {a.sources[item.refs[0]].kind === "official"
                            ? "Company-reported"
                            : "Independent measurement"}
                        </small>
                      </th>
                      <td>
                        <strong>{scoreText(item.value, locale)}</strong>
                        <Evidence field={item} snapshot={a} locale={locale} />
                      </td>
                      <td>
                        <strong>{scoreText(other.value, locale)}</strong>
                        <Evidence field={other} snapshot={b} locale={locale} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="radar-empty-note">
                No compatible benchmark scores. Each profile links to its own evaluations.
              </p>
            )}
          </section>
        </>
      ) : (
        <p className="radar-empty-note">Choose two models to compare their verified profiles.</p>
      )}
    </section>
  );
}
