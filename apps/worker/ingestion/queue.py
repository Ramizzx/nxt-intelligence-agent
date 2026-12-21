from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID, uuid4

from psycopg import AsyncConnection
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

from apps.api.nxt_api.repository import select

from .config import IngestionSource
from .http import IngestFailure

LEASE_SECONDS = 120
MAX_ATTEMPTS = 5


@dataclass(frozen=True)
class Job:
    id: int
    run_id: int
    source_id: str
    kind: str
    payload: dict
    attempts: int
    lease_token: UUID


def backoff(job: Job, minimum: float = 0) -> float:
    exponential = min(1800, 15 * 2 ** max(0, job.attempts - 1))
    jitter = ((job.id * 31 + job.attempts * 13) % 21) / 100
    return max(exponential * (1 + jitter), minimum)


class JobQueue:
    def __init__(self, pool: AsyncConnectionPool):
        self.pool = pool

    async def sync_sources(self, sources: list[IngestionSource]) -> None:
        async with self.pool.connection() as conn:
            for source in sorted(sources, key=lambda item: item.id):
                await conn.execute(
                    """
                    insert into nxt.ingestion_sources as old
                      (id, connector, publisher, enabled, is_primary, priority, interval_seconds,
                       endpoint, permission, evidence_role)
                    values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    on conflict (id) do update set connector = excluded.connector,
                      publisher = excluded.publisher, enabled = excluded.enabled,
                      is_primary = excluded.is_primary, priority = excluded.priority,
                      interval_seconds = excluded.interval_seconds, endpoint = excluded.endpoint,
                      permission = excluded.permission, evidence_role = excluded.evidence_role,
                      etag = case when old.endpoint = excluded.endpoint then old.etag end,
                      last_modified = case when old.endpoint = excluded.endpoint then old.last_modified end,
                      next_run_at = case when old.enabled and old.endpoint = excluded.endpoint
                                         then old.next_run_at else now() end
                    """,
                    (
                        source.id,
                        source.connector,
                        source.publisher,
                        source.enabled,
                        source.primary,
                        source.priority,
                        source.interval_seconds,
                        source.url,
                        Jsonb(source.permission.model_dump(mode="json"))
                        if source.permission
                        else None,
                        source.evidence_role,
                    ),
                )
            await conn.execute(
                "update nxt.ingestion_sources set enabled = false where enabled and not (id = any(%s))",
                ([source.id for source in sources],),
            )

    async def schedule(self, *, source_id: str | None = None, due_only: bool = True) -> list[int]:
        async with self.pool.connection() as conn:
            candidates = await select(
                conn,
                """
                select s.id, s.interval_seconds from nxt.ingestion_sources s where s.enabled
                  and (%s::text is null or s.id = %s)
                  and (not %s or s.next_run_at <= now())
                  and not exists (select 1 from nxt.ingestion_runs r
                                  where r.source_id = s.id and r.finished_at is null)
                order by s.next_run_at, s.id limit 80 for update of s skip locked
                """,
                (source_id, source_id, due_only),
            )
            created = []
            for row in candidates:
                run_id = await self._new_run(conn, row["id"], "scheduled" if due_only else "manual")
                if run_id is not None:
                    await self.add_job(conn, run_id, "fetch", "poll", {})
                    await conn.execute(
                        "update nxt.ingestion_sources set next_run_at = now() + %s where id = %s",
                        (timedelta(seconds=row["interval_seconds"]), row["id"]),
                    )
                    created.append(run_id)
            return created

    async def replay(self, original: int) -> int | None:
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select j.kind, j.job_key, j.payload, r.source_id
                from nxt.processing_jobs j join nxt.ingestion_runs r on j.run_id = r.id
                join nxt.ingestion_sources s on s.id = r.source_id
                where j.id = %s and j.state = 'dead' and s.enabled
                for update of s
                """,
                (original,),
            )
            if not rows:
                return None
            job = rows[0]
            run_id = await self._new_run(conn, job["source_id"], "replay")
            if run_id is not None:
                await self.add_job(
                    conn, run_id, job["kind"], job["job_key"], job["payload"], original
                )
            return run_id

    async def _new_run(self, conn, source_id: str, trigger: str) -> int | None:
        rows = await select(
            conn,
            """
            insert into nxt.ingestion_runs (source_id, trigger_kind) values (%s, %s)
            on conflict (source_id) where finished_at is null do nothing returning id
            """,
            (source_id, trigger),
        )
        return rows[0]["id"] if rows else None

    @staticmethod
    async def add_job(
        conn, run_id: int, kind: str, key: str, payload: dict, replay_of: int | None = None
    ) -> bool:
        cursor = await conn.execute(
            """
            insert into nxt.processing_jobs (run_id, kind, job_key, payload, replay_of)
            values (%s, %s, %s, %s, %s) on conflict (run_id, kind, job_key) do nothing
            """,
            (run_id, kind, key, Jsonb(payload), replay_of),
        )
        return cursor.rowcount == 1

    async def validators(self, source_id: str) -> tuple[str | None, str | None]:
        async with self.pool.connection() as conn:
            row = await conn.execute(
                "select etag, last_modified from nxt.ingestion_sources where id = %s",
                (source_id,),
            )
            return await row.fetchone() or (None, None)

    async def reserve_request(self, source_id: str, host: str, seconds: float) -> float:
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select greatest(0, extract(epoch from next_request_at - clock_timestamp())) as wait
                from nxt.ingestion_sources where id = %s and enabled for update
                """,
                (source_id,),
            )
            if not rows:
                raise IngestFailure("source_disabled", "Source access is disabled")
            await conn.execute(
                "insert into nxt.ingestion_host_budgets (host) values (%s) on conflict do nothing",
                (host,),
            )
            budget = await select(
                conn,
                """
                select greatest(0, extract(epoch from next_request_at - clock_timestamp())) as wait
                from nxt.ingestion_host_budgets where host = %s for update
                """,
                (host,),
            )
            wait = max(float(rows[0]["wait"]), float(budget[0]["wait"]))
            if wait == 0:
                reserved = timedelta(seconds=seconds)
                await conn.execute(
                    """
                    update nxt.ingestion_sources set next_request_at = clock_timestamp() + %s where id = %s
                    """,
                    (reserved, source_id),
                )
                await conn.execute(
                    """
                    update nxt.ingestion_host_budgets set next_request_at = clock_timestamp() + %s where host = %s
                    """,
                    (reserved, host),
                )
            return wait

    async def cooldown(self, source_id: str, host: str, seconds: float) -> None:
        async with self.pool.connection() as conn:
            duration = timedelta(seconds=seconds)
            await conn.execute(
                """
                update nxt.ingestion_sources
                  set next_request_at = greatest(next_request_at, clock_timestamp() + %s),
                      next_run_at = greatest(next_run_at, clock_timestamp() + %s)
                  where id = %s
                """,
                (duration, duration, source_id),
            )
            await conn.execute(
                """
                insert into nxt.ingestion_host_budgets as budget (host, next_request_at)
                values (%s, clock_timestamp() + %s)
                on conflict (host) do update set next_request_at =
                  greatest(budget.next_request_at, excluded.next_request_at)
                """,
                (host, duration),
            )

    async def claim(self, *, source_id: str | None = None) -> Job | None:
        token = uuid4()
        async with self.pool.connection() as conn:
            expired = await select(
                conn,
                """
                select j.id, j.run_id, r.source_id, j.kind, j.payload, j.attempts, j.lease_token
                from nxt.processing_jobs j join nxt.ingestion_runs r on j.run_id = r.id
                where j.state = 'running' and j.lease_until <= clock_timestamp()
                order by j.lease_until, j.id limit 1 for update of j skip locked
                """,
            )
            if expired:
                lost = Job(**expired[0])
                await self._lock_run(conn, lost.run_id)
                await self._record_failure(
                    conn,
                    lost,
                    IngestFailure("lease_expired", "A worker lease expired", retry=True),
                )
            jobs = await select(
                conn,
                """
                with picked as (
                  select j.id, r.source_id
                  from nxt.processing_jobs j join nxt.ingestion_runs r on j.run_id = r.id
                  where j.state in ('queued', 'retry') and j.available_at <= clock_timestamp()
                    and (%s::text is null or r.source_id = %s)
                  order by (j.kind = 'draft'), j.available_at, j.id
                  limit 1 for update of j skip locked
                )
                update nxt.processing_jobs j set state = 'running', attempts = attempts + 1,
                  lease_token = %s, lease_until = clock_timestamp() + %s
                from picked where j.id = picked.id
                returning j.id, j.run_id, picked.source_id, j.kind, j.payload, j.attempts, j.lease_token
                """,
                (source_id, source_id, token, timedelta(seconds=LEASE_SECONDS)),
            )
            if not jobs:
                return None
            job = Job(**jobs[0])
            await conn.execute(
                """
                update nxt.ingestion_runs set status = 'running', started_at = coalesce(started_at, now())
                where id = %s and status = 'queued'
                """,
                (job.run_id,),
            )
            return job

    async def renew(self, job: Job) -> bool:
        async with self.pool.connection() as conn:
            cursor = await conn.execute(
                """
                update nxt.processing_jobs set lease_until = clock_timestamp() + %s
                where id = %s and state = 'running' and lease_token = %s
                  and lease_until > clock_timestamp()
                """,
                (timedelta(seconds=LEASE_SECONDS), job.id, job.lease_token),
            )
            return cursor.rowcount == 1

    @staticmethod
    async def _lock_run(conn, run_id):
        await conn.execute("select id from nxt.ingestion_runs where id = %s for update", (run_id,))

    @asynccontextmanager
    async def finishing(self, job: Job) -> AsyncIterator[AsyncConnection | None]:
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select id from nxt.processing_jobs where id = %s and state = 'running'
                and lease_token = %s and lease_until > clock_timestamp() for update
                """,
                (job.id, job.lease_token),
            )
            if not rows:
                yield None
                return
            await self._lock_run(conn, job.run_id)
            yield conn

    async def fail(self, job: Job, error: IngestFailure) -> None:
        async with self.finishing(job) as conn:
            if conn is not None:
                await self._record_failure(conn, job, error)

    async def _record_failure(self, conn, job: Job, error: IngestFailure):
        dead = not error.retry or job.attempts >= MAX_ATTEMPTS
        await conn.execute(
            """
            insert into nxt.ingestion_errors (job_id, attempt, code, detail, dead)
            values (%s, %s, %s, %s, %s)
            """,
            (job.id, job.attempts, error.code, str(error)[:300], dead),
        )
        await conn.execute(
            """
            update nxt.processing_jobs set state = %s, lease_token = null, lease_until = null,
              finished_at = case when %s then now() end, available_at = now() + %s
            where id = %s
            """,
            (
                "dead" if dead else "retry",
                dead,
                timedelta(seconds=backoff(job, error.retry_after)),
                job.id,
            ),
        )
        await self.finish_run(conn, job.run_id)

    async def success(self, conn, job: Job) -> None:
        await conn.execute(
            """
            update nxt.processing_jobs set state = 'succeeded', payload = '{}'::jsonb,
              lease_until = null, lease_token = null, finished_at = now() where id = %s
            """,
            (job.id,),
        )
        await self.finish_run(conn, job.run_id)

    @staticmethod
    async def finish_run(conn, run_id: int) -> None:
        await conn.execute(
            """
            update nxt.ingestion_runs r
            set status = case
                when exists (select 1 from nxt.processing_jobs j
                             where j.run_id = r.id and j.state = 'dead' and j.kind = 'fetch') then 'failed'
                when exists (select 1 from nxt.processing_jobs j
                             where j.run_id = r.id and j.state = 'dead') then 'partial'
                else 'completed'
              end,
              finished_at = now()
            where r.id = %s and r.finished_at is null
              and not exists (select 1 from nxt.processing_jobs j
                              where j.run_id = r.id and j.state in ('queued', 'running', 'retry'))
            """,
            (run_id,),
        )
