# Production readiness and operations

## Evaluation

The versioned [intelligence v1 dataset](../evals/datasets/intelligence-v1.json) combines synthetic article and claim cases with NXT’s permitted, dated demo stories. It evaluates canonical and semantic duplicate decisions, source and claim consistency, contradiction handling, missing facts, grounded summaries, sentence length, ranking, retrieval, metadata schema errors, and an article containing an instruction.

```sh
uv run python -m evals.readiness --baseline evals/baselines/intelligence-v1.json --out readiness-results.json
uv run pytest
pnpm test:e2e
```

Grounded claim rate uses accepted claims as its denominator. Citation precision checks returned sources against the labeled story and date. Coverage checks references on factual blocks, and Recall@3 uses queries with a labeled relevant story. Duplicate decisions report precision and recall. Summary compliance validates published fixture payloads and checks that the simple explanation repeats the supported fact. The readability proxy checks statement length, which is only one aspect of reading difficulty. Latency covers individual fixture cases, with p95 calculated by nearest rank. Processing failures are unexpected workflow outcomes on the fixture. A safe move to review is an expected outcome for the quarantined source.

The runner uses deterministic checks and a scripted provider returning known token counts. Fixture charges use the configured synthetic rates, and unknown costs stay unknown. The results characterize the test dataset and local runtime. Real customer queries, production model quality, provider billing, and concurrent throughput require a separate deployment evaluation. The optional semantic summary audit in the editorial workflow can supplement source checks. It can miss errors and varies with the model and its instructions.

## Measured benchmark

Both runs used the same 24 cases on Windows with Python 3.12.16. The baseline identified an incorrect duplicate for two versions of a fictional model. The subsequent run recognized decimal versions announced with a model name and evaluated all six labeled pairs correctly.

| Metric                        |  Baseline |     Rerun |
| ----------------------------- | --------: | --------: |
| Cases passed                  |   23 / 24 |   24 / 24 |
| Grounded claim rate           |     1 / 1 |     1 / 1 |
| Citation precision            |   10 / 10 |   10 / 10 |
| Citation coverage             |     3 / 3 |     3 / 3 |
| Retrieval Recall@3            |     4 / 4 |     4 / 4 |
| Duplicate precision           |     3 / 4 |     3 / 3 |
| Duplicate recall              |     3 / 3 |     3 / 3 |
| Summary format compliance     |     2 / 2 |     2 / 2 |
| Mean fixture-case latency     |  2.948 ms |  3.664 ms |
| p95 fixture-case latency      | 14.508 ms | 17.014 ms |
| Fixture cost per priced story |  $0.00105 |  $0.00105 |
| Processing failures           |     0 / 3 |     0 / 3 |

The latency measurements are single-run observations. The dataset includes an evidence review outcome that kept the quarantined page out of model inputs. [Baseline JSON](../evals/baselines/intelligence-v1.json), [Rerun JSON and deltas](readiness-v1-results.json)

## Executed checks

| Check                           | Observed result                                                                              |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| Python unit and integration     | 67 passed with all migrations applied to a disposable PGlite database with pgvector.         |
| Playwright, standalone demo     | 87 passed across desktop, tablet, and mobile Chromium profiles.                              |
| Playwright, FastAPI-backed demo | 87 passed across the same browser profiles against the local API.                            |
| Account privacy browser smoke   | Passed export, reauthentication, isolated deletion, cookie removal, and guest reading.       |
| Build and static checks         | Next.js production build, TypeScript, ESLint, Prettier, Ruff, and Compose validation passed. |
| Python dependency audit         | No known vulnerabilities or adverse project statuses reported across 63 locked packages.     |
| JavaScript dependency audit     | No known vulnerabilities reported at the configured high-severity threshold.                 |
| Gitleaks                        | No leaks reported in the existing 11 commits or in the staged change set.                    |

The account privacy smoke check exercised the real application routes with synthetic user records, a local database, and a stubbed Supabase Auth service. Browser runs used local services and the bundled editorial fixtures.

## Observability and spend

- API requests emit a structured event with a request ID, normalized route, status, and duration. The ID is returned in `X-Request-ID`. Request bodies and query strings are excluded.
- The operator-only [intelligence dashboard](/admin/intelligence) shows workflow stages, evidence, recent runs, cache hits, token counts, model failures, fallbacks, retry counts, and spend estimates. The ready-story average includes runs with complete pricing. Attempts with missing usage or price remain visible.
- The operator-only [ingestion dashboard](/admin/ingestion) shows source health, run histories, duplicates, failure codes, and dead-letter jobs. Existing replay and review tools are documented in [Ingestion operations](INGESTION.md).
- Set `NXT_OTLP_TRACES_URL` to your collector’s `/v1/traces` endpoint and optionally supply `NXT_OTLP_BEARER_TOKEN`. API and worker traces export through a bounded queue. The exporter sends request and workflow metadata, excludes prompts and evidence bodies, and records delivery failures and dropped spans. Keep the collector private to your deployment. [OpenTelemetry transport specification](https://opentelemetry.io/docs/specs/otlp/)
- Verified-summary cache hits avoid repeating the editorial run. Reader briefings reuse published copy, and Ask reranking is optional with a short timeout and a small response budget. Preserve raw usage and configured price coverage when comparing spend across runs.

## Security and remaining risks

Keep model, operator, and Supabase administrative secrets in backend environment configuration. Hosted Ask should use HTTPS and an explicit `NXT_ASK_ORIGIN` when deployed behind a reverse proxy. Account access uses Supabase Auth, scoped cookies, same-origin mutation checks, account ownership, and PostgreSQL row-level policies. Ask applies per-account request budgets, tool limits, and timeouts. Publisher ingest pins the address returned by public DNS validation and preserves the original hostname for HTTPS verification. It applies publisher host restrictions, robots rules, byte limits, and source-specific request budgets.

Treat upstream text and model outputs as untrusted. The pipeline quarantines recognizable instructions, checks evidence and output structure, and sends ambiguous claims to review. Renderers present source text through React and approved visual specifications. Editorial review remains necessary for subtle unsupported claims, ambiguous deduplication, and publisher permission changes.

Use deployment egress policy for additional protection, especially on cloud networks. Apply migrations to existing databases before serving the new endpoints. Validate Auth and OTLP against the production services, set backup retention to match account-deletion commitments, and review metrics for concurrent traffic. The current smoke checks use local PostgreSQL-compatible services and synthetic Auth endpoints.

CI runs Gitleaks, a Python dependency audit, and a JavaScript dependency audit at the high-severity threshold. Audits cover known advisories at scan time. Container images, deployment configuration outside the repository, and novel vulnerabilities require their own review.
