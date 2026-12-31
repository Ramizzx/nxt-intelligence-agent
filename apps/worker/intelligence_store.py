from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

from agents.intelligence.schemas import Candidate, LedgerEntry, WorkflowState
from agents.intelligence.verification import MUTABLE
from agents.verification.relevance import story_text, vector_for
from apps.api.nxt_api.models import Story
from apps.api.nxt_api.repository import select


@asynccontextmanager
async def postgres_checkpoints(dsn: str) -> AsyncIterator[AsyncPostgresSaver]:
    async def configure(conn):
        await conn.execute("set search_path to nxt_checkpoints, pg_catalog")

    async with AsyncConnectionPool(
        dsn,
        open=False,
        min_size=0,
        max_size=2,
        timeout=8,
        configure=configure,
        kwargs={
            "autocommit": True,
            "prepare_threshold": None,
            "connect_timeout": 5,
            "row_factory": dict_row,
        },
    ) as pool:
        yield AsyncPostgresSaver(pool, serde=JsonPlusSerializer(allowed_msgpack_modules=[]))


class WorkflowBusy(RuntimeError):
    pass


class IntelligenceStore:
    def __init__(self, pool: AsyncConnectionPool):
        self.pool = pool

    @asynccontextmanager
    async def lease(self, cluster_id: int, timeout: float):
        token = uuid4()
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                insert into nxt.intelligence_leases as l (cluster_id, token, expires_at)
                values (%s, %s, now() + %s) on conflict (cluster_id) do update
                set token = excluded.token, expires_at = excluded.expires_at
                where l.expires_at < now() returning token
                """,
                (cluster_id, token, timedelta(seconds=timeout + 30)),
            )
        if not rows:
            raise WorkflowBusy("An intelligence run already holds this cluster")
        try:
            yield
        finally:
            async with self.pool.connection() as conn:
                await conn.execute(
                    "delete from nxt.intelligence_leases where cluster_id = %s and token = %s",
                    (cluster_id, token),
                )

    async def inputs(
        self, cluster_id: int, limit: int
    ) -> tuple[Candidate | None, list[LedgerEntry]]:
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select c.id as cluster_id, a.title, a.category, a.kind, a.language, a.published_at,
                  c.created_at as first_seen_at, s.is_primary as primary, s.priority, a.canonical_url,
                  (select count(*) from nxt.articles where cluster_id = c.id and duplicate_of is null) as coverage
                from nxt.story_clusters c join nxt.articles a on a.id = c.lead_article_id
                join nxt.ingestion_sources s on s.id = a.source_id
                where c.id = %s and s.enabled and not exists (
                  select 1 from nxt.stories st
                  where (st.slug = 'event-' || c.id::text or st.canonical_url = a.canonical_url)
                    and (st.status = 'published' or st.intelligence_run_id is null)
                )
                """,
                (cluster_id,),
            )
            if not rows:
                return None, []
            candidate = Candidate.model_validate(rows[0])
            entries = await select(
                conn,
                """
                select '' as id, a.source_id, a.canonical_url as url, a.title, a.publisher, a.author,
                  coalesce(s.evidence_role, case when s.is_primary then 'primary'
                                               else 'independent_reporting' end) as role,
                  s.is_primary as primary, s.priority, a.published_at, a.created_at as retrieved_at,
                  case when a.model_allowed and s.permission ->> 'allow_model_processing' = 'true'
                         and s.permission ->> 'content' in ('excerpt', 'article_excerpt')
                    then left(a.excerpt, (s.permission ->> 'max_excerpt_chars')::int) else '' end as excerpt
                from nxt.articles a join nxt.ingestion_sources s on s.id = a.source_id
                where a.cluster_id = %s and s.enabled
                  and (a.duplicate_of is null or a.canonical_url = %s)
                order by (a.canonical_url = %s) desc, s.is_primary desc, s.priority desc, a.id
                limit %s
                """,
                (cluster_id, candidate.canonical_url, candidate.canonical_url, limit),
            )
        return candidate, [
            LedgerEntry(**row, status="retrieved" if len(row["excerpt"]) >= 40 else "metadata_only")
            for row in entries
        ]

    async def next_unprocessed_cluster(self) -> int | None:
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select c.id from nxt.story_clusters c
                join nxt.articles a on a.id = c.lead_article_id
                join nxt.ingestion_sources s on s.id = a.source_id
                where s.enabled and a.model_allowed and length(a.excerpt) >= 40
                  and s.permission ->> 'allow_model_processing' = 'true'
                  and s.permission ->> 'content' in ('excerpt', 'article_excerpt')
                  and not exists (select 1 from nxt.intelligence_runs r where r.cluster_id = c.id)
                  and not exists (select 1 from nxt.stories st where st.canonical_url = a.canonical_url)
                order by a.published_at desc, c.id desc limit 1
                """,
            )
        return rows[0]["id"] if rows else None

    async def latest(self, cluster_id: int) -> dict | None:
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select * from nxt.intelligence_runs where cluster_id = %s
                order by created_at desc, id desc limit 1
                """,
                (cluster_id,),
            )
        return rows[0] if rows else None

    async def get(self, run_id: UUID) -> dict | None:
        async with self.pool.connection() as conn:
            rows = await select(
                conn, "select * from nxt.intelligence_runs where id = %s", (run_id,)
            )
        return rows[0] if rows else None

    async def create(self, candidate: Candidate, signature: str, expires_at: datetime) -> UUID:
        run_id = uuid4()
        async with self.pool.connection() as conn:
            await conn.execute(
                """
                update nxt.intelligence_runs set status = 'withheld', reason = 'superseded', updated_at = now()
                where cluster_id = %s and status in ('running', 'review')
                """,
                (candidate.cluster_id,),
            )
            await conn.execute(
                """
                insert into nxt.intelligence_runs (id, cluster_id, fingerprint, candidate_title, expires_at)
                values (%s, %s, %s, %s, %s)
                """,
                (run_id, candidate.cluster_id, signature, candidate.title, expires_at),
            )
        return run_id

    async def project(self, run_id: UUID, state: WorkflowState, mutable_days: int) -> None:
        status = state.get("status", "running")
        snapshot = {
            key: state[key]
            for key in (
                "ledger",
                "claims",
                "rank",
                "traces",
                "usage",
                "issues",
                "attempt",
                "fetches",
                "decision",
                "story",
            )
            if key in state
        }
        draft = state.get("story")
        story = Story.model_validate(draft) if status == "ready" and draft else None
        deadline = None
        if story:
            used = {claim.id for claim in story.evidence.claims} if story.evidence else set()
            source_ids = {
                quote["source_id"]
                for claim in state["claims"]
                if claim["id"] in used and claim["kind"] in MUTABLE
                for quote in claim["evidence"]
            }
            deadline = min(
                (
                    datetime.fromisoformat(item["published_at"]) + timedelta(days=mutable_days)
                    for item in state["ledger"]
                    if item["id"] in source_ids
                ),
                default=None,
            )
        async with self.pool.connection() as conn:
            await conn.execute(
                """
                update nxt.intelligence_runs set status = %s, reason = %s, snapshot = %s,
                  updated_at = now(), expires_at = least(expires_at, coalesce(%s, expires_at))
                where id = %s
                """,
                (status, state.get("reason", ""), Jsonb(snapshot), deadline, run_id),
            )
            if story:
                await self._save_verified_draft(conn, run_id, story, state)

    @staticmethod
    async def _save_verified_draft(conn, run_id: UUID, story: Story, state: WorkflowState) -> None:
        urls = {url for claim in story.evidence.claims for url in claim.source_urls}
        excerpt = "\n\n".join(
            entry["excerpt"] for entry in state["ledger"] if entry["url"] in urls
        )[:6000]
        if len(excerpt) < 40:
            return
        payload = Jsonb(story.model_dump(mode="json"))
        embedding = vector_for(story_text(story))
        inserted = await conn.execute(
            """
            insert into nxt.stories (slug, canonical_url, published_at, payload, excerpt, embedding, intelligence_run_id)
            values (%s, %s, %s, %s, %s, %s::extensions.vector, %s) on conflict do nothing
            """,
            (
                story.slug,
                story.sources[0].url,
                story.published_at,
                payload,
                excerpt,
                embedding,
                run_id,
            ),
        )
        if not inserted.rowcount:
            await conn.execute(
                """
                update nxt.stories s set canonical_url = %s, published_at = %s, payload = %s,
                    excerpt = %s, embedding = %s::extensions.vector, intelligence_run_id = %s
                where s.slug = %s and s.status = 'draft' and s.intelligence_run_id is not null
                  and s.intelligence_run_id <> %s and not exists (
                    select 1 from nxt.stories other where other.slug <> s.slug and other.canonical_url = %s
                  )
                """,
                (
                    story.sources[0].url,
                    story.published_at,
                    payload,
                    excerpt,
                    embedding,
                    run_id,
                    story.slug,
                    run_id,
                    story.sources[0].url,
                ),
            )

    async def cached(self, run_id: UUID) -> None:
        async with self.pool.connection() as conn:
            await conn.execute(
                "update nxt.intelligence_runs set cache_hits = cache_hits + 1 where id = %s",
                (run_id,),
            )

    async def timeout(self, run_id: UUID) -> None:
        async with self.pool.connection() as conn:
            await conn.execute(
                "update nxt.intelligence_runs set reason = 'workflow_timeout', updated_at = %s where id = %s and status = 'running'",
                (datetime.now(UTC), run_id),
            )
