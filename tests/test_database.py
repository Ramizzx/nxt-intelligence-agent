import asyncio
import os
from pathlib import Path
from uuid import uuid4

import psycopg
import pytest

from apps.api.nxt_api.repository import PostgresRepository, load_demo


def test_migration_draft_publication_and_vector_retrieval():
    dsn = os.environ.get("NXT_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set NXT_TEST_DATABASE_URL for a disposable pgvector database")
    with psycopg.connect(dsn, connect_timeout=5) as connection:
        present = connection.execute("select to_regclass('nxt.stories')").fetchone()[0]
        if not present:
            migration = next(Path("database/migrations").glob("*_story_catalog.sql"))
            connection.execute(migration.read_text(encoding="utf-8"))
        assert connection.execute(
            "select to_regclass('nxt.stories_published_embedding')"
        ).fetchone()[0]

    async def scenario():
        database = PostgresRepository(dsn)
        canonical = load_demo().stories[0]
        nonce = uuid4().hex[:12]
        unique_source = canonical.sources[0].model_copy(
            update={"url": f"{canonical.sources[0].url}?test={nonce}"}
        )
        story = canonical.model_copy(
            update={"slug": f"gpt-oss-{nonce}", "sources": [unique_source]}
        )
        excerpt = "Disposable test evidence for a sourced editorial draft with a local model."
        async with database.pool:
            try:
                assert await database.save_draft(story, excerpt)
                assert not await database.save_draft(story, excerpt)
                assert await database.get(story.slug) is None
                assert (await database.drafts(story.slug))[0][1] == excerpt
                assert await database.publish(story.slug)
                assert not await database.publish(story.slug)
                assert (await database.get(story.slug)).slug == story.slug
                assert story.slug in {
                    item.slug for item in await database.candidates("gpt-oss laptop", None)
                }
                assert story.slug in {item.slug for item in (await database.catalog()).stories}
            finally:
                async with database.pool.connection() as conn:
                    await conn.execute("delete from nxt.stories where slug = %s", (story.slug,))

    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        runner.run(scenario())
