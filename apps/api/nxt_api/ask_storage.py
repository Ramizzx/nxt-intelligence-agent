from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date, datetime
from uuid import UUID

from psycopg import AsyncConnection
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool
from pydantic import BaseModel, Field

from .models import AskResponse, Story
from .repository import select


class Turn(BaseModel):
    id: UUID
    question: str
    reply: AskResponse


class ConversationSummary(BaseModel):
    id: UUID
    title: str
    updated_at: datetime


class Conversation(ConversationSummary):
    turns: list[Turn] = Field(max_length=24)
    version: int


class AccountExport(BaseModel):
    version: int = 1
    account: UUID
    conversations: list[Conversation]
    bookmarks: list[str]


class AskStorage:
    def __init__(self, pool: AsyncConnectionPool):
        self.pool = pool

    @asynccontextmanager
    async def session(self, owner: UUID) -> AsyncIterator[AsyncConnection]:
        async with self.pool.connection() as conn, conn.transaction():
            await conn.execute("select set_config('nxt.ask_user', %s, true)", (str(owner),))
            yield conn

    @staticmethod
    async def lock_account(conn: AsyncConnection, owner: UUID) -> None:
        await conn.execute("select pg_advisory_xact_lock(hashtextextended(%s, 907))", (str(owner),))

    @staticmethod
    async def closing(conn: AsyncConnection, owner: UUID) -> bool:
        row = await conn.execute("select 1 from nxt.ask_account_erasure where owner = %s", (owner,))
        return bool(await row.fetchone())

    async def is_closing(self, owner: UUID) -> bool:
        async with self.session(owner) as conn:
            return await self.closing(conn, owner)

    async def export(self, owner: UUID) -> AccountExport:
        async with self.session(owner) as conn:
            await self.lock_account(conn, owner)
            rows = await select(
                conn,
                """
                select id, title, turns, version, updated_at from nxt.ask_conversations
                where owner = %s order by updated_at desc, id
            """,
                (owner,),
            )
            slugs = await select(
                conn, "select slug from nxt.ask_bookmarks where owner = %s order by slug", (owner,)
            )
        return AccountExport(
            account=owner,
            conversations=rows,
            bookmarks=[item["slug"] for item in slugs],
        )

    async def erase(self, owner: UUID) -> None:
        async with self.session(owner) as conn:
            await self.lock_account(conn, owner)
            await conn.execute(
                "insert into nxt.ask_account_erasure (owner) values (%s) on conflict do nothing",
                (owner,),
            )
            await conn.execute("delete from nxt.ask_conversations where owner = %s", (owner,))
            await conn.execute("delete from nxt.ask_bookmarks where owner = %s", (owner,))
            await conn.execute("delete from nxt.ask_request_budget where owner = %s", (owner,))

    async def confirm_erasure(self, owner: UUID) -> None:
        async with self.session(owner) as conn:
            await conn.execute(
                """
                update nxt.ask_account_erasure set confirmed_at = coalesce(confirmed_at, now())
                where owner = %s
            """,
                (owner,),
            )

    async def conversations(self, owner: UUID) -> list[ConversationSummary]:
        async with self.session(owner) as conn:
            rows = await select(
                conn,
                """
                select id, title, updated_at from nxt.ask_conversations
                where owner = %s order by updated_at desc, id limit 30
                """,
                (owner,),
            )
        return [ConversationSummary.model_validate(row) for row in rows]

    async def conversation(self, owner: UUID, thread: UUID) -> Conversation | None:
        async with self.session(owner) as conn:
            rows = await select(
                conn,
                """
                select id, title, turns, version, updated_at from nxt.ask_conversations
                where owner = %s and id = %s
                """,
                (owner, thread),
            )
        return Conversation.model_validate(rows[0]) if rows else None

    async def delete(self, owner: UUID, thread: UUID) -> bool:
        async with self.session(owner) as conn:
            cursor = await conn.execute(
                "delete from nxt.ask_conversations where owner = %s and id = %s", (owner, thread)
            )
            return cursor.rowcount == 1

    async def save(
        self, owner: UUID, thread: UUID, existing: Conversation | None, turn: Turn
    ) -> bool:
        async with self.session(owner) as conn:
            await self.lock_account(conn, owner)
            if await self.closing(conn, owner):
                return False
            if existing is None:
                cursor = await conn.execute(
                    """
                    insert into nxt.ask_conversations (owner, id, title, turns)
                    values (%s, %s, %s, %s) on conflict do nothing
                    """,
                    (owner, thread, turn.question[:100], Jsonb([turn.model_dump(mode="json")])),
                )
            else:
                turns = [item.model_dump(mode="json") for item in [*existing.turns, turn][-24:]]
                cursor = await conn.execute(
                    """
                    update nxt.ask_conversations
                    set turns = %s, version = version + 1, updated_at = now()
                    where owner = %s and id = %s and version = %s
                    """,
                    (Jsonb(turns), owner, thread, existing.version),
                )
            return cursor.rowcount == 1

    async def reserve(self, owner: UUID) -> bool:
        async with self.session(owner) as conn:
            await self.lock_account(conn, owner)
            if await self.closing(conn, owner):
                return False
            cursor = await conn.execute(
                """
                insert into nxt.ask_request_budget as budget (owner, reset_at, used)
                values (%s, now() + interval '1 minute', 1)
                on conflict (owner) do update
                set used = case when budget.reset_at <= now() then 1 else budget.used + 1 end,
                    reset_at = case when budget.reset_at <= now() then excluded.reset_at
                                    else budget.reset_at end
                where budget.reset_at <= now() or budget.used < 12
                """,
                (owner,),
            )
            return cursor.rowcount == 1

    async def replace_bookmarks(self, owner: UUID, slugs: list[str]) -> int | None:
        async with self.session(owner) as conn:
            # Serialize syncs for the same account, including an initially empty bookmark set.
            await self.lock_account(conn, owner)
            if await self.closing(conn, owner):
                return None
            await conn.execute("delete from nxt.ask_bookmarks where owner = %s", (owner,))
            inserted = await conn.execute(
                """
                insert into nxt.ask_bookmarks (owner, slug)
                select %s, slug from nxt.stories where status = 'published' and slug = any(%s)
                """,
                (owner, slugs),
            )
            return inserted.rowcount

    async def bookmarks(self, owner: UUID, limit: int = 50) -> list[Story]:
        async with self.session(owner) as conn:
            rows = await select(
                conn,
                """
                select s.payload from nxt.ask_bookmarks b join nxt.stories s on s.slug = b.slug
                where b.owner = %s and s.status = 'published'
                order by s.published_at desc, s.slug limit %s
                """,
                (owner, limit),
            )
        return [Story.model_validate(row["payload"]) for row in rows]


