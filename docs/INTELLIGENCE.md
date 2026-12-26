# Intelligence workflow

The ingestion worker hands a collected event cluster to a stateful LangGraph workflow. The graph can save one verified draft for an event. An editor must explicitly publish it before the reader or Ask NXT can retrieve it.

```mermaid
flowchart TD
    Ingest[Collected event cluster] --> Discovery
    Discovery -->|Valid candidate| Research
    Discovery -->|Invalid candidate| Withheld
    Research --> Verification
    Verification -->|Evidence for the event| Editorial[Editorial ranking]
    Verification -->|Insufficient evidence| Review[Human review checkpoint]
    Editorial -->|Eligible| Summarization
    Editorial -->|Mixed evidence| Review
    Editorial -->|Below threshold| Withheld
    Summarization --> QC[Quality control]
    QC -->|Retry within budget| Summarization
    QC -->|Unresolved issues| Review
    QC -->|Pass| Visual[Visual planning]
    Visual --> Draft[Verified draft and shared cache]
    Review -->|Use verified claims| Summarization
    Review -->|Withhold| Withheld
    Draft -->|Editorial publish command| Catalog[Published catalog]
```

## Responsibilities and permissions

| Stage           | Responsibility                                                                                                                                                                                                                                       | Tools                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Discovery       | Uses the normalized topic, event type, language, release date, and curated source priority. Scores the candidate's relevance, freshness, and initial reliability.                                                                                    | Cluster and article metadata from PostgreSQL.                                                                      |
| Research        | Builds a ledger of first-party announcements, original research, documentation, and independent reporting. Each entry records the source role, approved URL, declared publication time, retrieval time, permitted description, and retrieval status. | Read approved cluster evidence. Fetch explicitly configured public HTML targets through the ingestion HTTP client. |
| Verification    | Extracts atomic claims and exact supporting or contradicting excerpts in one structured response. Validates quote provenance, primary-source requirements, freshness, attribution, and quantities deterministically.                                 | Bounded model call with permitted ledger excerpts.                                                                 |
| Editorial       | Calculates an interpretable priority score and applies the configured minimum.                                                                                                                                                                       | Deterministic formula.                                                                                             |
| Summarization   | Drafts Simple, Professional, and Technical explanations with what happened, how it works, why it matters, practical steps, limitations, and a takeaway. Each factual statement references verified claim IDs.                                        | Structured model call limited to verified claims.                                                                  |
| Quality control | Validates the evidence IDs and quantities, checks attribution and headline constraints, then compares the remaining copy and claims to the ledger in a separate semantic audit.                                                                      | Deterministic checks and a bounded model audit.                                                                    |
| Human review    | Resolves an interrupted run. An editor can withhold any paused story or continue a current mixed-evidence story using its verified claims. The resulting draft must pass quality control.                                                            | Local operator commands and the read-only workflow dashboard.                                                      |

The graph never gives the model research, database, or publication tools. The provider receives a JSON data envelope in a separate message from its instructions. Evidence enters a model call only when the source permits model processing. Obvious instruction-like content is quarantined and excluded from model inputs. Exact-quote checks and a separate audit still apply to the rest of the content. The audit can miss subtle errors, so publication preserves the human gate.

After quality control, a deterministic planning stage selects an evidence-linked visual for the verified story. [Visual Intelligence Engine](VISUALS.md)

## Research targets

The worker reads the current cluster ledger before fetching supplemental evidence. It prefers first-party coverage, excludes non-leading copies marked as duplicates, and limits the ledger to eight entries by default. Configure additional research targets with `NXT_INTELLIGENCE_RESEARCH_TARGETS`. All listed terms must match the candidate title in the specified category.

```json
[
  {
    "source_id": "orchid-announcements",
    "url": "https://publisher.example/docs/orchid-preview",
    "title": "Orchid preview documentation",
    "role": "documentation",
    "published_at": "2025-08-14T12:00:00Z",
    "category": "AI",
    "match_terms": ["orchid", "preview"]
  }
]
```

Use the original publication time from the source. The example is synthetic. Its source ID must resolve to an enabled `NXT_SOURCES` entry that allows `article_excerpt` and model processing. The URL must be inside that source's approved hosts. Research uses the same read-only HTTP, robots, rate-limit, and response-size rules as ingestion. Each target yields a bounded page description or a ledger entry recording that usable evidence was unavailable. [Ingestion source permissions](INGESTION.md)

Set `evidence_role` in the source definition when the provenance is known. The supported roles are `announcement`, `documentation`, `primary`, `independent_reporting`, and `independent_measurement`. Use `independent_measurement` for a source that actually executed and documented an independent test. An article repeating a company's numbers is independent reporting.

## Verification and ranking

- `verified` means the claim has eligible supporting quotes and satisfies the deterministic checks. Publication also requires the semantic audit and editorial approval.
- `unsupported` covers missing or mismatched quotes, ungrounded quantities, and claims without the required authority.
- `contradicted` retains the supplied conflicting excerpt for review.
- `unverified_announcement` covers announcements without first-party confirmation where required. `rumor` captures tentative reporting.
- `outdated` applies when all support for a mutable claim exceeds the configured evidence age. Capabilities, availability, pricing, specifications, and benchmarks use a 45-day window by default.

AI and technology product events require primary evidence. Claims about AI and technology capabilities, availability, pricing, and specifications need timely first-party support. Benchmark claims require eligible vendor evidence or measurements from a source identified as an independent tester. Vendor claims require attribution in the reader's text. The private ledger retains the quotations, and the public story carries the statements, claim references, attribution labels, and original source links.

