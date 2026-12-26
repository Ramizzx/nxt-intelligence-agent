from datetime import date
from typing import TypedDict
from uuid import UUID

from langgraph.graph import END, START, StateGraph

from apps.api.nxt_api.models import AskBlock, AskRequest, AskResponse, Citation

from .answer import ABSTENTION
from .ask_tools import (
    AskTools,
    Passage,
    Plan,
    Retrieval,
    compare_models,
    model_profile,
    plan_question,
    radar_citations,
    recommend_learning_resources,
    safe_passages,
    source_citations,
    story_answer,
)


class AskState(TypedDict, total=False):
    request: AskRequest
    owner: UUID | None
    as_of: date
    plan: Plan
    result: Retrieval
    response: AskResponse


def build_ask_graph(tools: AskTools):
    def plan(state: AskState):
        request = state["request"]
        return {"plan": plan_question(request.question, state["as_of"], request.context_models)}

    async def stories(state: AskState):
        request, current = state["request"], state["plan"]
        if current.intent == "unsupported":
            return {"result": Retrieval()}
        if current.intent == "bookmarks":
            found = await tools.search_user_bookmarks(state.get("owner"), request.question)
            ledger = await tools.retrieve_source_evidence(found)
            message = (
                "No matching stories were found in the bookmarks connected to this account."
                if state.get("owner")
                else "Connect your bookmarks from a signed-in account to search them."
            )
            result = Retrieval(
                [
                    Passage(
                        "facts",
                        f"{story.published_at} · {story.title}. {story.dek}",
                        source_citations(story, "dek", ledger),
                    )
                    for story in found
                ]
                or [Passage("uncertainty", message)],
                found[0].slug if found else None,
            )
        else:
            found = await tools.search_stories(request.question, current, request.context_slug)
            ledger = await tools.retrieve_source_evidence(found[:1])
            result = (
                story_answer(found[0], request, current, ledger, tools.index is None)
                if found
                else Retrieval()
            )
        return {"result": result}

    async def brief(state: AskState):
        return {"result": await tools.generate_catch_up(state["plan"], state["request"])}

    async def models(state: AskState):
        request, current = state["request"], state["plan"]
        if current.intent in {"compare", "model"}:
            entries = await tools.get_model_profile(request.question, request.context_models)
            if current.intent == "compare":
                return {"result": compare_models(entries)}
            if not entries:
                return {"result": Retrieval()}
            profiles = [model_profile(entry, request.question) for entry in entries]
            return {
                "result": Retrieval(
                    [passage for item in profiles for passage in item.passages],
                    models=[entry.id for entry in entries],
                    suggestions=profiles[0].suggestions,
                )
            }
        catalog = await tools.radar.catalog()
        entries = sorted(
            catalog.entries,
            key=lambda entry: (entry.snapshots[-1].release.value, entry.id),
            reverse=True,
        )
        if current.intent == "startup":
            options = [
                entry
                for entry in entries
                if entry.kind in {"tool", "product"}
                and current.since <= entry.snapshots[-1].release.value <= current.until
                and entry.snapshots[-1].guidance
            ][:3]
            passages = [
                Passage(
                    "analysis",
                    f"{profile.identity.value.name}. {profile.guidance.value.audience} "
                    + " ".join(profile.guidance.value.use_cases),
                    radar_citations(entry, profile, profile.guidance),
                )
                for entry in options
                if (profile := entry.snapshots[-1]).guidance
            ]
            return {
                "result": Retrieval(
                    passages,
                    models=[entry.id for entry in options],
                    suggestions=["What technologies should an AI engineer learn?"],
                )
            }
        releases = [
            entry
            for entry in entries
            if entry.kind == "model"
            and current.since <= entry.snapshots[-1].release.value <= current.until
        ][:5]
        passages = [
            Passage(
                "facts",
                f"{profile.release.value} · {profile.identity.value.name} ({profile.identity.value.provider})."
                + (f" {profile.availability.value.scope}" if profile.availability else ""),
                radar_citations(entry, profile, profile.release)
                + (
                    radar_citations(entry, profile, profile.availability)
                    if profile.availability
                    else []
                ),
            )
            for entry in releases
            if (profile := entry.snapshots[-1])
        ]
        return {
            "result": Retrieval(
                passages,
                models=[entry.id for entry in releases[:4]],
                suggestions=["Compare GPT-5 and GPT-5 mini."],
            )
        }

    def compose(state: AskState):
        result, current = state["result"], state["plan"]
        passages = safe_passages(result.passages)
        citations: list[Citation] = []
        indexes: dict[tuple, int] = {}
        blocks = []
        for item in passages:
            refs = []
            for source in item.sources:
                key = (source.url, source.story_slug, source.model_id)
                if key not in indexes:
                    if len(citations) >= 24:
                        continue
                    citations.append(source)
                    indexes[key] = len(citations)
                if indexes[key] not in refs:
                    refs.append(indexes[key])
            if refs or item.kind == "uncertainty":
                blocks.append(AskBlock(kind=item.kind, text=item.text[:1600], citations=refs[:16]))
        if not citations:
            base = ABSTENTION
            if current.intent in {"news", "history", "model-releases"}:
                base = f"I couldn’t find enough evidence for {current.since} through {current.until} in NXT’s verified catalog."
            if current.intent == "compare":
                base = "I couldn’t find enough evidence for two verified model profiles. Try the exact model names from AI Radar."
            if current.intent == "research":
                base = "I couldn’t find enough evidence about that paper. Try a paper title or source link from a verified NXT research story."
            if passages:
                base = passages[0].text
            return {
                "response": AskResponse(
                    answer=base,
                    citations=[],
                    status="insufficient_evidence",
                    blocks=[AskBlock(kind="uncertainty", text=base)],
                    follow_ups=result.suggestions[:3],
                )
            }
        return {
            "response": AskResponse(
                answer="\n\n".join(block.text for block in blocks)[:3000],
                citations=citations,
                matched_story=result.story,
                status="answered",
                blocks=blocks,
                follow_ups=result.suggestions[:3],
                model_ids=result.models[:4],
            )
        }

    graph = StateGraph(AskState)
    graph.add_node("plan", plan)
    graph.add_node("stories", stories)
    graph.add_node("brief", brief)
    graph.add_node("models", models)
    graph.add_node("learning", lambda _: {"result": recommend_learning_resources()})
    graph.add_node("compose", compose)
    graph.add_edge(START, "plan")

    def route(state: AskState):
        kind = state["plan"].intent
        if kind in {"news", "history"}:
            return "brief"
        if kind in {"model-releases", "compare", "model", "startup"}:
            return "models"
        return "learning" if kind == "learning" else "stories"

    graph.add_conditional_edges(
        "plan", route, {node: node for node in ("brief", "models", "learning", "stories")}
    )
    for node in ("brief", "models", "learning", "stories"):
        graph.add_edge(node, "compose")
    graph.add_edge("compose", END)
    return graph.compile()
