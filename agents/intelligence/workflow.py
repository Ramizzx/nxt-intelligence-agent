import json
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from time import monotonic, time_ns
from uuid import UUID

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt
from pydantic import ValidationError

from agents.visualization.plan import attach_visual
from apps.api.nxt_api.models import Story
from apps.api.nxt_api.telemetry import current_exporter, editorial_parent

from .config import IntelligenceSettings
from .model import EditorialModels
from .quality import AUDIT_PROMPT, SUMMARIZE_PROMPT, check_summary, to_story
from .rank import rank_candidate
from .research import INJECTION
from .schemas import (
    Candidate,
    ExtractedClaims,
    LedgerEntry,
    Rank,
    ReviewDecision,
    SemanticAudit,
    Summary,
    Trace,
    VerifiedClaim,
    WorkflowState,
)
from .verification import EXTRACTION_PROMPT, has_event, verify_claims

logger = logging.getLogger("nxt.intelligence")
ResearchTool = Callable[
    [Candidate, list[LedgerEntry], datetime], Awaitable[tuple[list[LedgerEntry], int]]
]
STAGES = (
    "discovery",
    "research",
    "verification",
    "editorial",
    "summarization",
    "quality_control",
    "visual_planning",
    "review",
)


def ledger_for_model(ledger: list[LedgerEntry]) -> list[dict]:
    return [
        {
            "id": item.id,
            "date": item.published_at.isoformat(),
            "primary": item.primary,
            "publisher": item.publisher,
            "role": item.role,
            "evidence": item.excerpt,
        }
        for item in ledger
        if item.status == "retrieved"
    ]


def traced(name: str, stage):
    async def run(state: WorkflowState) -> WorkflowState:
        started = datetime.now(UTC)
        start_ns = time_ns()
        begin = monotonic()
        updates = await stage(state)
        outcome = updates.get("status", "running")
        if outcome == "running":
            outcome = "retry" if updates.get("issues") else "completed"
        trace = Trace(
            stage=name,
            started_at=started,
            duration_ms=round(1000 * (monotonic() - begin)),
            outcome=outcome,
            detail=updates.get("reason", "")
            or (f"{len(updates['ledger'])} sources" if "ledger" in updates else ""),
        ).model_dump(mode="json")
        logger.info(json.dumps({"event": "workflow_stage", "run_id": state["run_id"], **trace}))
        if (exporter := current_exporter.get()) and exporter.endpoint:
            run_id = UUID(state["run_id"])
            exporter.span(
                name,
                run_id,
                start_ns,
                fields={"nxt.stage.outcome": outcome},
                parent=editorial_parent.get(),
            )
        return {**updates, "traces": [*state.get("traces", []), trace]}

    return run


