# NXT.

**Know what's next.**

NXT is a personal intelligence briefing that helps people understand AI and technology in five minutes a day. It brings source-linked summaries, step-by-step explainers, and follow-up questions into a finite reading experience.

## Try the demo

With Node.js 24 and pnpm 11.25.0 installed, run the following from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [Today](http://localhost:3000). The demo includes 11 real, dated sample stories from the August 8, 2025 edition. It runs without accounts, paid API keys, or a database. Save a story, pick a reading level, or ask “Can gpt-oss run on a laptop?” from Ask NXT. Reading progress, bookmarks, followed stories, and preferences stay on the device. Audio uses a voice provided by the browser or operating system.

| Page                 | Reader experience                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| Today                | One-, five-, or ten-minute briefing, audio, topic filters, and a completion state                         |
| Explore and AI Radar | Finite search results, categories, dated releases, and a toggleable benchmark comparison                  |
| Story                | Five explanation sections in Simple, Professional, and Technical modes, source links, and related stories |
| Ask NXT              | Questions and follow-ups grounded in edition evidence, with citations or an abstention                    |
| Catch Me Up          | Interest-ranked archive for the selected time window, with an unread option                               |
| Library and Settings | Local bookmarks, follows, default complexity, duration, interests, language and voice, and color theme    |

AI Radar compares five models on GPQA Diamond and SWE-bench Verified using the August 7, 2025 GPT-5 launch report. The chart includes a score table and the reported test conditions. [OpenAI’s benchmark report](https://openai.com/index/introducing-gpt-5-for-developers/)

## Run the full local stack

```sh
docker compose up --build
```

This runs Next.js and FastAPI in demo mode, validates the sample edition in the worker, and starts a PostgreSQL 17 database with pgvector for local ingestion development. The reader is at [localhost:3000](http://localhost:3000), with [interactive API docs](http://localhost:8000/docs) and an [OpenAPI document](http://localhost:8000/openapi.json).

To run the API outside Docker with Python 3.12 and uv installed, use `uv sync --locked` and `uv run --locked python -m apps.api.nxt_api`. Copy [.env.example](.env.example) to `.env` and set `NXT_WEB_SOURCE=api` to make Next.js use the local API. Restart the web server after changing the environment.

## Reviewed feeds

1. Apply the [story catalog migration](database/migrations/20261221071833_story_catalog.sql) to a Supabase database or a compatible PostgreSQL instance. The `vector` extension must be in the `extensions` schema. The Compose database applies the migration on first initialization.
2. Set `NXT_MODE=live`, `NXT_DATABASE_URL`, and `NXT_WEB_SOURCE=api`. The API uses its database connection to retrieve published stories. For a hosted setup, use a server-side connection with verified TLS. Give the API role `USAGE` on the `nxt` and `extensions` schemas and `SELECT` on `nxt.stories`. RLS limits reads to published rows. Run the worker with a separate editorial connection authorized to create and publish drafts.
3. Configure `NXT_FEEDS` as a JSON array of publisher feeds. Each entry takes `url`, `publisher`, `category`, and optionally `kind` (`Model`, `Tool`, `Research`, or `Story`) and `source_hosts` for alternate article hosts. Configure `NXT_LLM_PROVIDER=openai-compatible` with `NXT_LLM_BASE_URL`, `NXT_LLM_MODEL`, and `NXT_LLM_API_KEY` for a provider that supports JSON-object responses. Keep credentials in the local environment or your deployment’s secret store.
4. Start the worker, inspect the stored source excerpt and original link, and publish a draft after checking its claims. An extractive API can serve reviewed stories independently of the worker’s provider configuration.

```sh
uv run --locked python -m apps.worker.nxt_worker ingest --once
uv run --locked python -m apps.worker.nxt_worker review
uv run --locked python -m apps.worker.nxt_worker review <slug>
uv run --locked python -m apps.worker.nxt_worker publish <slug>
```

Omit `--once` to poll at `NXT_INGEST_INTERVAL_SECONDS`. The database enforces source URL uniqueness, so a repeat poll preserves the first draft and any approved version. An approved provider connection can process questions and feed excerpts. [Architecture notes](docs/ARCHITECTURE.md) describe the evidence boundary and retrieval choices.

## Verify changes

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
uv sync --locked
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked pytest
```

Set `NXT_TEST_DATABASE_URL` to a disposable PostgreSQL database with the pgvector extension available to enable the migration and publication integration test. Set `NXT_PLAYWRIGHT_API_URL` to a running demo API to exercise the same browser flows through FastAPI. GitHub Actions runs both browser configurations and the database integration test.

See the [implementation roadmap](docs/ROADMAP.md), [architecture](docs/ARCHITECTURE.md), and [editorial artwork credits and prompts](docs/ARTWORK.md). Source links and uncertainty notes appear inside every article. Contributions are welcome under the [MIT license](LICENSE).
