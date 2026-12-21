# NXT. architecture

NXT delivers a finite daily briefing for readers who want to understand AI and technology quickly. Science, sports, business, and entertainment broaden the edition without competing with the primary coverage.

```mermaid
flowchart LR
    Reader --> Web[Next.js reader]
    Web --> Demo[Shared demo catalog]
    Web --> API[FastAPI REST]
    API --> Ask[LangGraph question workflow]
    API --> DB[(Supabase PostgreSQL + pgvector)]
    Feed[Configured publisher feeds] --> Worker[Ingestion worker]
    Worker --> Graph[LangGraph editorial workflow]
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

Set `NXT_WEB_SOURCE=api` to use FastAPI from a standalone web server. `NXT_MODE=live` selects the PostgreSQL repository and requires `NXT_DATABASE_URL`. A live environment starts with an empty feed until an editor publishes a draft. Upstream failures surface as recoverable errors. They do not silently switch the user to a different edition.

## Evidence and state

The worker reads explicitly configured HTTPS feeds, bounds response sizes, validates URLs and dates, and writes a draft keyed by the canonical source URL. Drafts remain private until explicit review and publication. The story contract carries the publication date, a summary, a source list, and five explanation sections at three reading levels. Pictures are illustrations where indicated in the credit.

The question graph retrieves only from the public catalog, selects relevant evidence, composes an answer, and validates evidence references. The keyless provider returns excerpts from editorial copy. An optional OpenAI-compatible provider receives bounded context and must return evidence IDs. An unsupported request produces a clear abstention. Source references constrain attribution, while editorial review and evaluations address factual quality.

Postgres stores published and draft story payloads in the private `nxt` schema. A pgvector cosine index over deterministic lexical vectors supports retrieval, and the application checks vocabulary overlap before answering. A live API can be granted read privileges separately from the ingestion process. Browser clients never connect to PostgreSQL or the provider directly.

Reader state includes saved and followed story slugs, edition-specific progress, and explicit display preferences. It stays in local browser storage and is never required to read an edition or consult its sources.

## Reference documentation

- [Next.js App Router installation](https://nextjs.org/docs/app/getting-started/installation)
- [FastAPI settings and environment variables](https://fastapi.tiangolo.com/advanced/settings/)
- [LangGraph Graph API](https://docs.langchain.com/oss/python/langgraph/graph-api)
- [Supabase pgvector](https://supabase.com/docs/guides/database/extensions/pgvector)
- [Docker Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/)
- [Playwright web server configuration](https://playwright.dev/docs/test-webserver)
