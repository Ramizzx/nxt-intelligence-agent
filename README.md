# NXT.

**Know what's next.**

NXT is an AI-powered personal intelligence agent that discovers, verifies, summarizes, and visually explains technology developments. It helps readers understand AI and technology in five minutes a day.

Technology news moves faster than most people can follow. The same announcement appears in multiple feeds, product claims can blend into independent reporting, and model comparisons often mix incompatible measurements. NXT groups related coverage, ties factual claims to evidence, and delivers a finite briefing that adapts to the reader.

## The product

| Today                                                                                                                   | AI Radar                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Today shows a five-minute demo briefing, featured technology story, and reading progress](docs/screenshots/today.jpg) | ![AI Radar shows a benchmark comparison and links the reported test conditions](docs/screenshots/radar.jpg)                                         |
| **Ask NXT**                                                                                                             | **Story on mobile**                                                                                                                                 |
| ![Ask NXT answers a question about gpt-oss and displays its original sources](docs/screenshots/ask.jpg)                 | <img src="docs/screenshots/story-mobile.jpg" width="300" alt="Mobile story with a sourced headline, reading level controls, and bottom navigation"> |

Screenshots are from the running application using its dated demo edition. [Try the credential-free demo](https://nxt-intelligence-agent.vercel.app/), [open the live-data reader](https://nxt-intelligence-live.vercel.app/), or read the [release report](docs/RELEASE.md).

- **Today** offers one-, five-, and ten-minute briefings, recommendation reasons, local reading progress, and optional on-device audio. **Catch Me Up** shows a deduplicated, chronological archive filtered by time, company, or technology.
- **Explore and AI Radar** index verified stories and model releases. Radar compares like-for-like metrics and tracks specs, source dates, pricing, and historical changes.
- **Story explainers** include Simple, Professional, and Technical modes, evidence-linked diagrams, original sources, and downloadable intelligence cards.
- **Ask NXT** retrieves verified stories and model evidence, streams cited answers, and keeps authenticated conversations private in live mode.
- **Weekly and Library** bring together followed stories, bookmarks, and interest-based learning resources. Reader preferences can be exported or cleared.
- **Operator dashboards** show feed health, dead-letter jobs, editorial review status, token use, estimated spend, and workflow traces.

## Run the demo

Install Node.js 24 and pnpm 11.25.0, then run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [Today](http://localhost:3000). The August 8, 2025 sample edition needs no accounts, paid API keys, or database. Open Ask NXT and try **Can gpt-oss run on a laptop?**. The standalone web app reads the bundled edition and uses deterministic answers. Open a story for its original sources, or visit AI Radar to compare models.

### Full local stack

```sh
docker compose up --build
```

Compose runs Next.js, FastAPI, the worker, and PostgreSQL 17 with pgvector. It loads the SQL migrations on first database initialization. The web app is at [localhost:3000](http://localhost:3000), with [API docs](http://localhost:8000/docs) and an [OpenAPI document](http://localhost:8000/openapi.json).

To run FastAPI directly, install Python 3.12 and uv, then use these commands.

```sh
uv sync --locked
uv run --locked python -m apps.api.nxt_api
```

Copy [.env.example](.env.example) to `.env` at the repository root to override defaults. Set `NXT_WEB_SOURCE=api` to use FastAPI instead of the bundled catalog and restart Next.js.

| Configuration                                                                | Where it runs                | Purpose                                                                                      |
| ---------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------- |
| `NXT_WEB_SOURCE`, `NXT_API_URL`, `NXT_ASK_ORIGIN`                            | Web server                   | Choose the catalog and set the trusted frontend origin.                                      |
| `NXT_MODE`, `NXT_DATABASE_URL`                                               | API and worker               | Select demo or live mode and connect to PostgreSQL.                                          |
| `NXT_SUPABASE_URL`, `NXT_SUPABASE_PUBLISHABLE_KEY`, `NXT_SUPABASE_ADMIN_KEY` | API                          | Configure live Ask authentication and optional account deletion.                             |
| `NXT_LLM_*`, `NXT_EMBEDDING_*`, `NXT_INTELLIGENCE_*`                         | API and worker as applicable | Choose provider, embeddings, verified research targets, and optional cost rates or fallback. |
| `NXT_SOURCES`, `NXT_INGEST_*`, `NXT_OTLP_*`                                  | API and worker as applicable | Manage reviewed source schedules, operator access, and trace export.                         |

See [Deployment](docs/DEPLOYMENT.md) for Vercel, the backend host, Supabase migrations, secret handling, and production checks. Live feeds require an explicit publisher review and configuration. [Ingestion](docs/INGESTION.md)

## Architecture

```mermaid
flowchart LR
  Feeds[Reviewed feeds and APIs] --> Worker[Scheduler and ingestion worker]
  Worker --> Store[(Supabase PostgreSQL + pgvector)]
  Worker --> Graph[LangGraph editorial workflow]
  Graph --> Review[Evidence and editorial review]
  Review --> Store
  Reader --> Web[Next.js reader]
  Web --> Demo[Bundled demo and deterministic Ask]
  Web --> API[FastAPI]
  API --> Store
  API --> Ask[LangGraph Ask workflow]
  Ask --> Store
  Ask --> Auth[Supabase Auth]
  Graph --> LLM[Configurable LLM provider]
  Ask -. Optional reranking .-> LLM
```

**Stack** · Next.js App Router, TypeScript, React, Geist, Recharts, Motion, FastAPI, Pydantic, LangGraph, Supabase PostgreSQL and pgvector, Docker Compose, Playwright, pytest, and GitHub Actions.

**Editorial workflow** · Discovery → Research → Claim verification → Ranking → Structured summary → Quality control → Editorial publication. The graph checkpoints state, reuses verified output keyed to evidence, and routes uncertainty or contradictory claims to review. Ask uses a separate graph for intent-specific retrieval, evidence selection, and cited responses. [Architecture](docs/ARCHITECTURE.md), [Editorial workflow](docs/INTELLIGENCE.md), [Ask NXT](docs/ASK_NXT.md)

| PostgreSQL data                                                                   | Role in the pipeline                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `ingestion_sources`, `ingestion_runs`, `processing_jobs`, `ingestion_errors`      | Approved source schedules, attempts, retries, and failed-job inspection. |
| `articles`, `story_clusters`, `ingestion_citations`                               | Canonical metadata, event-level deduplication, vectors, and provenance.  |
| `intelligence_runs`, `nxt_checkpoints.*`, `stories`                               | Editorial state and traces, graph checkpoints, and published content.    |
| `radar_entries`, `radar_snapshots`                                                | Source-attributed model metadata and versioned histories.                |
| `ask_conversations`, `ask_bookmarks`, `ask_request_budget`, `ask_account_erasure` | Account-scoped Ask data, rate state, and deletion coordination.          |

The [API guide](docs/API.md) describes authentication, streaming, and common requests. See [database migrations](database/migrations) for columns, indexes, and row-level policies.

## Engineering decisions

- **Deterministic code handles decisions it can verify.** Canonical URLs and normalized titles are the first deduplication pass. Vectors rank eligible candidates, while classification and generation use typed contracts with bounded retries.
- **Evidence and publication are separate.** Claim-level references survive clustering. An operator can hold an uncertain draft. Radar comparisons require compatible methodologies and pricing units.
- **Visual specifications are data.** Validated JSON selects trusted renderers. Quantitative charts require sourced values, and illustrative cover art is credited.
- **Personalization is local by default.** The reader uses preferences and history in the browser and reserves a place for important developments outside usual interests when the edition allows it. Live Ask stores only account-scoped conversations and synced bookmark IDs. [Reader data and privacy](docs/PERSONALIZATION.md)
- **Verified copy is reusable.** Briefings reuse story text to constrain cost and preserve provenance. Token and retry counts remain visible to operators.

## Evaluation

The versioned suite uses 24 cases with synthetic and permitted examples from the demo. It exercises deduplication, claim verification, citations, summary format, readability, ranking, retrieval, model metadata, injected article instructions, contradictory sources, and missing evidence.

| Measured on the local fixture      |          Baseline |             Rerun |
| ---------------------------------- | ----------------: | ----------------: |
| Cases passed                       |           23 / 24 |           24 / 24 |
| Grounded claims                    |             1 / 1 |             1 / 1 |
| Citation precision / coverage      |   10 / 10 · 3 / 3 |   10 / 10 · 3 / 3 |
| Retrieval Recall@3                 |             4 / 4 |             4 / 4 |
| Duplicate precision / recall       |     3 / 4 · 3 / 3 |     3 / 3 · 3 / 3 |
| Summary format compliance          |             2 / 2 |             2 / 2 |
| Mean / p95 case latency            | 2.948 / 14.508 ms | 3.664 / 17.014 ms |
| Mean cost per priced fixture story |        US$0.00105 |        US$0.00105 |
| Unexpected processing failures     |             0 / 3 |             0 / 3 |

The rerun corrected a false merge of different releases in the same model family. Latency and cost use a scripted provider with synthetic token rates. Counts come from a small, fixed fixture. See the [readiness methodology and executed checks](docs/PRODUCTION_READINESS.md), [baseline JSON](evals/baselines/intelligence-v1.json), and [rerun JSON](docs/readiness-v1-results.json).

```sh
uv run --locked python -m evals.readiness --baseline evals/baselines/intelligence-v1.json --out readiness-results.json
uv run --locked pytest
pnpm exec playwright install chromium
pnpm build
pnpm test:e2e
```

For integration tests, set `NXT_TEST_DATABASE_URL` to a disposable pgvector database. Set `NXT_PLAYWRIGHT_API_URL` to a running demo API to run the same browser suite through FastAPI. [Contributing](CONTRIBUTING.md)

## Limitations and roadmap

The bundled catalog is a dated English-language edition. Limited evidence can lead to an Ask refusal or an editorial review. Live coverage depends on authorized feeds, model providers, and an editorial operator. Browser voices and local preferences are device-specific. The local benchmark leaves production concurrency, latency, and real provider cost unmeasured.

See the [roadmap](docs/ROADMAP.md) for planned ingestion coverage, editorial evaluation, and reader improvements. File public bugs through GitHub Issues and use the private process for security reports. [Contributing](CONTRIBUTING.md), [Security](SECURITY.md), [Changelog](CHANGELOG.md)

NXT’s original code is MIT-licensed. Dependencies and media carry their own terms. [MIT license](LICENSE), [Licenses and provenance](docs/LICENSING.md)
