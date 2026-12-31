import argparse
import asyncio
import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import UUID

import httpx
from psycopg import Error as DatabaseError
from psycopg_pool import PoolTimeout

from agents.intelligence.config import IntelligenceSettings
from agents.intelligence.model import build_models
from agents.intelligence.research import Research
from agents.intelligence.schemas import ReviewDecision
from agents.verification.relevance import story_text
from apps.api.nxt_api.models import Story
from apps.api.nxt_api.radar_models import RadarCatalog
from apps.api.nxt_api.radar_store import RadarStore
from apps.api.nxt_api.repository import PostgresRepository, load_demo, select
from apps.api.nxt_api.settings import Settings
from apps.api.nxt_api.telemetry import TraceExporter

from .ingestion.config import IngestionSettings
from .ingestion.embedding import CompatibleEmbedder
from .ingestion.http import IngestFailure, PublisherHTTP
from .ingestion.service import IngestionWorker
from .ingestion.storage import IngestionStore
from .intelligence_runner import IntelligenceRunner
from .intelligence_store import IntelligenceStore, WorkflowBusy, postgres_checkpoints

logger = logging.getLogger("nxt.worker")


async def run(args: argparse.Namespace, settings: Settings) -> int:
    if args.command in {"radar-validate", "radar-publish"}:
        try:
            if args.snapshot.stat().st_size > 8_000_000:
                raise ValueError("Snapshot file exceeds 8 MB")
            manifest = RadarCatalog.model_validate_json(args.snapshot.read_bytes())
            if args.command == "radar-validate":
                logger.info("Validated %d Radar entries", len(manifest.entries))
                return 0
        except (OSError, ValueError) as error:
            logger.error("%s", error)
            return 2
    if settings.mode == "demo":
        if args.command not in {"ingest", "schedule"}:
            logger.error("This command requires live mode")
            return 2
        logger.info("Demo catalog validated: %d sourced stories", len(load_demo().stories))
        return 0
    if settings.database_url is None:
        raise RuntimeError("Live mode requires a database")
    database = PostgresRepository(settings.database_url.get_secret_value())
    async with database.pool:
        if args.command == "privacy-prune":
            async with database.pool.connection() as conn:
                deleted = await conn.execute("""
                    delete from nxt.ask_account_erasure
                    where confirmed_at < now() - interval '1 day'
                """)
            logger.info("Pruned %d completed account deletion markers", deleted.rowcount)
            return 0
        if args.command == "ask-index":
            return await index_ask_stories(database, IngestionSettings(), args.limit)
        if args.command == "radar-publish":
            try:
                created = await RadarStore(database.pool).publish(manifest)
            except ValueError as error:
                logger.error("%s", error)
                return 2
            logger.info("Published %d new verified Radar snapshots", created)
            return 0
        if args.command == "radar-candidates":
            candidates = await RadarStore(database.pool).candidates()
            print(json.dumps(candidates, indent=2, ensure_ascii=False, default=str))
            return 0
        if args.command == "review":
            drafts = await database.drafts(args.slug)
            print(
                json.dumps(
                    [{"story": payload, "source_excerpt": excerpt} for payload, excerpt in drafts],
                    indent=2,
                    ensure_ascii=False,
                )
            )
            return 0
        if args.command == "publish":
            published = await database.publish(args.slug)
            logger.info("%s: %s", "Published" if published else "No pending draft", args.slug)
            return 0 if published else 1
        if args.command == "workflow-show":
            record = await IntelligenceStore(database.pool).get(args.run_id)
            if record is None:
                logger.error("Workflow run not found")
                return 1
            print(json.dumps(record, ensure_ascii=False, indent=2, default=str))
            return 0
        if args.command == "workflow-next":
            cluster_id = await IntelligenceStore(database.pool).next_unprocessed_cluster()
            if cluster_id is not None:
                print(cluster_id)
            return 0
        if settings.feeds:
            logger.error("Move legacy NXT_FEEDS into NXT_SOURCES with a recorded source permission")
            return 2
        return await execute_ingestion(
            args, settings, IngestionSettings(), IngestionStore(database.pool)
        )


