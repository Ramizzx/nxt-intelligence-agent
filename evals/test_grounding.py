import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from agents.editorial.answer import answer_graph
from apps.api.nxt_api.main import create_app
from apps.api.nxt_api.models import AskRequest
from apps.api.nxt_api.repository import DemoRepository
from apps.api.nxt_api.settings import Settings


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("Can gpt-oss run on a laptop?", "gpt-oss"),
        ("What is GPT-5?", "gpt-5"),
        ("How did Webb spot TWA 7?", "webb-twa-7"),
        ("Why does Genie 3 matter?", "genie-3"),
        ("Who won the 2024 NBA championship?", None),
        ("What is the current price of Apple stock?", None),
    ],
)
def test_question_cites_only_available_evidence(question, expected):
    with TestClient(create_app(Settings(mode="demo", _env_file=None))) as client:
        data = client.post("/v1/ask", json={"question": question}).json()
        assert data["matched_story"] == expected
        assert data["status"] == ("answered" if expected else "insufficient_evidence")
        assert {item["story_slug"] for item in data["citations"]} == (
            {expected} if expected else set()
        )
        if question.startswith("Can gpt-oss"):
            assert "16 GB" in data["answer"]


def test_follow_up_uses_the_previous_story_as_context():
    with TestClient(create_app(Settings(mode="demo", _env_file=None))) as client:
        reply = client.post(
            "/v1/ask",
            json={
                "question": "What are its limitations?",
                "context_slug": "gpt-oss",
                "mode": "technical",
            },
        ).json()
        assert reply["matched_story"] == "gpt-oss"
        assert "model card" in reply["answer"]


def test_graph_rejects_an_unrecognized_evidence_id():
    class InvalidProvider:
        async def complete_json(self, instruction, evidence):
            assert "gpt-oss" in evidence
            return json.dumps({"answer": "Unverified text", "evidence_ids": ["invented-id"]})

    graph = answer_graph(DemoRepository(), InvalidProvider())
    result = asyncio.run(
        graph.ainvoke({"request": AskRequest(question="Can gpt-oss run on a laptop?")})
    )
    assert result["response"].status == "insufficient_evidence"
    assert result["response"].citations == []
