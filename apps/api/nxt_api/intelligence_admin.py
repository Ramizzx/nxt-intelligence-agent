from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials
from psycopg_pool import AsyncConnectionPool
from pydantic import BaseModel, Field

from agents.intelligence.schemas import (
    LedgerEntry,
    ModelUsage,
    Rank,
    Trace,
    VerifiedClaim,
    WorkflowStatus,
)

from .ingestion_admin import bearer, require_operator
from .repository import select
from .settings import Settings


class WorkflowRun(BaseModel):
    id: UUID
    cluster_id: int
    candidate_title: str
    status: WorkflowStatus
    reason: str
    cache_hits: int
    created_at: datetime
    updated_at: datetime
    expires_at: datetime
    score: float | None


class WorkflowDetails(WorkflowRun):
    ledger: list[LedgerEntry] = Field(default_factory=list)
    claims: list[VerifiedClaim] = Field(default_factory=list)
    rank: Rank | None = None
    traces: list[Trace] = Field(default_factory=list)
    usage: list[ModelUsage] = Field(default_factory=list)
    issues: list[str] = Field(default_factory=list)
    fetches: int = 0
    attempt: int = 0
    decision: str | None = None


class WorkflowOverview(BaseModel):
    runs: list[WorkflowRun]
    usage: "UsageOverview"


class UsageOverview(BaseModel):
    days: int = 7
    runs: int
    ready: int
    cache_hits: int
    attempts: int
    fallback_attempts: int
    failed_attempts: int
    quality_retries: int
    reported_input_tokens: int
    reported_output_tokens: int
    priced_attempts: int
    estimated_usd: float | None
    fully_priced_ready: int
    estimated_usd_per_ready_story: float | None


async def load_usage(conn) -> UsageOverview:
    (totals,) = await select(
        conn,
        """
        with recent as (
          select id, status, cache_hits, snapshot from nxt.intelligence_runs
          where created_at >= now() - interval '7 days'
        ), attempts as (
          select status,
            count(attempt) as calls,
            count(*) filter (where attempt ->> 'provider' = 'fallback') as fallback,
            count(*) filter (where attempt ->> 'outcome' <> 'ok') as failures,
            sum((attempt ->> 'input_tokens')::bigint) as input_tokens,
            sum((attempt ->> 'output_tokens')::bigint) as output_tokens,
            count(attempt ->> 'estimated_usd') as priced,
            sum((attempt ->> 'estimated_usd')::double precision) as usd
          from recent left join lateral jsonb_array_elements(coalesce(snapshot -> 'usage','[]'::jsonb)) attempt on true
          group by id, status
        ), usage_totals as (
          select coalesce(sum(calls),0) as attempts, coalesce(sum(fallback),0) as fallback_attempts,
            coalesce(sum(failures),0) as failed_attempts, coalesce(sum(input_tokens),0) as reported_input_tokens,
            coalesce(sum(output_tokens),0) as reported_output_tokens, coalesce(sum(priced),0) as priced_attempts,
            sum(usd) as estimated_usd,
            count(*) filter (where status = 'ready' and calls > 0 and calls = priced) as fully_priced_ready,
            avg(usd) filter (where status = 'ready' and calls > 0 and calls = priced) as estimated_usd_per_ready_story
          from attempts
        )
        select usage_totals.*, (select count(*) from recent) as runs,
          (select count(*) from recent where status = 'ready') as ready,
          (select coalesce(sum(cache_hits),0) from recent) as cache_hits,
          (select count(*) from recent cross join lateral
            jsonb_array_elements(coalesce(snapshot -> 'traces','[]'::jsonb)) stage
            where stage ->> 'outcome' = 'retry') as quality_retries
        from usage_totals
    """,
    )
    return UsageOverview.model_validate(totals)


RUN_COLUMNS = """
    id, cluster_id, candidate_title, status, reason, cache_hits, created_at, updated_at,
      expires_at, (snapshot -> 'rank' ->> 'score')::double precision as score
"""


def intelligence_admin_router(settings: Settings, pool: AsyncConnectionPool | None) -> APIRouter:
    router = APIRouter(prefix="/v1/admin/intelligence", tags=["Intelligence administration"])
    credential = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]

    @router.get("", summary="List recent private intelligence runs", responses={401: {}, 404: {}})
    async def overview(response: Response, token: credential) -> WorkflowOverview:
        database = require_operator(settings, pool, token, response)
        async with database.connection() as conn:
            rows = await select(
                conn,
                f"select {RUN_COLUMNS} from nxt.intelligence_runs order by created_at desc, id desc limit 30",
            )
            usage = await load_usage(conn)
        return WorkflowOverview(runs=rows, usage=usage)

    @router.get(
        "/{run_id}",
        summary="Read a workflow evidence ledger and stage trace",
        responses={401: {}, 404: {}},
    )
    async def detail(run_id: UUID, response: Response, token: credential) -> WorkflowDetails:
        database = require_operator(settings, pool, token, response)
        async with database.connection() as conn:
            rows = await select(
                conn,
                f"select {RUN_COLUMNS}, snapshot from nxt.intelligence_runs where id = %s",
                (run_id,),
            )
        if not rows:
            raise HTTPException(
                404, "Workflow run not found", headers={"Cache-Control": "no-store"}
            )
        row = rows[0]
        snapshot = row.pop("snapshot")
        return WorkflowDetails.model_validate({**snapshot, **row})

    return router
