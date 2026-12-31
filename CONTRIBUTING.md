# Contributing to NXT

Run the [credential-free demo](README.md#run-the-demo) before picking a task. Public issues are suitable for bugs, proposals, and documentation. Security reports belong in the [private disclosure process](SECURITY.md).

1. Describe the reader or operator behavior your change improves. Include the expected behavior and a reproducible example in the issue or pull request.
2. Work in a branch from `main` and keep each pull request focused. Use descriptive commits.
3. Use synthetic or explicitly permitted test data. Document reuse rights and attribution for any added feed, excerpt, or media. Use [the ingestion guide](docs/INGESTION.md) for new connectors.
4. Exercise the affected flow. Updates to evidence, ranking, retrieval, or prompt defenses should include a reproducible fixture and the measured result. Preserve the existing evaluation baseline.

```sh
pnpm install --frozen-lockfile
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

Use a disposable PostgreSQL database with pgvector for `NXT_TEST_DATABASE_URL`. The test harness creates and resets its own NXT schemas. GitHub Actions runs the database, standalone and API-backed browser, evaluation, and security checks.

Keep credentials and personal records in your own environment. Review screenshots and test artifacts before attaching them to a public issue. Contributions to the original project code use the [MIT license](LICENSE).
