# NXT. implementation roadmap

The first release demonstrates a complete daily reading loop with a dated sample edition. The same public contracts support a reviewed feed without changing the reading experience.

| Milestone               | Deliverables                                                                                                                              | Exit checks                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1. Foundation           | pnpm monorepo, reproducible dependencies, Next.js and Python configuration, environment template, MIT license, and architecture           | Clean install, lint, typecheck, and production build                                                            |
| 2. Evidence pipeline    | Shared story contract, curated edition, FastAPI, two LangGraph workflows, provider abstraction, worker, and Supabase-compatible migration | Contract validation, API and workflow tests, citation and abstention evaluations, and migration/round-trip test |
| 3. Reader experience    | Today, Explore, AI Radar, Story, Ask, Catch Me Up, Library, and Settings                                                                  | Walk through the complete briefing and interaction flows in demo mode                                           |
| 4. Release verification | Desktop, tablet, and mobile Playwright suites, accessibility scans, Compose, CI, and onboarding                                           | All automated checks pass. README documents the credential-free workflow and the reviewed-feed setup.           |

## Release acceptance

- Completing the briefing advances progress through a finite edition and persists across reloads. Reader interests affect selection, and a later edition starts with its own progress.
- Each demo article links to a primary source and has Simple, Professional, and Technical explanations with the same underlying facts.
- Search, categories, reading modes, local preferences, bookmarks, following, history, and audio have working controls and accessible states.
- Ask NXT cites the stories that support an answer and abstains when the edition lacks relevant evidence.
- Ingestion can be retried without duplicating or replacing an approved story. A draft becomes public only after review.

## Implementation sequence

1. **Establish the project.** Pin Node and Python dependencies and commit both lockfiles. Configure ESLint, TypeScript, Prettier, Ruff, and environment validation. Confirm a clean checkout can install and build the web app with no credentials.
2. **Define the edition contract.** Model the catalog, publication dates, original sources, and five explanation sections for each reading mode. Curate a historical demo and validate it against the Python and TypeScript schemas. Exercise duration selection, pagination, filtering, and story lookup through FastAPI.
3. **Process evidence.** Discover candidates with approved connectors and match coverage by URL, title, and semantic embeddings. Track jobs, failures, duplicate observations, and citations in PostgreSQL. Use LangGraph to prepare structured drafts from eligible sources for editorial review. Index published stories for answering and evaluate grounding before shipping.
4. **Build the reading loop.** Start with Today and Story detail. Add discovery, Radar, Ask, Catch Me Up, Library, and Settings. Connect preferences, reading progress, and sources through the normal cards and navigation. Verify empty editions, failed requests, and responsive views alongside the successful path.
5. **Prepare release checks.** Build the production bundle, run both browser configurations at three viewport sizes, and confirm the database round-trip from draft to searchable publication. Provide local startup and live-feed instructions, a Compose stack, and GitHub Actions workflows.

## After the first release

1. Add authenticated device sync using Supabase Auth and owner-scoped policies. Test ownership isolation before opening accounts.
2. Add an editorial review console with side-by-side evidence, change history, and a corrections feed. Preserve the manual approval gate.
3. Evaluate multilingual editions and semantic embeddings against a versioned relevance and grounding dataset. Publish results only from reproducible runs.
4. Add operational metrics for failed feeds, draft age, provider latency, and abstention. Track deployment reliability before expanding the source list.
