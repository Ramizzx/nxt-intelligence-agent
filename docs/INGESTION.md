# News ingestion

NXT ingests reviewed sources into a private PostgreSQL catalog. It keeps each source and byline with the evidence and groups coverage of the same event. The editorial workflow produces a draft when an eligible excerpt and a configured provider are available. Publication requires an editor to approve the draft.

## Local setup

1. Apply both [database migrations](../database/migrations) in timestamp order to Supabase or PostgreSQL with pgvector in the `extensions` schema. Compose applies migrations when creating its database. For an existing database that already has the story catalog, apply the [ingestion migration](../database/migrations/20261221133209_news_ingestion.sql) once in a transaction. Preserve the existing volume.
2. Set `NXT_MODE=live`, `NXT_DATABASE_URL`, and `NXT_WEB_SOURCE=api` in the local environment. The worker uses a database role authorized to write the ingestion tables and drafts. A hosted database connection should verify TLS.
3. Populate `NXT_SOURCES` with a JSON array of reviewed entries. Replace legacy `NXT_FEEDS` definitions with permission-bearing entries. Keep credentials in environment variables or your deployment’s secret store. Restart workers after changing their source definitions.
4. Set `NXT_INGEST_ADMIN_TOKEN` to a secret printable ASCII token of at least 32 characters on the API. Open **Settings → Ingestion dashboard** or visit `/admin/ingestion`. The dashboard keeps the operator token in browser memory during the session and requests a fresh snapshot on refresh. Its FastAPI endpoint uses bearer authentication and returns source health, seven-day activity, recent runs, and job failures.

The ingestion tables use RLS in the private `nxt` schema. In a hosted installation, keep that schema outside the Supabase Data API. An API database role can use narrowly scoped reading privileges with explicit SELECT policies for the dashboard’s sources, runs, job metadata, and errors. The worker requires editorial privileges. The public reader continues to query published stories.

## Register a source

Confirm that the source permits the planned retrieval, local retention, attribution, and any model processing. Record the governing terms or grant and its review date. Keep a connector disabled until the review covers the selected endpoint and every configured article host.

```json
{
  "id": "publisher-announcements",
  "connector": "rss",
  "publisher": "Example publisher",
  "url": "https://publisher.example/announcements.xml",
  "category": "AI",
  "kind": "Model",
  "primary": true,
  "priority": 80,
  "enabled": false,
  "interval_seconds": 1800,
  "requests_per_minute": 4,
  "limit": 10,
  "article_hosts": ["publisher.example"],
  "permission": {
    "terms_url": "https://publisher.example/permissions",
    "reviewed_on": "2026-12-21",
    "basis": "Replace this example with the scope and reference of the actual grant",
    "content": "metadata",
    "allow_model_processing": false
  }
}
```

Put reviewed objects into the `NXT_SOURCES` array. The default is an empty array. `metadata` retains identifiers, headlines, timestamps, links, and attribution. `excerpt` also retains a permitted provider-supplied description or release-note snippet. `article_excerpt` additionally allows read-only extraction of a public HTML page’s description and canonical metadata on an approved host. Excerpts have a configurable cap of 40 to 500 characters, with 360 as the default. Raw HTML and full articles stay out of the database and public edition.

Set `allow_model_processing` only when the authorization covers the selected embedding and editorial model services, including any transfer outside your deployment. Keep first-party sources marked `primary` and use `priority` to rank sources of equal authority. Confirm permitted alternate article hosts explicitly.

