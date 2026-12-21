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

## After the first release

1. Add authenticated device sync using Supabase Auth and owner-scoped policies. Test ownership isolation before opening accounts.
2. Add an editorial review console with side-by-side evidence, change history, and a corrections feed. Preserve the manual approval gate.
3. Evaluate multilingual editions and semantic embeddings against a versioned relevance and grounding dataset. Publish results only from reproducible runs.
4. Add operational metrics for failed feeds, draft age, provider latency, and abstention. Track deployment reliability before expanding the source list.
