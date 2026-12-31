# API guide

FastAPI serves a versioned REST API. The running service exposes [Swagger UI](http://localhost:8000/docs), [ReDoc](http://localhost:8000/redoc), and [the OpenAPI JSON document](http://localhost:8000/openapi.json). The generated schema is the source of truth for payload fields and validation constraints. Run `uv run --locked python -m apps.api.nxt_api` from the repository root to try it in demo mode.

| Method and path                                                     | Use                                                                                                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health`                                                       | Read mode and catalog readiness. Live mode checks the database through the catalog role.                                                               |
| `GET /v1/catalog`                                                   | Return the dated edition and bounded story archive.                                                                                                    |
| `GET /v1/stories`                                                   | Search and filter the published catalog with `q`, `category`, `limit`, and `offset`.                                                                   |
| `GET /v1/stories/{slug}`                                            | Read an evidence-linked story with sources and a validated visual when available.                                                                      |
| `GET /v1/briefing`                                                  | Select an edition by `minutes` (`1`, `5`, or `10`) and repeated `interests` categories. The web app also uses device preferences and reading progress. |
| `GET /v1/radar`                                                     | List verified model, developer tool, and product releases.                                                                                             |
| `GET /v1/radar/{entry_id}`                                          | Read field verification, source records, and historical snapshots for a release.                                                                       |
| `POST /v1/ask`                                                      | Return a validated answer, cited sources, and possible follow-up questions.                                                                            |
| `POST /v1/ask/stream`                                               | Stream `application/x-ndjson` events with status, blocks, and the final answer or error.                                                               |
| `GET /v1/ask/history`                                               | List account-owned conversations in live mode.                                                                                                         |
| `GET`, `DELETE /v1/ask/history/{thread}`                            | Read or remove one owned conversation.                                                                                                                 |
| `PUT /v1/ask/bookmarks`                                             | Replace the account’s synced Ask bookmark IDs.                                                                                                         |
| `GET /v1/ask/account`, `GET /v1/ask/account/export`                 | Inspect privacy control availability or export owned data.                                                                                             |
| `DELETE /v1/ask/account`                                            | Reauthenticate and delete the signed-in account when administrative credentials are configured.                                                        |
| `POST`, `DELETE /v1/ask/session` and `POST /v1/ask/session/refresh` | Sign in, sign out, or refresh a live Ask session.                                                                                                      |

Public catalog routes are accessible to guests. Live Ask mutations and history use a Supabase access bearer token known to the Next.js server proxy. The browser proxy applies same-origin checks and stores session credentials in HttpOnly cookies. Operator dashboard routes use the separate backend `NXT_INGEST_ADMIN_TOKEN` bearer value. Obtain tokens through the documented authentication paths and keep them out of shell transcripts, URLs, and shared logs. [Ask session design](ASK_NXT.md)

```sh
curl -fsS http://localhost:8000/health
curl -fsS 'http://localhost:8000/v1/stories?category=AI&limit=3'
curl -fsS http://localhost:8000/v1/stories/gpt-oss
curl -fsS -N http://localhost:8000/v1/ask/stream \
  -H 'Content-Type: application/json' \
  -d '{"question":"Can gpt-oss run on a laptop?"}'
```

The stream terminates with `done` carrying the final, validated answer and evidence ledger or with `error` after a failure. A client should treat an interrupted connection without a terminal event as a failed response. The API returns 422 for invalid input, 404 for missing resources, and 429 for a spent request allowance. Use the `X-Request-ID` response header when correlating an error with API logs.
