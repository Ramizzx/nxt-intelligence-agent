# Ask NXT

Ask NXT answers questions about the published story archive and AI Radar. Each factual or analytical block references its supporting sources. Source panels display the original publication date when known and the NXT story date when that is all the catalog records. Recommendations are labeled as analysis. Exact date ranges without evidence produce an abstention.

## Run locally

Standalone demo works with `pnpm dev`. FastAPI demo works through Docker Compose or the existing API startup command. Both demo paths use the shared historical catalog. The demo reader stores conversations in the current browser tab.

For a live setup, apply the repository migrations and set the following variables in the API environment. Use an existing confirmed Supabase account with email and password sign-in enabled. Ask NXT’s form signs into provisioned accounts. Manage invitations and account recovery through your Supabase Auth workflow.

```dotenv
NXT_MODE=live
NXT_DATABASE_URL=<postgres connection URL>
NXT_SUPABASE_URL=https://<project-ref>.supabase.co
NXT_SUPABASE_PUBLISHABLE_KEY=<publishable key>
NXT_WEB_SOURCE=api
NXT_API_URL=http://127.0.0.1:8000
NXT_ASK_ORIGIN=<public HTTPS origin for deployed web>
```

The Next.js server exchanges credentials for a session and sets scoped, HttpOnly, SameSite cookies. Use HTTPS for deployed sign-in. FastAPI validates each bearer token against the configured Supabase Auth service and uses the returned account ID for storage. Live history uses owner-scoped statements and row-level policies in the private `nxt` schema. The user can copy device bookmarks into their Ask account with **Sync device bookmarks**. Only published slugs are indexed for that account. [Supabase user verification](https://supabase.com/docs/reference/javascript/auth-getuser), [Next.js cookie handling](https://nextjs.org/docs/app/api-reference/functions/cookies)

## Retrieval and answering

The typed LangGraph workflow follows three steps. It resolves the request into a bounded strategy, uses the tools associated with that strategy, and assembles cited answer blocks. No branch loops or takes tool instructions from a publisher or a model.

| Strategy                            | Tools and evidence                                                                                                                                                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recent news and historical briefing | `generate_catch_up` uses metadata filters and ranks by editorial score, recency, and source credibility. Relative dates use UTC in live mode and the edition date in demo mode.                                                                                     |
| Concept and research questions      | `search_stories` uses FTS and pgvector, with a research-kind filter when appropriate. `retrieve_source_evidence` resolves the selected section to verified claims, source URLs, and the source ledger. A supplied paper URL must match existing published evidence. |
| Timeline                            | `get_story_timeline` reads verified milestones and uses the story publication date as a fallback.                                                                                                                                                                   |
| Models and products                 | `get_model_profile` reads reviewed Radar snapshots. `compare_models` joins only matching pricing scopes and benchmarks from the same evaluation setup. Release questions filter documented release dates.                                                           |
| Reader bookmarks                    | `search_user_bookmarks` retrieves published entries belonging to the authenticated account.                                                                                                                                                                         |
| Learning and startup advice         | `recommend_learning_resources` links official documentation. Startup recommendations use Radar’s cited use cases.                                                                                                                                                   |

PostgreSQL uses a weighted `tsvector` and bounded FTS and vector candidate sets. Reciprocal rank fusion combines their order with topical overlap, publication recency, and provenance metadata. Stories with published claim mappings cite only the selected field’s evidence. Older published stories use their source list.

To enable dense semantic search, configure the existing `NXT_EMBEDDING_*` variables and build the published-story index. Re-run the job when you publish stories or change the embedding space. Without a semantic provider, Ask uses FTS and the catalog’s lexical vectors.

```sh
uv run python -m apps.worker.nxt_worker ask-index --limit 100
```

Set `NXT_ASK_RERANK=true` with an OpenAI-compatible provider to rerank eligible story candidates. The model can only reorder the candidate IDs. Providers receive bounded query terms and public story metadata needed for retrieval. Session credentials, previous turns, and bookmark data stay within NXT’s session and database layers.

## Streaming and sessions

`POST /v1/ask/stream` streams newline-delimited JSON. It emits a `status` event, validated `block` events, and a `done` event with the final citation ledger and conversation ID. A failure after streaming starts emits an `error` event. `POST /v1/ask` returns the same result as JSON. Live endpoints require a bearer session. History routes list, read, and delete owned conversations. Saved history keeps the latest 24 turns per conversation. Follow-ups reuse verified story and model identifiers from earlier answers. Supplying a turn ID makes a recent retry idempotent.

The service limits search candidates, graph execution time, model reranking time, concurrent answers, and live requests per account. It publishes answer blocks after evidence checks. Sources and questions are untrusted data throughout retrieval.

## Evaluate

```sh
uv run pytest -s evals/test_ask_retrieval.py
uv run pytest tests/test_ask.py
pnpm test:e2e tests/e2e/ask.spec.ts
```

The evaluation fixture reports story relevance, evidence-linked blocks, citation checks, and median and 95th-percentile local answer latency. PostgreSQL integration tests verify FTS, pgvector, published metadata filters, and two-account isolation using a deterministic Supabase Auth fixture. Playwright covers the stream, sources, follow-ups, abstentions, and conversation history at each supported viewport.
