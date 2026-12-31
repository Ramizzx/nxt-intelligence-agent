from datetime import UTC, datetime
from functools import cache
from pathlib import Path
from typing import Protocol

from psycopg import AsyncConnection
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

from agents.verification.relevance import story_text, terms, vector_for

from .models import Catalog, Story

DEMO_PATH = Path(__file__).resolve().parents[3] / "packages/schemas/demo/catalog.json"
CATALOG_LIMIT = 120


class Repository(Protocol):
    async def catalog(self) -> Catalog: ...
    async def get(self, slug: str) -> Story | None: ...
    async def candidates(self, question: str, context_slug: str | None) -> list[Story]: ...
    async def ping(self) -> None: ...


@cache
def load_demo() -> Catalog:
    return Catalog.model_validate_json(DEMO_PATH.read_text(encoding="utf-8"))


class DemoRepository:
    async def catalog(self) -> Catalog:
        return load_demo()

    async def get(self, slug: str) -> Story | None:
        return next((story for story in load_demo().stories if story.slug == slug), None)

    async def candidates(self, question: str, context_slug: str | None) -> list[Story]:
        return load_demo().stories

    async def ping(self) -> None:
        load_demo()


async def select(conn: AsyncConnection, sql: str, params=()) -> list[dict]:
    async with conn.cursor(row_factory=dict_row) as cursor:
        await cursor.execute(sql, params)
        return await cursor.fetchall()


async def insert_draft(conn: AsyncConnection, story: Story, excerpt: str) -> bool:
    cursor = await conn.execute(
        """
        insert into nxt.stories (slug, canonical_url, published_at, payload, excerpt, embedding)
        values (%s, %s, %s, %s, %s, %s::extensions.vector) on conflict do nothing
        """,
        (
            story.slug,
            story.sources[0].url,
            story.published_at,
            Jsonb(story.model_dump(mode="json")),
            excerpt,
            vector_for(story_text(story)),
        ),
    )
    return cursor.rowcount == 1


class PostgresRepository:
    def __init__(self, dsn: str, *, max_size: int = 5):
        self.pool = AsyncConnectionPool(
            dsn,
            open=False,
            min_size=1,
            max_size=max_size,
            timeout=8,
            kwargs={"connect_timeout": 5, "prepare_threshold": None},
        )

    async def ping(self) -> None:
        async with self.pool.connection() as conn:
            await conn.execute("select 1 from nxt.stories where status = 'published' limit 1")

    async def catalog(self) -> Catalog:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                """
                select payload, released_at from nxt.stories
                where status = 'published' order by published_at desc, slug limit %s
                """,
                (CATALOG_LIMIT,),
            )
            rows = await cursor.fetchall()
        stories = [Story.model_validate(payload) for payload, _ in rows]
        now = datetime.now(UTC)
        primary = sorted(
            stories,
            key=lambda story: (
                (now.date() - story.published_at).days >= 7,
                -(story.editorial_score or 0),
                story.category not in ("AI", "Technology"),
                -story.published_at.toordinal(),
                story.slug,
            ),
        )
        feature = primary[0].slug if primary else None
        return Catalog(
            mode="live",
            date=now.date(),
            updated_at=max((released for _, released in rows), default=None),
            feature=feature,
            essentials=[story.slug for story in primary[1:24]],
            emerging=[story.slug for story in stories if story.kind == "Research"][:3],
            stories=stories,
        )

    async def get(self, slug: str) -> Story | None:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                "select payload from nxt.stories where status = 'published' and slug = %s", (slug,)
            )
            row = await cursor.fetchone()
        return Story.model_validate(row[0]) if row else None

    async def candidates(self, question: str, context_slug: str | None) -> list[Story]:
        results = []
        if terms(question):
            async with self.pool.connection() as conn:
                cursor = await conn.execute(
                    """
                    select payload from nxt.stories where status = 'published'
                    order by embedding operator(extensions.<=>) %s::extensions.vector limit 12
                    """,
                    (vector_for(question),),
                )
                results = [Story.model_validate(row[0]) for row in await cursor.fetchall()]
        if context_slug and all(story.slug != context_slug for story in results):
            context = await self.get(context_slug)
            if context:
                results.append(context)
        return results

    async def has_source(self, canonical_url: str) -> bool:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                "select 1 from nxt.stories where canonical_url = %s", (canonical_url,)
            )
            return await cursor.fetchone() is not None

    async def save_draft(self, story: Story, excerpt: str) -> bool:
        async with self.pool.connection() as conn:
            return await insert_draft(conn, story, excerpt)

    async def drafts(self, slug: str | None) -> list[tuple[dict, str]]:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                """
                select payload, excerpt from nxt.stories where status = 'draft'
                and (%s::text is null or slug = %s) order by ingested_at desc limit 30
                """,
                (slug, slug),
            )
            return await cursor.fetchall()

    async def publish(self, slug: str) -> bool:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                """
                update nxt.stories st set status = 'published', released_at = now()
                where st.slug = %s and st.status = 'draft' and (
                  st.intelligence_run_id is null or exists (
                    select 1 from nxt.intelligence_runs r
                    where r.id = st.intelligence_run_id and r.status = 'ready' and r.expires_at > now()
                      and not exists (
                        select 1 from nxt.intelligence_runs newer where newer.cluster_id = r.cluster_id
                          and (newer.created_at, newer.id) > (r.created_at, r.id)
                      )
                      and not exists (
                        select 1 from nxt.articles a where a.cluster_id = r.cluster_id
                          and a.model_allowed and a.duplicate_of is null and a.created_at > r.created_at
                      )
                      and not exists (
                        select 1 from jsonb_array_elements(r.snapshot -> 'ledger') as item
                        where item ->> 'status' = 'retrieved' and not exists (
                          select 1 from nxt.ingestion_sources s where s.id = item ->> 'source_id'
                            and s.enabled and s.is_primary = (item ->> 'primary')::boolean
                            and s.permission ->> 'allow_model_processing' = 'true'
                            and s.permission ->> 'content' in ('excerpt', 'article_excerpt')
                            and (s.permission ->> 'max_excerpt_chars')::int >= length(item ->> 'excerpt')
                        )
                      )
                  )
                )
                """,
                (slug,),
            )
        return cursor.rowcount == 1
