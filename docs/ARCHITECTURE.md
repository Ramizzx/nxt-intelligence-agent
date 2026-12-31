# NXT. architecture

NXT delivers a finite daily briefing for readers who want to understand AI and technology quickly. Science, sports, business, and entertainment broaden the edition without competing with the primary coverage.

```mermaid
flowchart LR
    Reader --> Web[Next.js reader]
    Web --> Demo[Shared demo catalog]
    Web --> API[FastAPI REST]
    API --> Ask[LangGraph question workflow]
    API --> DB[(Supabase PostgreSQL + pgvector)]
    Feed[Approved source connectors] --> Worker[Ingestion scheduler and worker]
    Worker --> Jobs[(Run and job history)]
    Worker --> Cluster[(Articles, citations, pgvector clusters)]
    Admin[Operator dashboard] --> API
    API --> Jobs
    Cluster --> Graph[LangGraph editorial workflow]
    Graph --> Draft[Private draft]
    Draft --> Review[Editorial review]
    Review --> DB
    Graph --> Provider[Configured LLM provider]
    Ask --> Provider
```

## Runtime boundaries

| Component                  | Responsibility                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                 | Server-rendered Next.js routes, validated server-side API adapter, browser interaction, and local reader preferences |
| `packages/schemas`         | Canonical demo data and TypeScript validation at the frontend boundary. FastAPI models validate the same shape.      |
| `packages/ui`              | Shared accessible controls and display primitives                                                                    |
| `apps/api`                 | Versioned public REST API, published-story retrieval, OpenAPI, and provider configuration                            |
| `apps/worker` and `agents` | Feed polling, validation, editorial drafting, visualization cues, ranking, and grounded answering                    |
| `database`                 | Supabase-compatible SQL migrations and a local PostgreSQL/pgvector environment                                       |

## Execution modes

Standalone demo serves a fixed, explicitly labeled historical edition and uses extractive answers. It runs with only Node. Docker Compose connects Next.js to FastAPI in demo mode by default. Both runtimes consume the same sample edition and keep preferences on the current device. The fixture represents a sample edition dated August 8, 2025. Publication dates are sourced individually.

Set `NXT_WEB_SOURCE=api` to use FastAPI from a standalone web server. `NXT_MODE=live` selects the PostgreSQL repository and requires `NXT_DATABASE_URL`. A live environment starts with an empty feed until an editor publishes a draft. An upstream failure shows a retry state for the requested edition.

## Evidence and state

Approved connectors discover source metadata over HTTPS. The worker applies robots rules and request budgets, then normalizes timestamps, canonical URLs, language, topic, and attribution. Job leases, retries, and dead-letter history live alongside the ingestion runs in PostgreSQL. The article catalog combines deterministic matching with configured semantic embeddings. It keeps citations even when matching suppresses a redundant article. [Ingestion operations and source permissions](INGESTION.md)

The intelligence graph builds a source ledger from each event cluster, checks atomic claims, ranks the event, and verifies the resulting three-mode summary before saving a private draft. LangGraph checkpoints preserve progress and human review decisions in PostgreSQL. The shared cache reuses verified copy for the same evidence. An editor publishes eligible drafts explicitly. The story contract includes a takeaway and links from each factual section to its claims and original sources. [Intelligence workflow](INTELLIGENCE.md)

The Ask graph selects a retrieval strategy for each question. It searches published stories with FTS and pgvector, compares verified Radar snapshots, and streams blocks linked to the evidence ledger. An optional model provider can reorder bounded story candidates. Authenticated history and bookmark queries use account-scoped storage. [Ask NXT retrieval and sessions](ASK_NXT.md)

Postgres stores published and draft story payloads in the private database schema. Story retrieval uses a separate pgvector cosine index over deterministic lexical vectors, with vocabulary checks before answering. The ingestion operator uses a bearer-protected API snapshot. The Next.js server mediates browser requests, and service credentials stay on the backend.

Reader state includes optional onboarding preferences, topic and company follows, saved stories, edition progress, and usefulness feedback. It stays in browser storage and drives daily, catch-up, weekly, and learning recommendations. Ask account exports and deletion use the authenticated session, with a database marker that blocks concurrent writes during erasure. [Reader privacy and personalization](PERSONALIZATION.md)

AI Radar uses a separate catalog of reviewed release snapshots. Its versioned API serves per-field sources and verification dates. Candidate discovery reuses permitted primary feeds, and an operator publishes validated snapshots. Pricing and benchmark comparisons require matching units and methodology. Browser-local watchlists surface verified changes. [Model Radar operations](MODEL_RADAR.md)

The production readiness suite runs a versioned set of deterministic evaluation cases. Operator dashboards expose ingestion health, verification traces, model retries, and spend estimates. Request and workflow metadata can be sent to an OpenTelemetry collector. [Production readiness and measurements](PRODUCTION_READINESS.md)

## Reference documentation

- [Next.js App Router installation](https://nextjs.org/docs/app/getting-started/installation)
- [FastAPI settings and environment variables](https://fastapi.tiangolo.com/advanced/settings/)
- [LangGraph Graph API](https://docs.langchain.com/oss/python/langgraph/graph-api)
- [Supabase pgvector](https://supabase.com/docs/guides/database/extensions/pgvector)
- [Docker Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/)
- [Playwright web server configuration](https://playwright.dev/docs/test-webserver)
