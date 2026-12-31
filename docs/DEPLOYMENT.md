# Deployment

NXT can host the reader on Vercel with the bundled edition. A live deployment adds the FastAPI Docker service, the continuously running Docker worker, and a dedicated Supabase database and Auth project. See the [release report](RELEASE.md) for the verified deployment state.

## Vercel reader

Import the repository, select Next.js with Node.js 24, and set the root directory to `apps/web`. Allow the build to include source outside that directory so pnpm can resolve `packages/schemas`, `packages/ui`, and the workspace lockfile. The demo uses `NXT_WEB_SOURCE=demo`. For a live environment, set `NXT_WEB_SOURCE=api`, `NXT_API_URL` to the HTTPS backend origin, and `NXT_ASK_ORIGIN` to the canonical HTTPS frontend origin. Keep the public demo separate from preview builds that can write to a production backend. [Vercel monorepo documentation](https://vercel.com/docs/monorepos)

## Supabase schema and access

Use a dedicated database project and a confidential migration-owner connection. The following commands use Supabase CLI v3 and stage the repository’s SQL in its migration layout for a fresh database. Run them in a staging database first and review the dry run before applying to production. For the deployed NXT database, stage the already-applied files under the names and versions in the [hosted migration history](RELEASE.md#hosted-supabase-migration-history) before adding a new migration. The dry run should list only the intended changes.

```sh
repo_dir="$PWD"
stage_dir="$(mktemp -d)"
(
  cd "$stage_dir"
  supabase init
  mkdir -p supabase/migrations
  cp "$repo_dir"/database/migrations/*.sql supabase/migrations/
  supabase link --project-ref "$NXT_SUPABASE_PROJECT_REF"
  supabase db push --remote --dry-run
  supabase db push --remote
  supabase migration list --remote
)
```

On a fresh database, apply [production_roles.sql](../database/production_roles.sql) and [production_service_identities.sql](../database/production_service_identities.sql) as the migration owner. These scripts set up separate API and worker permissions. Use the database administration interface to assign a distinct password to `nxt_api_service` and `nxt_worker_service`, and enable `LOGIN` when their credentials are ready to be stored in Render. Use each role's TLS-verified connection URL as `NXT_DATABASE_URL` on its matching service. Keep both schemas out of the Supabase Data API and restrict network access to the deployment. Store migration credentials separately from runtime credentials. [Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres), [Supabase CLI migrations](https://supabase.com/docs/reference/cli/supabase-db-push)

Enable the intended Supabase email/password provider and use approved test accounts for verification. Set the project URL and publishable key on the API. The optional `NXT_SUPABASE_ADMIN_KEY` enables self-service hard deletion and requires an Auth administrative secret. Keep it solely on the API host. Confirm retention and backup policy before accepting customer accounts. [Supabase Auth setup](https://supabase.com/docs/guides/auth)

## API and scheduled worker on Render

Import [render.yaml](../render.yaml) as a Blueprint. It defines a paid starter web service and a paid starter background worker. Each builds the same Python Dockerfile. Configure service-specific PostgreSQL connection URLs, scoped secrets, and the frontend origin in the web deployment. The API uses `/health` as the Render readiness check. Add optional provider and telemetry settings as needed from [.env.example](../.env.example). [Render Blueprint reference](https://render.com/docs/blueprint-spec)

The worker runs `python -m apps.worker.nxt_worker schedule` continuously. PostgreSQL schedules each approved source according to `interval_seconds`, preserves delayed retries, and coordinates work across restarts. Start with `NXT_SOURCES=[]`. In staging, review the terms, storage rights, and model-processing rights for a candidate feed before enabling it. Use a manually invoked run to verify counters and evidence, then observe the next automated run across two schedule ticks. Publisher requests, provider budgets, and automated intake remain under the operator’s control. [Ingestion operations](INGESTION.md)

Run editorial and privacy maintenance on the backend in the same network with the worker’s database credential. Keep the operator endpoints protected by a separate bearer token. A reviewed draft must pass the publish command before it appears in the live reader.

```sh
python -m apps.worker.nxt_worker ingest --once --source SOURCE_ID
python -m apps.worker.nxt_worker review
python -m apps.worker.nxt_worker review STORY_SLUG
python -m apps.worker.nxt_worker publish STORY_SLUG
python -m apps.worker.nxt_worker privacy-prune
```

Schedule `privacy-prune` daily in the same Docker runtime if live account deletion is enabled. It removes confirmed deletion markers older than 24 hours. Pending markers remain available for retry. [Privacy operations](PERSONALIZATION.md)

## Verify before promoting

1. Open the frontend in a signed-out browser at desktop and mobile widths. Confirm reading, story evidence, and visual controls.
2. Check the backend `/health` response from outside the host and confirm it reports live mode. Check the scoped API and worker connections separately.
3. Authenticate two synthetic users. Confirm that history, bookmark sync, and export are scoped to the signed-in user. Check the cookie and sign-out flow.
4. Confirm at least one permitted source ran on schedule. Inspect the ingestion dashboard for run, retry, citation, and dead-letter evidence.
5. Review and publish a supported test story, then check its citations on the public story route. Confirm a withheld draft remains private.
6. Ask a question about the published story. Confirm streaming, cited evidence, dates, and handling of unavailable information. Record the deployment commit and observed outcomes in the release report.

The demo requires only the frontend and can be verified without live credentials or usage charges. Demo verification covers the bundled catalog and its deterministic Ask behavior.
