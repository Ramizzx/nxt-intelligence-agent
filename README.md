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
| Explore and AI Radar | Search stories, track sourced releases, compare models, and follow verified updates                       |
| Story                | Five explanation sections in Simple, Professional, and Technical modes, source links, and related stories |
| Ask NXT              | Streamed answers over stories and AI Radar, with citations, follow-ups, and private conversation history  |
| Catch Me Up          | Personalized archive for the selected time window, with recommendation reasons and an unread option       |
| Library and Settings | Local bookmarks, follows, default complexity, duration, interests, language and voice, and color theme    |

AI Radar compares five models on GPQA Diamond and SWE-bench Verified using the August 7, 2025 GPT-5 launch report. The chart includes a score table and the reported test conditions. [OpenAI’s benchmark report](https://openai.com/index/introducing-gpt-5-for-developers/)

The dedicated [Model Radar](http://localhost:3000/radar) also includes independently sourced evaluations, change history, and a watchlist. The demo contains dated profiles from OpenAI, Anthropic, Google, and Qwen. See the [Radar publishing guide](docs/MODEL_RADAR.md) to review and import live snapshots.

Ask NXT runs in the keyless demo. Live Ask uses Supabase Auth for private conversations and can add semantic search and reranking through configured providers. See [Ask NXT setup and evaluations](docs/ASK_NXT.md).

Today and Catch Me Up personalize on-device. **Set up your briefing** is optional, and **Why this story?** explains the signals behind each recommendation. Settings includes export, reset, and privacy controls. The weekly report reuses published stories and includes a tailored learning list. [Reader privacy and personalization](docs/PERSONALIZATION.md)

See [Production readiness and operations](docs/PRODUCTION_READINESS.md) for the evaluation suite, observability, and deployment risks.

## Run the full local stack

```sh
docker compose up --build
```

This runs Next.js and FastAPI in demo mode, validates the sample edition in the worker, and starts a PostgreSQL 17 database with pgvector for local ingestion development. The reader is at [localhost:3000](http://localhost:3000), with [interactive API docs](http://localhost:8000/docs) and an [OpenAPI document](http://localhost:8000/openapi.json).

To run the API outside Docker with Python 3.12 and uv installed, use `uv sync --locked` and `uv run --locked python -m apps.api.nxt_api`. Copy [.env.example](.env.example) to `.env` and set `NXT_WEB_SOURCE=api` to make Next.js use the local API. Restart the web server after changing the environment.

## Reviewed feeds

Apply the [database migrations](database/migrations) and set `NXT_MODE=live`, `NXT_DATABASE_URL`, and `NXT_WEB_SOURCE=api`. Register permitted inputs through `NXT_SOURCES`. The worker supports RSS and Atom, a licensed news API, arXiv metadata, Hugging Face, GitHub releases, and Hacker News. It records provenance and groups reports by event before preparing private, source-linked drafts. [Ingestion setup and publisher policy notes](docs/INGESTION.md)

```sh
uv run --locked python -m apps.worker.nxt_worker ingest --once
uv run --locked python -m apps.worker.nxt_worker schedule
uv run --locked python -m apps.worker.nxt_worker replay JOB_ID
uv run --locked python -m apps.worker.nxt_worker review
uv run --locked python -m apps.worker.nxt_worker review <slug>
uv run --locked python -m apps.worker.nxt_worker publish <slug>
```

Open **Settings → Ingestion dashboard** with an operator token to check source health, collected articles, duplicates, recent runs, and dead-letter jobs. A configured embeddings provider enables semantic matching on authorized evidence. The reader serves the reviewed catalog independently of the ingestion worker.

Open **Settings → Intelligence workflow** with the same token to inspect graph stages, evidence, claim verification, ranking, and model usage. Use the local workflow commands to resume a review or withhold a story. Verified drafts still require editorial publication. [Intelligence workflow and configuration](docs/INTELLIGENCE.md)

Open a story to explore its evidence-linked visual. **Social card** exports a monochrome PNG for LinkedIn or X with three insights and source attribution. [Visual Intelligence Engine](docs/VISUALS.md)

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

Set `NXT_TEST_DATABASE_URL` to a disposable PostgreSQL database with pgvector to enable the migration, ingestion, and publication integration tests. Set `NXT_PLAYWRIGHT_API_URL` to a running demo API to exercise the same browser flows through FastAPI. GitHub Actions runs both browser configurations and the database integration tests.

See the [implementation roadmap](docs/ROADMAP.md), [architecture](docs/ARCHITECTURE.md), and [editorial artwork credits and prompts](docs/ARTWORK.md). Source links and uncertainty notes appear inside every article. Contributions are welcome under the [MIT license](LICENSE).