def intelligence_graph(
    config: IntelligenceSettings,
    research_tool: ResearchTool,
    models: EditorialModels,
    checkpointer: BaseCheckpointSaver,
):
    async def discover(state: WorkflowState) -> WorkflowState:
        candidate = Candidate.model_validate(state["candidate"])
        now = datetime.fromisoformat(state["as_of"])
        rank = rank_candidate(candidate, now, config.weights)
        result: WorkflowState = {"status": "running", "rank": rank.model_dump(mode="json")}
        maximum_gain = (
            100
            * (1 - rank.reliability)
            * config.weights.reliability
            / sum(config.weights.model_dump().values())
        )
        if candidate.published_at > now or INJECTION.search(candidate.title):
            result.update(status="withheld", reason="invalid_candidate")
        elif rank.score + maximum_gain + 0.01 < config.minimum_score:
            result.update(status="withheld", reason="below_editorial_threshold")
        return result

    async def research(state: WorkflowState) -> WorkflowState:
        candidate = Candidate.model_validate(state["candidate"])
        archive = [LedgerEntry.model_validate(item) for item in state["archive"]]
        evidence, fetches = await research_tool(
            candidate, archive, datetime.fromisoformat(state["as_of"])
        )
        return {"ledger": [item.model_dump(mode="json") for item in evidence], "fetches": fetches}

    async def verify(state: WorkflowState) -> WorkflowState:
        candidate = Candidate.model_validate(state["candidate"])
        ledger = [LedgerEntry.model_validate(item) for item in state["ledger"]]
        model_sources = ledger_for_model(ledger)
        if not model_sources:
            return {"status": "review", "reason": "insufficient_evidence"}
        usage = state.get("usage", []).copy()
        proposals = await models.call(
            "verification",
            ExtractedClaims,
            EXTRACTION_PROMPT,
            {"subject": candidate.category, "kind": candidate.kind, "ledger": model_sources},
            usage,
        )
        if proposals is None:
            return {"status": "review", "reason": "verification_unavailable", "usage": usage}
        claims = verify_claims(
            proposals,
            candidate,
            ledger,
            datetime.fromisoformat(state["as_of"]),
            config.mutable_evidence_days,
        )
        result: WorkflowState = {
            "claims": [item.model_dump(mode="json") for item in claims],
            "usage": usage,
        }
        if not has_event(claims):
            result.update(status="review", reason="insufficient_evidence")
        elif any(item.status != "verified" for item in claims):
            result["reason"] = "mixed_evidence"
        return result

    async def editorial(state: WorkflowState) -> WorkflowState:
        candidate = Candidate.model_validate(state["candidate"])
        ledger = [LedgerEntry.model_validate(item) for item in state["ledger"]]
        rank = rank_candidate(
            candidate, datetime.fromisoformat(state["as_of"]), config.weights, ledger
        )
        update: WorkflowState = {"rank": rank.model_dump(mode="json")}
        if rank.score < config.minimum_score:
            update.update(status="withheld", reason="below_editorial_threshold")
        elif state.get("reason") == "mixed_evidence":
            update.update(status="review", reason="mixed_evidence")
        return update

    async def summarize(state: WorkflowState) -> WorkflowState:
        usage = state["usage"].copy()
        draft = await models.call(
            "summarization",
            Summary,
            SUMMARIZE_PROMPT,
            {
                "verified_claims": [
                    {key: value for key, value in item.items() if key != "evidence"}
                    for item in state["claims"]
                    if item["status"] == "verified"
                ],
                "prior_issues": state.get("issues", []),
            },
            usage,
        )
        return {
            "attempt": state.get("attempt", 0) + 1,
            "usage": usage,
            "issues": [],
            "summary": draft.model_dump(mode="json") if draft else None,
        }

    async def quality(state: WorkflowState) -> WorkflowState:
        draft = state.get("summary")
        usage = state["usage"].copy()
        issues = ["summary_unavailable"]
        if draft is not None:
            summary = Summary.model_validate(draft)
            claims = [VerifiedClaim.model_validate(item) for item in state["claims"]]
            ledger = [LedgerEntry.model_validate(item) for item in state["ledger"]]
            issues = check_summary(summary, claims)
            if not issues:
                fields = {
                    key: value.model_dump() for key, value in summary.fields().items() if value.text
                }
                audit = await models.call(
                    "quality_control",
                    SemanticAudit,
                    AUDIT_PROMPT,
                    {
                        "fields": fields,
                        "ledger": ledger_for_model(ledger),
                        "claims": [
                            item for item in state["claims"] if item["status"] == "verified"
                        ],
                    },
                    usage,
                )
                if audit is None:
                    issues = ["quality_audit_unavailable"]
                elif set(audit.checked) != set(fields) or any(
                    issue.field not in fields for issue in audit.issues
                ):
                    issues = ["incomplete_quality_audit"]
                else:
                    issues = [f"{item.field}:{item.code}" for item in audit.issues]
            if not issues:
                try:
                    story = to_story(
                        Candidate.model_validate(state["candidate"]),
                        Rank.model_validate(state["rank"]),
                        summary,
                        claims,
                        ledger,
                    )
                except ValidationError:
                    issues = ["invalid_story_contract"]
                else:
                    return {
                        "status": "running",
                        "reason": "",
                        "usage": usage,
                        "story": story.model_dump(mode="json"),
                    }
        if state["attempt"] < config.max_attempts and len(usage) < config.max_calls:
            return {"issues": issues, "usage": usage, "reason": "generation_retry"}
        return {"status": "review", "issues": issues, "usage": usage, "reason": "quality_failed"}

    async def review(state: WorkflowState) -> WorkflowState:
        eligible = state.get("reason") == "mixed_evidence"
        decision = ReviewDecision.model_validate(
            interrupt(
                {
                    "reason": state["reason"],
                    "choices": ["withhold", "use_verified"] if eligible else ["withhold"],
                }
            )
        )
        if decision.action == "use_verified" and eligible:
            return {"status": "running", "reason": "", "decision": decision.action}
        return {"status": "withheld", "reason": "editor_withheld", "decision": decision.action}

    async def visuals(state: WorkflowState) -> WorkflowState:
        story = Story.model_validate(state["story"])
        planned = attach_visual(story)
        return {"status": "ready", "story": planned.model_dump(mode="json"), "reason": ""}

    graph = StateGraph(WorkflowState)
    for name, stage in zip(
        STAGES,
        (discover, research, verify, editorial, summarize, quality, visuals, review),
        strict=True,
    ):
        graph.add_node(name, traced(name, stage))
    graph.add_edge(START, "discovery")
    graph.add_conditional_edges(
        "discovery", lambda state: state["status"], {"running": "research", "withheld": END}
    )
    graph.add_edge("research", "verification")
    graph.add_conditional_edges(
        "verification", lambda state: state["status"], {"running": "editorial", "review": "review"}
    )
    graph.add_conditional_edges(
        "editorial",
        lambda state: state["status"],
        {"running": "summarization", "review": "review", "withheld": END},
    )
    graph.add_edge("summarization", "quality_control")
    graph.add_conditional_edges(
        "quality_control",
        lambda state: "visual" if state.get("story") else state["status"],
        {"running": "summarization", "review": "review", "visual": "visual_planning"},
    )
    graph.add_edge("visual_planning", END)
    graph.add_conditional_edges(
        "review", lambda state: state["status"], {"running": "summarization", "withheld": END}
    )
    return graph.compile(checkpointer=checkpointer)
