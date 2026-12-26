# AI Model Radar

[Radar](/radar) tracks models, developer tools, and AI products. Open a release to see dated specifications, official links, practical uses, and historical snapshots. The demo is a historical sample across OpenAI, Anthropic, Google, and Qwen, with a documented NotebookLM rollout change. Availability and prices are scoped to each snapshot.

## Review and publish

1. Enable permitted official feeds through the existing [ingestion configuration](INGESTION.md). Run scheduled ingestion or an on-demand tick.
2. List recent citations from enabled primary AI and technology feeds. The candidates are leads for review.

   ```sh
   uv run python -m apps.worker.nxt_worker radar-candidates
   ```

3. Prepare a JSON manifest using [the demo](../packages/schemas/demo/radar.json) as a structural example. Use `mode: "live"`, a stable release ID, and a complete snapshot for each effective date. Prefer the vendor’s model card, repository, API specification, dated pricing page, or release announcement. Use the evaluator’s original report for independent measurements.
4. Record `as_of` for the effective snapshot date. Wrap each documented value with its `checked_on` date and one or more source IDs in `refs`. Add each cited URL, publisher, title, authority, and publication date when known to `sources`. Use `null` or omit unknown optional fields. Preserve documented context limits as whole counts or the source’s abbreviated form, such as `32K`. Keep pricing currencies, billing units, input and output directions, rates, and workload scopes as published.
5. Check each value against its cited evidence and keep factual details scoped to the exact version and availability tier. The validator checks structure, evidence references and roles, HTTPS links, date consistency, ranges, and pricing units. Reviewing the cited evidence is the editor’s responsibility.
6. Validate the file and publish using a live worker with the Postgres migration applied. The first command also works in demo mode.

   ```sh
   uv run python -m apps.worker.nxt_worker radar-validate path/to/reviewed-snapshots.json
   NXT_MODE=live uv run python -m apps.worker.nxt_worker radar-publish path/to/reviewed-snapshots.json
   ```

The publisher commits all entries in one transaction. Replaying the same snapshot is safe. A different payload for the same entry and date is rejected. Publish subsequent changes on a new effective date and carry forward the original verification date for fields you did not recheck. The service stores reviewed snapshots in the private `nxt` schema and uses the existing database connection pool.

## Comparison rules

- Pricing rows match currency, billing unit, input or output direction, billing basis, and workload scope. Use a consistent scope label only when the underlying billing conditions match. Individual advertised rates remain visible in their profiles. A comparison displays rates on their own snapshot dates.
- Benchmarks compare only when the same published report explicitly supports a shared cohort and the suite, unit, protocol, configuration, evaluator, and source URL match. Leave `cohort` empty when a score has no verified comparison cohort. The same benchmark name can cover different task subsets or inference settings.
- Hype vs. Reality labels vendor claims and independent evaluations by evidence role. Profile use cases are editorial guidance informed by the cited documentation.

GPT-5 and GPT-5 mini share a reported GPQA Diamond setup in the demo. The OpenAI and Anthropic SWE-bench Verified figures have different task counts and remain in their individual profiles. [OpenAI launch evaluation](https://openai.com/index/introducing-gpt-5-for-developers/), [Anthropic launch evaluation](https://www.anthropic.com/news/claude-4)

## History, watchlist, and API

The Radar feed includes up to 100 entries ordered by recent snapshot activity at the API boundary, with up to 12 snapshots per entry for notification checks. The release timeline orders them by release date. Individual profiles show the latest 50 snapshots and their tracked changes. PostgreSQL retains published snapshots.

The watchlist and read acknowledgements are stored in the browser. Verified changes to watched entries appear in Radar when the browser loads their newer snapshots. Reverification with identical values does not create a notification. Watchlist links also open entries outside the recent feed, where the detail view checks the retained history.

The public `GET /v1/radar` and `GET /v1/radar/{entry_id}` routes return evidence-linked records with FastAPI OpenAPI schemas. Reader preferences and the watchlist are maintained on the device.