| Connector     | Configuration                                                                                                                                                                                                                                                                                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rss`         | Approved RSS or Atom endpoint for AI announcements, technology, sports, or entertainment. Set category, release kind, and publisher.                                                                                                                                                                                                                                  |
| `newsapi`     | Authorized NewsAPI-compatible endpoint such as `https://newsapi.org/v2/everything?q=keyword`. Set the approved publisher hosts and `token_env` to a variable named like `NXT_SOURCE_LICENSED_NEWS_TOKEN`. The adapter sends the key as a header and reads the metadata or permitted description.                                                                      |
| `arxiv`       | Use one combined legacy API query against `https://export.arxiv.org/api/query`. Links lead to abstract pages. The adapter processes descriptive metadata and approved abstract excerpts, with at least three seconds between requests. [arXiv API terms](https://info.arxiv.org/help/api/tou.html)                                                                    |
| `huggingface` | Use the Hub model API with explicit author or collection scope and creation-time sorting. Include creation time and visibility metadata in the response. NXT records repository creation as the event and skips private, gated, and disabled records. [Hub API](https://huggingface.co/docs/hub/en/api)                                                               |
| `github`      | Use `https://api.github.com/repos/OWNER/REPO/releases`. The adapter uses the published timestamp, skips drafts, and checks repository visibility before reading with a token. It schedules unauthenticated traffic at most once a minute per host unless robots rules require slower access. [GitHub releases API](https://docs.github.com/en/rest/releases/releases) |
| `hackernews`  | Use `https://hacker-news.firebaseio.com/v0/newstories.json`. Items keep their discussion link. Configure eligible article hosts to retain a linked publisher URL as an identified target. [Official Hacker News API](https://github.com/HackerNews/API)                                                                                                               |

### Publisher access review

Reviewed on December 21, 2026. The following publishers are disabled in NXT’s default configuration.

| Publisher             | Access and reuse finding                                                                                                                                                                                                                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TechCrunch            | Its RSS terms allow attributed display of supplied feed material with links and restrict modification and advertising. A separate authorization should cover the intended AI processing and republication. [TechCrunch RSS terms](https://techcrunch.com/rss-terms-of-use/)                                                                          |
| Ars Technica          | Ars publishes public feeds and subscriber-only full-text feeds. Condé Nast’s agreement restricts automated extraction and AI-related uses. Obtain an authorization covering this pipeline before enabling an Ars source. [Ars feed directory](https://arstechnica.com/rss-feeds/) · [Condé Nast agreement](https://www.condenast.com/user-agreement) |
| The Verge             | Vox Media directs readers to the applicable successor terms. The linked terms page was unavailable during this review, so an applicable ingestion and reuse grant remains unverified. [Vox Media’s notice for The Verge](https://www.voxmedia.com/terms-of-use/) · [Applicable terms link](https://www.thenextmediacompany.com/terms.html)           |
| MIT Technology Review | Its terms restrict automated extraction, redistribution, and AI-related use without permission. Written permission should cover the intended access and processing. [MIT Technology Review terms](https://www.technologyreview.com/terms-of-service)                                                                                                 |

For News API, confirm that the subscription covers the intended environment and that the underlying publisher grants the relevant rights. Developer-plan access is limited to development and testing. [News API terms](https://newsapi.org/terms)

## Run and monitor ingestion

```sh
uv run --locked python -m apps.worker.nxt_worker ingest --once --source publisher-announcements
uv run --locked python -m apps.worker.nxt_worker schedule
uv run --locked python -m apps.worker.nxt_worker schedule --once
uv run --locked python -m apps.worker.nxt_worker replay JOB_ID
uv run --locked python -m apps.worker.nxt_worker review
uv run --locked python -m apps.worker.nxt_worker publish STORY_SLUG
```

An on-demand run queues eligible sources immediately and respects the same network budgets. Omit `--source` to cover all enabled sources. The scheduler uses each source’s persisted `interval_seconds`. A one-shot scheduler invocation queues due sources and drains ready jobs. Delayed retries remain in PostgreSQL for a later tick. Compose runs the scheduler service in live mode.

The dashboard marks terminal jobs as **Dead letter** and shows the job ID. After correcting the source configuration or upstream issue, replay that ID to create a separate run linked to the original job. The original failure stays in the history. Source and shared host budgets, robots directives, conditional requests, exponential backoff, and `Retry-After` govern outbound access. The HTTP client uses explicit public HTTPS endpoints, disables redirects, checks robots before access, and uses the approved credential only with its API host.

## Matching and editorial review

Canonical URLs and source item IDs identify repeat observations. Exact normalized headlines within three days identify syndication while keeping each source citation. With `NXT_EMBEDDING_MODEL` configured, the worker sends permitted headline and excerpt text to the configured OpenAI-compatible embeddings endpoint, requesting 384 dimensions. Use `NXT_EMBEDDING_BASE_URL`, `NXT_EMBEDDING_API_KEY`, and optionally `NXT_EMBEDDING_SPACE` to configure it. Give changed models or embedding revisions a distinct space. [Embeddings API](https://platform.openai.com/docs/api-reference/embeddings)

pgvector ranks recent articles of the same category within the same embedding space. A similarity of 0.83 can join a cluster. A score of 0.96 plus substantial title overlap can mark another article as a near-duplicate. Checks for conflicting model versions keep distinct releases apart. Similarity is a matching signal, and editors retain the authoritative publication decision. Deterministic URL and title matching runs independently of embeddings.

The leading article comes from the highest-ranked available primary source where possible. Automated AI and technology Model or Tool drafts require a primary excerpt. Secondary evidence may support other coverage with attribution. Set `NXT_LLM_PROVIDER=openai-compatible` and the documented LLM settings to enable drafting for sources authorized for model processing. Drafts and public stories keep their original sources and bylines. The operator can inspect drafts and publish them through the existing workflow.

## Add another connector

1. Implement the `Connector.poll(context)` protocol in [connectors.py](../apps/worker/ingestion/connectors.py). Register its name and add the corresponding configuration choice in [config.py](../apps/worker/ingestion/config.py).
2. Use `context.feed` for the listing and `context.http.get` for any additional authorized requests. Provide the correct API authentication header through the context. Return `Candidate` objects with the original timestamp, stable identifier, canonical or publicly attributable link, publisher, byline, and permitted description.
3. Add a synthetic RSS or JSON fixture and test its HTTP and data contract with `httpx.MockTransport`. Include malformed entries, empty results, and publisher failures where applicable. Central normalization and the queue handle validation, scheduling, deduplication, and retries.
4. Verify the publisher’s access and reuse terms. Keep a reviewed record with the source configuration before enabling the connector.

Run `uv run --locked pytest` for offline connector and policy tests. Set `NXT_TEST_DATABASE_URL` to a disposable PostgreSQL/pgvector database to exercise the migrations, queue, vector matching, and protected dashboard queries. Publisher requests and embedding responses in these tests use synthetic fixtures.
