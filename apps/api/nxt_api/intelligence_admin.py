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
        return WorkflowOverview(runs=rows)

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
