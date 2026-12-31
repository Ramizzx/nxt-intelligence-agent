import asyncio
import json
import logging
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from time import time_ns
from uuid import UUID, uuid4

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.types import Command

from agents.intelligence.config import IntelligenceSettings
from agents.intelligence.model import EditorialModels
from agents.intelligence.research import Research
from agents.intelligence.schemas import Candidate, LedgerEntry, ReviewDecision, WorkflowState
from agents.intelligence.workflow import intelligence_graph
from apps.api.nxt_api.telemetry import current_exporter, editorial_parent

from .intelligence_store import IntelligenceStore

logger = logging.getLogger("nxt.intelligence")
WORKFLOW_VERSION = 2


class IntelligenceRunner:
    def __init__(
        self,
        store: IntelligenceStore,
        config: IntelligenceSettings,
        research: Research,
        models: EditorialModels,
        checkpointer: BaseCheckpointSaver,
    ):
        self.store = store
        self.config = config
        self.research = research
        self.models = models
        self.graph = intelligence_graph(config, research, models, checkpointer)

    def fingerprint(self, candidate: Candidate, archive: list[LedgerEntry], as_of: datetime) -> str:
        context = {
            "version": WORKFLOW_VERSION,
            "candidate": candidate.model_dump(mode="json", exclude={"coverage"}),
            "evidence": [
                item.model_dump(mode="json", exclude={"retrieved_at"}) for item in archive
            ],
            "settings": self.config.model_dump(
                mode="json", exclude={"fallback_api_key", "research_targets"}
            ),
            "models": [provider.model for _, provider in self.models.providers],
            "research": [
                [target.model_dump(mode="json"), source.model_dump(mode="json"), url]
                for target, source, url in self.research.targets(candidate, as_of)
            ],
        }
        return sha256(json.dumps(context, sort_keys=True, ensure_ascii=False).encode()).hexdigest()

    async def process(self, cluster_id: int) -> UUID | None:
        async with self.store.lease(cluster_id, self.config.run_timeout_seconds):
            candidate, archive = await self.store.inputs(cluster_id, self.config.max_sources)
            if candidate is None:
                return None
            now = datetime.now(UTC)
            signature = self.fingerprint(candidate, archive, now)
            row = await self.store.latest(cluster_id)
            if (
                row
                and row["fingerprint"] == signature
                and (row["expires_at"] > now or row["reason"] == "editor_withheld")
            ):
                run_id = row["id"]
                if row["status"] == "ready":
                    await self.store.cached(run_id)
                    logger.info(
                        json.dumps({"event": "verified_summary_cache_hit", "run_id": str(run_id)})
                    )
                    return run_id
                if row["status"] == "withheld":
                    return run_id
            else:
                run_id = await self.store.create(
                    candidate, signature, now + timedelta(hours=self.config.cache_hours)
                )
            input_state: WorkflowState = {
                "run_id": str(run_id),
                "as_of": now.isoformat(),
                "candidate": candidate.model_dump(mode="json"),
                "archive": [item.model_dump(mode="json") for item in archive],
                "status": "running",
            }
            await self.advance(run_id, input_state)
            return run_id

    async def decide(self, run_id: UUID, decision: ReviewDecision) -> None:
        row = await self.store.get(run_id)
        if row is None:
            raise ValueError("Workflow run not found")
        async with self.store.lease(row["cluster_id"], self.config.run_timeout_seconds):
            row = await self.store.latest(row["cluster_id"])
            if row is None or row["id"] != run_id or row["status"] != "review":
                raise ValueError("This run is no longer the active review")
            snapshot = await self.graph.aget_state(self.thread(run_id))
            if not any(task.interrupts for task in snapshot.tasks):
                raise ValueError("The review checkpoint is unavailable")
            if decision.action == "use_verified":
                now = datetime.now(UTC)
                candidate, archive = await self.store.inputs(
                    row["cluster_id"], self.config.max_sources
                )
                if (
                    row["reason"] != "mixed_evidence"
                    or row["expires_at"] <= now
                    or not candidate
                    or row["fingerprint"] != self.fingerprint(candidate, archive, now)
                ):
                    raise ValueError(
                        "Only a current mixed-evidence run can use its verified claims"
                    )
            await self.advance(run_id, Command(resume=decision.model_dump(mode="json")))

    @staticmethod
    def thread(run_id: UUID) -> dict:
        return {"configurable": {"thread_id": str(run_id)}, "recursion_limit": 25}

    async def advance(self, run_id: UUID, input_value: WorkflowState | Command | None) -> None:
        thread = self.thread(run_id)
        started = time_ns()
        span_id = uuid4().hex[:16]
        parent = editorial_parent.set(span_id)
        outcome = "completed"
        try:
            async with asyncio.timeout(self.config.run_timeout_seconds):
                snapshot = await self.graph.aget_state(thread)
                if snapshot.values and not isinstance(input_value, Command):
                    if not snapshot.next or any(task.interrupts for task in snapshot.tasks):
                        await self.store.project(
                            run_id, snapshot.values, self.config.mutable_evidence_days
                        )
                        return
                    input_value = None
                async for state in self.graph.astream(
                    input_value, thread, stream_mode="values", durability="sync"
                ):
                    if state.get("status") == "running" and "__interrupt__" not in state:
                        await self.store.project(run_id, state, self.config.mutable_evidence_days)
                snapshot = await self.graph.aget_state(thread)
                await self.store.project(run_id, snapshot.values, self.config.mutable_evidence_days)
        except TimeoutError:
            outcome = "timeout"
            await self.store.timeout(run_id)
            raise
        except Exception:
            outcome = "failed"
            raise
        finally:
            editorial_parent.reset(parent)
            if exporter := current_exporter.get():
                exporter.span(
                    "editorial_workflow",
                    run_id,
                    started,
                    span_id=span_id,
                    fields={"nxt.workflow.outcome": outcome},
                    error=outcome != "completed",
                )