class AskIndex:
    def __init__(self, pool: AsyncConnectionPool):
        self.pool = pool

    async def search(
        self,
        query: str,
        vector: str | None,
        space: str | None,
        since: date,
        until: date,
        category: str | None,
        kind: str | None,
    ) -> list[dict]:
        filters = """
          s.status = 'published' and s.published_at between %s and %s
          and (%s::text is null or s.payload ->> 'category' = %s)
          and (%s::text is null or s.payload ->> 'kind' = %s)
        """
        params = (since, until, category, category, kind, kind)
        async with self.pool.connection() as conn:
            if not query:
                rows = await select(
                    conn,
                    f"""
                    select s.payload, null::int as lexical, null::int as vector, null::float as similarity
                    from nxt.stories s where {filters}
                    order by s.published_at desc, s.slug limit 50
                    """,
                    params,
                )
            else:
                vector_column = "ask_embedding" if space else "embedding"
                vector_scope = "and s.ask_embedding_space = %s" if space else ""
                rows = await select(
                    conn,
                    f"""
                    with lex as (
                      select s.slug, row_number() over (
                        order by ts_rank_cd(s.ask_document, q.value) desc, s.slug
                      ) as rank
                      from nxt.stories s cross join (
                        select websearch_to_tsquery('english', %s) as value
                      ) q
                      where {filters} and s.ask_document @@ q.value
                      order by rank limit 18
                    ), nearest as (
                      select s.slug, s.{vector_column} operator(extensions.<=>)
                        %s::extensions.vector as distance
                      from nxt.stories s
                      where {filters} and s.{vector_column} is not null {vector_scope}
                      order by distance limit 18
                    ), semantic as (
                      select slug, row_number() over (order by distance, slug) as rank,
                             1 - distance as similarity from nearest
                    )
                    select s.payload, lex.rank as lexical, semantic.rank as vector, semantic.similarity
                    from lex full join semantic using (slug)
                    join nxt.stories s on s.slug = coalesce(lex.slug, semantic.slug)
                    """,
                    (query, *params, vector, *params, *((space,) if space else ())),
                )
            urls = list({source["url"] for row in rows for source in row["payload"]["sources"]})
            ledger = await self._source_metadata(conn, urls)
            for row in rows:
                row["ledger"] = ledger
            return rows

    async def source_metadata(self, urls: list[str]) -> dict:
        async with self.pool.connection() as conn:
            return await self._source_metadata(conn, urls)

    async def by_url(self, url: str, since: date, until: date, kind: str | None) -> list[Story]:
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select payload from nxt.stories
                where status = 'published' and published_at between %s and %s
                  and (%s::text is null or payload ->> 'kind' = %s)
                  and (canonical_url = %s or payload -> 'sources' @> %s::jsonb)
                order by published_at desc, slug limit 3
            """,
                (since, until, kind, kind, url, Jsonb([{"url": url}])),
            )
        return [Story.model_validate(row["payload"]) for row in rows]

    @staticmethod
    async def _source_metadata(conn: AsyncConnection, urls: list[str]) -> dict:
        rows = await select(
            conn,
            """
            select distinct on (c.url) c.url, c.published_at::date as source_date,
                   s.is_primary, s.evidence_role
            from nxt.ingestion_citations c join nxt.ingestion_sources s on s.id = c.source_id
            where c.url = any(%s)
            order by c.url, s.is_primary desc, s.priority desc, s.id
            """,
            (urls,),
        )
        return {row["url"]: row for row in rows}
