import argparse
import asyncio
import json
import logging

import httpx
from pydantic import ValidationError

from agents.discovery.feeds import fetch_feed
from agents.editorial.ingest import editorial_graph
from apps.api.nxt_api.providers import ProviderError, get_provider
from apps.api.nxt_api.repository import PostgresRepository, load_demo
from apps.api.nxt_api.settings import Settings

logger = logging.getLogger("nxt.worker")


async def ingest_cycle(database, feeds, graph, client) -> int:
    inserted = 0
    for feed in feeds:
        try:
            candidates = await fetch_feed(client, feed)
        except (httpx.HTTPError, ValueError):
            logger.warning("Failed to read feed from %s", feed.publisher)
            continue
        for candidate in candidates:
            if await database.has_source(candidate.source.url):
                continue
            try:
                result = await graph.ainvoke({"candidate": candidate})
            except (ProviderError, ValidationError):
                logger.warning("Could not draft %s", candidate.slug)
                continue
            if story := result.get("story"):
                inserted += await database.save_draft(story, candidate.excerpt)
    return inserted


async def run(args: argparse.Namespace, settings: Settings) -> int:
    if settings.mode == "demo":
        if args.command != "ingest":
            logger.error("Draft review and publishing require live mode")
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

        provider = get_provider(settings)
        if not provider or not settings.feeds:
            logger.error(
                "Live ingestion requires configured feeds and an OpenAI-compatible provider"
            )
            return 2
        graph = editorial_graph(provider)
        async with httpx.AsyncClient(
            timeout=15, headers={"User-Agent": "NXT-Intelligence/0.1"}
        ) as client:
            while True:
                inserted = await ingest_cycle(database, settings.feeds, graph, client)
                logger.info("Ingestion complete: %d new drafts", inserted)
                if args.once:
                    return 0
                await asyncio.sleep(settings.ingest_interval_seconds)


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest and review source-linked NXT stories")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("ingest", help="Poll feeds and create private drafts").add_argument(
        "--once", action="store_true"
    )
    commands.add_parser("review", help="Print private drafts and their evidence").add_argument(
        "slug", nargs="?"
    )
    commands.add_parser("publish", help="Publish one reviewed draft").add_argument("slug")
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        result = runner.run(run(parser.parse_args(), Settings()))
    raise SystemExit(result)


if __name__ == "__main__":
    main()