**Score** = 100 × sum(weight × factor) / sum(weights). Factors range from zero to one.

| Factor                      | Default weight | Signal                                                                                |
| --------------------------- | -------------- | ------------------------------------------------------------------------------------- |
| Importance                  | 0.23           | Event kind plus an explicit event cue such as a release or a study.                   |
| Novelty                     | 0.15           | Decays across 30 days based on the older of publication age and time since discovery. |
| Recency                     | 0.14           | Linear decay across seven days after publication.                                     |
| Practical impact            | 0.20           | Concrete title cues such as developer access, deployment, or licensing.               |
| Source reliability          | 0.16           | Curated source priority and primary status across admitted evidence.                  |
| AI and technology relevance | 0.12           | AI 1.0, Technology 0.9, Science 0.62, Business 0.50, Sports and Entertainment 0.28.   |

Override weights with a JSON object in `NXT_INTELLIGENCE_WEIGHTS`. `NXT_INTELLIGENCE_MINIMUM_SCORE` defaults to 38. Discovery skips model calls for candidates below the threshold even at maximum source reliability. Click, vote, and share counts are absent from the formula. The live edition prioritizes the most recent seven-day cohort, then uses the saved scores to order its feature and essentials.

## Running and reviewing

Apply all Supabase-compatible migrations in order. The workflow migration creates `nxt.intelligence_runs` and a private `nxt_checkpoints` schema for the pinned LangGraph PostgreSQL saver. Use a database role with worker access to those schemas. Keep them outside the Supabase Data API. Step checkpoints use synchronous durability, and a separate source-linked snapshot supplies the dashboard and cache. [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence)

Run the worker with `NXT_MODE=live` and a configured `NXT_LLM_PROVIDER=openai-compatible`. The worker creates intelligence jobs from collected clusters. It uses JSON Schema responses by default. Set `NXT_INTELLIGENCE_OUTPUT_FORMAT=json_object` for a compatible endpoint that does not support strict JSON Schema. Both modes validate the output against the same Pydantic models. [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

```sh
uv run --locked python -m apps.worker.nxt_worker workflow-run CLUSTER_ID
uv run --locked python -m apps.worker.nxt_worker workflow-show RUN_ID
uv run --locked python -m apps.worker.nxt_worker workflow-decide RUN_ID withhold
uv run --locked python -m apps.worker.nxt_worker workflow-decide RUN_ID use_verified
uv run --locked python -m apps.worker.nxt_worker review event-CLUSTER_ID
uv run --locked python -m apps.worker.nxt_worker publish event-CLUSTER_ID
```

**Settings → Intelligence workflow** uses the existing operator token. It shows the latest thirty runs, stages, rank factors, ledger, claim statuses, model usage, and execution times. Review commands use database credentials and the current workflow configuration. `use_verified` is available only for a current mixed-evidence run. To revisit an insufficient-evidence story, add newly permitted evidence and run its cluster again.

## Budgets, caching, and failures

| Setting under `NXT_INTELLIGENCE_`                                         | Default     | Behavior                                                                                            |
| ------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `MAX_SOURCES`, `MAX_FETCHES`                                              | 8, 3        | Limit ledger entries and approved supplemental lookups. Robots checks use the publisher budget.     |
| `CALL_TIMEOUT_SECONDS`, `RESEARCH_TIMEOUT_SECONDS`, `RUN_TIMEOUT_SECONDS` | 25, 35, 240 | Bound each model call, each approved lookup, and each execution or resume.                          |
| `MAX_CALLS`, `MAX_ATTEMPTS`, `MAX_OUTPUT_TOKENS`                          | 8, 2, 3400  | Include fallback calls in the total. Bound draft retries and completion tokens.                     |
| `CACHE_HOURS`, `MUTABLE_EVIDENCE_DAYS`                                    | 24, 45      | Control reuse and mutable claim freshness. A referenced mutable claim can shorten a draft's expiry. |

Provide `FALLBACK_MODEL`, `FALLBACK_API_KEY`, and optionally `FALLBACK_BASE_URL` and `FALLBACK_OUTPUT_FORMAT` under the same prefix. A failed, timed-out, or invalid response can advance to the fallback within the overall call budget. Set each provider's input and output USD rates per million tokens to see estimated spend. Usage comes from the provider's reported counts. Missing usage or rates remain unknown, including where a timed-out call might have incurred charges. [Chat Completions API](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)

Cluster leases serialize writers. Each run is keyed to a fingerprint of the admitted evidence, source settings, model names, and workflow version. An interrupted run resumes from its checkpoint. An unchanged, unexpired verified result is shared across runs and readers. A material evidence or configuration change starts a new run. A reviewer withholding the same evidence keeps that run withheld. Publication also checks the latest run, expiry, and current permissions.

A process restart can repeat an in-flight read or model request that never reached a checkpoint. A job which times out returns to the ingestion retry queue. Provider failures and unresolved verification or quality issues pause the story, and the trace records the stage and outcome. Source contents and secrets stay out of application logs. The protected ledger stores only permission-bounded excerpts. Keep its retention aligned with the source agreements.

The automated suites exercise the graph with synthetic evidence and model responses. Set `NXT_TEST_DATABASE_URL` to a disposable PostgreSQL with pgvector database to exercise private checkpoints across graph instances, cache reuse, the draft gate, and the operator API.
