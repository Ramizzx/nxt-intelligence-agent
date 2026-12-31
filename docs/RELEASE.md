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

See [executed checks and audit results](PRODUCTION_READINESS.md), [benchmark result](readiness-v1-results.json), and [asset provenance](LICENSING.md).

## Publication and hosting

| Target                          | Status                                                                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GitHub `nxt-intelligence-agent` | Local release and annotated tag. GitHub publication requires reauthentication. The repository has no Git origin.                                       |
| Vercel reader                   | [Public credential-free demo](https://nxt-intelligence-agent.vercel.app/) verified. Frontend source from `d12e58f`.                                    |
| API, worker, and Supabase       | Local integration and security checks passed. Hosted database, authentication, and the live editorial loop require a dedicated production environment. |

The sample edition represents August 8, 2025. It uses a finite English catalog and deterministic answers. Live deployment requires an authorized source, operating credentials, and editorial review. Provider billing, production-scale throughput, and ongoing data retention remain deployment concerns. [Deployment and verification](DEPLOYMENT.md)

## Publish from the local repository

After reviewing the candidate, run the commands below from the repository root in a shell with GitHub CLI. Use the GitHub account intended to own the public repository. `--verify-tag` requires the annotated local `v0.1.0` tag to be pushed first.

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
