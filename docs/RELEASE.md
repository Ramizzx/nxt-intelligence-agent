# NXT v0.1.0 release report

## Scope

The release packages the AI-first daily and weekly reader, chronological catch-up, optional local personalization, evidence-linked visual explainers, AI Radar, citation-grounded Ask, and reader privacy controls. The backend includes approved-feed ingestion, pgvector event clustering, editorial review, operator dashboards, and configurable trace export. [Architecture](ARCHITECTURE.md), [API](API.md), [Changelog](../CHANGELOG.md)

## Verification

- 67 backend tests passed using a disposable PostgreSQL-compatible database with pgvector. The deployment role smoke separately exercised migrations, account row-level policies, worker access, and scoped cleanup.
- Playwright passed 87 tests in each of standalone and FastAPI-backed demo mode across desktop, tablet, and mobile Chromium profiles. The public README screenshots were captured from the built app.
- Signed-out browser checks on the hosted demo verified Today, story citations, the Radar chart, and cited Ask answers at desktop, tablet, and mobile widths.
- The local API returned its health and OpenAPI documents, a story with sources, Radar data, and an Ask stream with a final citation ledger. The Render Blueprint validated against Render’s published schema.
- The live-mode privacy smoke used synthetic test accounts and stubbed Supabase Auth to verify export, reauthentication, deletion, sign-out, and guest reading.
- The intelligence benchmark passed 24 of 24 cases after correcting a false duplicate. Duplicate precision was 3/3 and recall was 3/3 on the labeled pairs. Citation precision was 10/10, coverage was 3/3, and retrieval Recall@3 was 4/4. Mean case latency was 3.664 ms and p95 was 17.014 ms. The cost estimate of US$0.00105 per priced fixture story uses scripted token rates.
- The source candidate and reachable Git history passed redacted Gitleaks scans. The release review also inspected fixture identities, tracked asset provenance, and installed dependency license metadata.
- The API, web, and security jobs passed on the published `v0.1.0` commit. GitHub private vulnerability reporting is enabled. [GitHub Actions run](https://github.com/Ramizzx/nxt-intelligence-agent/actions/runs/52911407391)

See [executed checks and audit results](PRODUCTION_READINESS.md), [benchmark result](readiness-v1-results.json), and [asset provenance](LICENSING.md).

## Publication and hosting

| Target                          | Status                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub `nxt-intelligence-agent` | [Public GitHub repository](https://github.com/Ramizzx/nxt-intelligence-agent) and [published v0.1.0 release](https://github.com/Ramizzx/nxt-intelligence-agent/releases/tag/v0.1.0).                                                                                                                     |
| Vercel reader                   | [Public credential-free demo](https://nxt-intelligence-agent.vercel.app/) verified. Frontend source from `d12e58f`.                                                                                                                                                                                      |
| Supabase database               | `nxt-intelligence-production` is active in Mumbai (`ap-south-1`). Hosted SQL confirmed pgvector 0.8.2, row-level security on all 21 application tables, and the intended guest, API, and worker permission boundaries. Supabase returned zero security advisories for this project at verification time. |
| Python API and scheduled worker | The Docker services and Render Blueprint passed local checks. Hosting requires a connected Render workspace and deployment secrets. Production authentication, scheduled ingestion, and the live editorial loop await the hosted services.                                                               |

The sample edition represents August 8, 2025. It uses a finite English catalog and deterministic answers. Live deployment requires an authorized source, operating credentials, and editorial review. Provider billing, production-scale throughput, and ongoing data retention remain deployment concerns. [Deployment and verification](DEPLOYMENT.md)

### Hosted Supabase migration history

The hosted project applied the six checked-in schema migrations, runtime-role SQL, and service identities through the Supabase management API. Its migration ledger assigns versions at application time. Use the hosted version and stored name when staging already-applied migrations for this project in the CLI. Fresh databases use the checked-in file versions. [Supabase migration workflow](DEPLOYMENT.md#supabase-schema-and-access)

| Hosted version   | Stored migration name                      |
| ---------------- | ------------------------------------------ |
| `20261231055158` | `nxt_20261221071833_story_catalog`         |
| `20261231055208` | `nxt_20261221133209_news_ingestion`        |
| `20261231055216` | `nxt_20261221152621_intelligence_workflow` |
| `20261231055225` | `nxt_20261226092715_model_radar`           |
| `20261231055233` | `nxt_20261226100722_ask_intelligence`      |
| `20261231055240` | `nxt_20261226140700_reader_privacy`        |
| `20261231055251` | `nxt_production_roles`                     |
| `20261231081700` | `nxt_prepare_scoped_service_identities`    |

## Publish a new copy

Run the commands below from a reviewed release checkout without an origin remote. Use the GitHub account intended to own the new public repository. `--verify-tag` requires the annotated local `v0.1.0` tag to be pushed first.

```sh
gh auth login --hostname github.com --git-protocol https --web
gh auth status --hostname github.com
gh auth setup-git --hostname github.com
gh repo create nxt-intelligence-agent --public --source . --remote origin --push \
  --description "An AI-powered personal intelligence agent that discovers, verifies, summarizes and visually explains the world's latest technology developments."
gh repo edit --add-topic agentic-ai,langgraph,rag,multi-agent,ai-engineering,nextjs,fastapi,pgvector,news-intelligence,llm-evaluation,generative-ai
gh api -X PUT 'repos/{owner}/{repo}/private-vulnerability-reporting' --silent
git push origin refs/tags/v0.1.0
gh release create v0.1.0 --verify-tag --title 'NXT v0.1.0' --notes-file CHANGELOG.md
gh repo view --json url,visibility,description,repositoryTopics
gh release view v0.1.0 --json url,tagName,isDraft
```

Use the [deployment runbook](DEPLOYMENT.md) to connect Vercel to this repository and set up the live data plane. Record successful checks and the confirmed public URLs here when available.