async def index_ask_stories(
    database: PostgresRepository, settings: IngestionSettings, limit: int
) -> int:
    if not settings.embedding_model or not 1 <= limit <= 500:
        logger.error("Configure a semantic embedding model and use a batch size from 1 to 500")
        return 2
    async with httpx.AsyncClient(timeout=30, trust_env=False) as client:
        embedder = CompatibleEmbedder(settings, client)
        async with database.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select payload from nxt.stories where status = 'published'
                  and ask_embedding_space is distinct from %s
                order by published_at desc, slug limit %s
            """,
                (embedder.space, limit),
            )
        for row in rows:
            story = Story.model_validate(row["payload"])
            try:
                embedding = await embedder.embed(story_text(story))
            except IngestFailure as error:
                logger.warning("Ask indexing paused on %s: %s", story.slug, error.code)
                return 1
            async with database.pool.connection() as conn:
                await conn.execute(
                    """
                    update nxt.stories set ask_embedding = %s::extensions.vector, ask_embedding_space = %s
                    where slug = %s and status = 'published'
                """,
                    (embedding.vector(), embedding.space, story.slug),
                )
    logger.info("Indexed %d published stories for Ask NXT", len(rows))
    return 0


async def execute_ingestion(
    args, settings: Settings, config: IngestionSettings, store: IngestionStore
) -> int:
    await store.sync_sources(config.sources)
    if args.command == "replay":
        run_id = await store.replay(args.job_id)
        if run_id is None:
            logger.error("Replay requires a dead job on an enabled source with no active run")
            return 1
        logger.info("Queued replay as ingestion run %s", run_id)
        return 0

    selected_source = getattr(args, "source", None)
    if selected_source and not any(
        source.id == selected_source and source.enabled for source in config.sources
    ):
        logger.error("The selected source is missing or disabled")
        return 2

    async with httpx.AsyncClient(timeout=15, trust_env=False) as client:
        http = PublisherHTTP(client, config.user_agent, store.reserve_request, store.cooldown)
        embedder = CompatibleEmbedder(config, client) if config.embedding_model else None
        async with open_workflow(settings, config, store, client, http) as workflow:
            if args.command in {"workflow-run", "workflow-decide"}:
                return await workflow_command(args, workflow)
            worker = IngestionWorker(
                store, config.sources, http, embedder=embedder, workflow=workflow
            )
            return await ingestion_ticks(args, store, worker, config.ingest_tick_seconds)


@asynccontextmanager
async def open_workflow(settings, ingestion, store, client, http):
    if settings.llm_provider == "extractive":
        yield None
        return
    config = IntelligenceSettings()
    models = build_models(settings, config, client)
    assert models is not None and settings.database_url is not None
    async with postgres_checkpoints(settings.database_url.get_secret_value()) as checkpoints:
        yield IntelligenceRunner(
            IntelligenceStore(store.pool),
            config,
            Research(config, ingestion.sources, http),
            models,
            checkpoints,
        )


async def workflow_command(args, workflow: IntelligenceRunner | None) -> int:
    if workflow is None:
        logger.error("Configure an editorial model provider to run the intelligence workflow")
        return 2
    try:
        if args.command == "workflow-run":
            run_id = await workflow.process(args.cluster_id)
            if run_id is None:
                logger.error("This cluster is unavailable for editorial processing")
                return 1
            logger.info("Workflow run %s", run_id)
        else:
            await workflow.decide(args.run_id, ReviewDecision(action=args.action))
            logger.info("Recorded editorial decision for workflow run %s", args.run_id)
    except ValueError as error:
        logger.error("%s", error)
        return 1
    except (WorkflowBusy, TimeoutError, DatabaseError, PoolTimeout):
        logger.error("The workflow is busy or temporarily unavailable")
        return 1
    return 0


async def ingestion_ticks(
    args, store: IngestionStore, worker: IngestionWorker, tick_seconds: int
) -> int:
    while True:
        try:
            due_only = args.command == "schedule" or not args.once
            runs = await store.schedule(source_id=args.source, due_only=due_only)
            processed = await worker.drain(args.source)
            if runs or processed or args.once:
                logger.info(
                    "Ingestion tick: %d runs queued, %d jobs processed", len(runs), processed
                )
            if args.once:
                async with store.pool.connection() as conn:
                    states = await select(
                        conn,
                        "select id, status from nxt.ingestion_runs where id = any(%s)",
                        (runs,),
                    )
                for state in states:
                    logger.info("Run %s: %s", state["id"], state["status"])
                return int(any(state["status"] in {"failed", "partial"} for state in states))
        except (DatabaseError, PoolTimeout):
            logger.warning("Ingestion could not reach the database or the migration is missing")
            if args.once:
                return 1
        await asyncio.sleep(tick_seconds)


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest and review source-linked NXT stories")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, help_text in [
        ("ingest", "Poll configured sources. Use --once for an on-demand run"),
        ("schedule", "Run sources when their persisted schedule is due"),
    ]:
        command = commands.add_parser(name, help=help_text)
        command.add_argument(
            "--once", action="store_true", help="Process currently available jobs and exit"
        )
        command.add_argument("--source", help="Limit the command to a source ID")
    commands.add_parser("replay", help="Queue a new run from a dead-letter job").add_argument(
        "job_id", type=int
    )
    commands.add_parser("review", help="Print private drafts and their evidence").add_argument(
        "slug", nargs="?"
    )
    commands.add_parser("publish", help="Publish one reviewed draft").add_argument("slug")
    commands.add_parser("workflow-run", help="Process or resume an article cluster").add_argument(
        "cluster_id", type=int
    )
    commands.add_parser("workflow-show", help="Inspect a private intelligence run").add_argument(
        "run_id", type=UUID
    )
    commands.add_parser("workflow-next", help="Print the next unprocessed eligible cluster ID")
    decision = commands.add_parser(
        "workflow-decide", help="Resolve an interrupted intelligence run"
    )
    decision.add_argument("run_id", type=UUID)
    decision.add_argument("action", choices=("withhold", "use_verified"))
    commands.add_parser("radar-candidates", help="List primary ingestion evidence for Radar review")
    commands.add_parser(
        "privacy-prune", help="Remove confirmed account deletion markers after 24 hours"
    )
    commands.add_parser(
        "ask-index", help="Embed published stories for Ask semantic retrieval"
    ).add_argument("--limit", type=int, default=100)
    for name, help_text in [
        ("radar-validate", "Validate an extracted Radar snapshot file"),
        ("radar-publish", "Publish a reviewed live Radar snapshot file"),
    ]:
        commands.add_parser(name, help=help_text).add_argument("snapshot", type=Path)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        result = runner.run(observed_run(parser.parse_args(), Settings()))
    raise SystemExit(result)


async def observed_run(args, settings):
    async with TraceExporter(settings, "nxt-worker").run():
        return await run(args, settings)


if __name__ == "__main__":
    main()
