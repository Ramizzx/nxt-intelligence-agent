import argparse
import asyncio
import json
import logging

import httpx
from psycopg import Error as DatabaseError
from psycopg_pool import PoolTimeout

from agents.editorial.ingest import editorial_graph
from apps.api.nxt_api.providers import get_provider
from apps.api.nxt_api.repository import PostgresRepository, load_demo, select
from apps.api.nxt_api.settings import Settings

from .ingestion.config import IngestionSettings
from .ingestion.embedding import CompatibleEmbedder
from .ingestion.http import PublisherHTTP
from .ingestion.service import IngestionWorker
from .ingestion.storage import IngestionStore

logger = logging.getLogger("nxt.worker")


async def run(args: argparse.Namespace, settings: Settings) -> int:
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
        if settings.feeds:
            logger.error("Move legacy NXT_FEEDS into NXT_SOURCES with a recorded source permission")
            return 2
        return await execute_ingestion(
            args, settings, IngestionSettings(), IngestionStore(database.pool)
        )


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

    if args.source and not any(
        source.id == args.source and source.enabled for source in config.sources
    ):
        logger.error("The selected source is missing or disabled")
        return 2

    provider = get_provider(settings)
    graph = editorial_graph(provider) if provider else None
    async with httpx.AsyncClient(timeout=15, trust_env=False) as client:
        http = PublisherHTTP(client, config.user_agent, store.reserve_request, store.cooldown)
        embedder = CompatibleEmbedder(config, client) if config.embedding_model else None
        worker = IngestionWorker(store, config.sources, http, embedder=embedder, draft_graph=graph)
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
            await asyncio.sleep(config.ingest_tick_seconds)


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
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        result = runner.run(run(parser.parse_args(), Settings()))
    raise SystemExit(result)


if __name__ == "__main__":
    main()
