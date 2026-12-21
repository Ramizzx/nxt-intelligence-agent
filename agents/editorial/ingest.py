from datetime import UTC, datetime
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from agents.discovery.feeds import Evidence
from agents.summarization.draft import summarize
from apps.api.nxt_api.models import Story
from apps.api.nxt_api.providers import LLMProvider


class EditorialState(TypedDict, total=False):
    candidate: Evidence
    verified: bool
    story: Story


def editorial_graph(provider: LLMProvider):
    def verify(state: EditorialState) -> dict:
        evidence = state["candidate"]
        return {
            "verified": evidence.date <= datetime.now(UTC).date() and len(evidence.excerpt) >= 40
        }

    async def draft(state: EditorialState) -> dict:
        evidence = state["candidate"]
        copy = await summarize(evidence, provider)
        words = sum(len(sections.simple.split()) for _, sections in copy.sections)
        return {
            "story": Story(
                **copy.model_dump(),
                slug=evidence.slug,
                category=evidence.category,
                kind=evidence.kind,
                published_at=evidence.date,
                minutes=max(1, (words + 199) // 200),
                sources=[evidence.source],
            )
        }

    graph = StateGraph(EditorialState)
    graph.add_node("verify", verify)
    graph.add_node("draft", draft)
    graph.add_edge(START, "verify")
    graph.add_conditional_edges(
        "verify", lambda state: state["verified"], {True: "draft", False: END}
    )
    graph.add_edge("draft", END)
    return graph.compile()
