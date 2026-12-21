from datetime import UTC, datetime, timedelta
from secrets import compare_digest
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg_pool import AsyncConnectionPool
from pydantic import BaseModel

from .repository import select
from .settings import Settings

bearer = HTTPBearer(auto_error=False)
WINDOW_DAYS = 7


class Totals(BaseModel):
    sources_enabled: int
    collected: int
    duplicates: int
    rejected: int
    failures: int
    retry_attempts: int


class SourceHealth(BaseModel):
    id: str
    publisher: str
    connector: str
    enabled: bool
    is_primary: bool
    next_run_at: datetime
    last_success_at: datetime | None
    health: Literal["disabled", "pending", "healthy", "running", "degraded", "stale"]


class RunInfo(BaseModel):
    id: int
    source_id: str
    trigger_kind: Literal["manual", "scheduled", "replay"]
    status: Literal["queued", "running", "completed", "partial", "failed"]
    queued_at: datetime
    finished_at: datetime | None
    discovered: int
    collected: int
    duplicates: int
    rejected: int


class FailureInfo(BaseModel):
    job_id: int
    run_id: int
    source_id: str
    kind: Literal["fetch", "article", "draft"]
    attempt: int
    code: str
    detail: str
    recorded_at: datetime
    dead: bool


class IngestionOverview(BaseModel):
    window_days: int
    generated_at: datetime
    totals: Totals
    sources: list[SourceHealth]
    runs: list[RunInfo]
    errors: list[FailureInfo]


def state(row: dict, now: datetime) -> str:
    if not row["enabled"]:
        return "disabled"
    if row["latest_status"] == "running":
        return "running"
    if row["last_finished_status"] in {"failed", "partial"}:
        return "degraded"
    if now > row["next_run_at"] + timedelta(seconds=row["interval_seconds"]):
        return "stale"
    return "healthy" if row["last_success_at"] else "pending"


async def load_overview(pool: AsyncConnectionPool) -> IngestionOverview:
    now = datetime.now(UTC)
    cutoff = now - timedelta(days=WINDOW_DAYS)
    async with pool.connection() as conn:
        await conn.execute("set transaction isolation level repeatable read read only")
        totals = (
            await select(
                conn,
                """
            select (select count(*) from nxt.ingestion_sources where enabled) as sources_enabled,
              coalesce(sum(collected), 0) as collected, coalesce(sum(duplicates), 0) as duplicates,
              coalesce(sum(rejected), 0) as rejected,
              (select count(*) from nxt.ingestion_errors where dead and recorded_at >= %s) as failures,
              (select count(*) from nxt.ingestion_errors where not dead and recorded_at >= %s) as retry_attempts
            from nxt.ingestion_runs where queued_at >= %s
            """,
                (cutoff, cutoff, cutoff),
            )
        )[0]
        sources = await select(
            conn,
            """
            select s.id, s.publisher, s.connector, s.enabled, s.is_primary, s.next_run_at,
              s.interval_seconds, s.last_success_at, latest.status as latest_status,
              finished.status as last_finished_status
            from nxt.ingestion_sources s
            left join lateral (
              select status from nxt.ingestion_runs where source_id = s.id
              order by queued_at desc, id desc limit 1
            ) as latest on true
            left join lateral (
              select status from nxt.ingestion_runs where source_id = s.id and finished_at is not null
              order by queued_at desc, id desc limit 1
            ) as finished on true
            order by s.enabled desc, s.publisher, s.id
            """,
        )
        runs = await select(
            conn,
            """
            select id, source_id, trigger_kind, status, queued_at, finished_at,
              discovered, collected, duplicates, rejected
            from nxt.ingestion_runs order by queued_at desc, id desc limit 20
            """,
        )
        errors = await select(
            conn,
            """
            select e.job_id, j.run_id, r.source_id, j.kind, e.attempt, e.code, e.detail, e.recorded_at, e.dead
            from nxt.ingestion_errors e join nxt.processing_jobs j on j.id = e.job_id
              join nxt.ingestion_runs r on j.run_id = r.id
            order by e.recorded_at desc, e.id desc limit 20
            """,
        )
    return IngestionOverview.model_validate(
        {
            "window_days": WINDOW_DAYS,
            "generated_at": now,
            "totals": totals,
            "sources": [{**row, "health": state(row, now)} for row in sources],
            "runs": runs,
            "errors": errors,
        }
    )


def require_operator(
    settings: Settings,
    pool: AsyncConnectionPool | None,
    credentials: HTTPAuthorizationCredentials | None,
    response: Response,
) -> AsyncConnectionPool:
    if pool is None or settings.ingest_admin_token is None:
        raise HTTPException(
            status_code=404,
            detail="Operator access is not configured",
            headers={"Cache-Control": "no-store"},
        )
    expected = settings.ingest_admin_token.get_secret_value().encode()
    if credentials is None or not compare_digest(credentials.credentials.encode(), expected):
        raise HTTPException(
            status_code=401,
            detail="Invalid operator credentials",
            headers={"WWW-Authenticate": "Bearer", "Cache-Control": "no-store"},
        )
    response.headers["Cache-Control"] = "no-store"
    return pool


def ingestion_admin_router(settings: Settings, pool: AsyncConnectionPool | None) -> APIRouter:
    router = APIRouter(prefix="/v1/admin", tags=["Ingestion administration"])

    @router.get(
        "/ingestion", summary="Read the private ingestion dashboard", responses={401: {}, 404: {}}
    )
    async def status(
        response: Response,
        credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    ) -> IngestionOverview:
        return await load_overview(require_operator(settings, pool, credentials, response))

    return router
