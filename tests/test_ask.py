import asyncio
import json
from datetime import UTC, date, datetime
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient

from agents.editorial.ask_tools import plan_question
from apps.api.nxt_api.ask_storage import AskIndex
from apps.api.nxt_api.main import create_app
from apps.api.nxt_api.repository import PostgresRepository, load_demo
from apps.api.nxt_api.settings import Settings


def test_source_url_does_not_supply_intent_or_date_keywords():
    today = date(2026, 8, 9)
    release = "https://example.test/project/releases/tag/yesterday"
    plan = plan_question(f"What shipped? {release}", today, [])
    assert plan.intent == "story" and plan.since == date.min and plan.until == today
    paper = plan_question("Explain https://arxiv.org/abs/2508.00001", today, [])
    assert paper.intent == "research" and paper.kind == "Research"


def test_ask_records_validate_stream_and_compared_measurements():
    with TestClient(create_app(Settings(mode="demo", _env_file=None))) as client:
        with client.stream(
            "POST", "/v1/ask/stream", json={"question": "Compare GPT-5 and GPT-5 mini."}
        ) as stream:
            assert stream.headers["content-type"].startswith("application/x-ndjson")
            events = [json.loads(line) for line in stream.iter_lines()]
        assert events[0]["type"] == "status"
        assert all(item["type"] == "block" for item in events[1:-1])
        assert events[-1]["type"] == "done"
        reply = events[-1]["reply"]
        assert reply["model_ids"] == ["gpt-5", "gpt-5-mini"]
        assert "GPQA Diamond" in reply["answer"]
        assert "SWE-bench" not in reply["answer"]
        assert reply["blocks"] == [item["block"] for item in events[1:-1]]
        assert len(reply["citations"]) >= 2
        missing = client.post(
            "/v1/ask", json={"question": "Compare GPT-5 and Claude Sonnet 4."}
        ).json()
        assert "no benchmark results from a matching evaluation" in missing["answer"]
        assert "72.7" not in missing["answer"]
        assert client.post("/v1/ask/stream", content=b"x" * 4097).status_code == 413
        assert client.get("/v1/ask/history").json()["mode"] == "demo"


def test_live_ask_hybrid_retrieval_and_account_isolation(migrated_database):
    dsn = migrated_database
    owner, other, anonymous = uuid4(), uuid4(), uuid4()
    headers = {"Authorization": "Bearer header.owner.signature"}
    another = {"Authorization": "Bearer header.other.signature"}
    anonymous_headers = {"Authorization": "Bearer header.anonymous.signature"}
    calls = []
    deleted = set()

    def auth(request: httpx.Request):
        calls.append((request.method, request.url.path))
        if request.url.path == f"/auth/v1/admin/users/{owner}":
            assert request.method == "DELETE"
            assert request.headers["apikey"] == "sb_secret_fixture"
            assert json.loads(request.content) == {"should_soft_delete": False}
            deleted.add(owner)
            return httpx.Response(200, json={})
        assert request.headers["apikey"] == "sb_publishable_fixture"
        path = request.url.path.rsplit("/", 1)[-1]
        if path == "token":
            grant = request.url.params["grant_type"]
            raw = json.loads(request.content)
            other_login = grant == "password" and raw == {
                "email": "other@example.test",
                "password": "fixture-password",
            }
            valid = (
                other_login
                or (
                    grant == "password"
                    and raw == {"email": "reader@example.test", "password": "fixture-password"}
                )
                or (grant == "refresh_token" and raw == {"refresh_token": "fixture-refresh"})
            )
            return (
                httpx.Response(
                    200,
                    json={
                        "access_token": "header.other.signature"
                        if other_login
                        else "header.owner.signature",
                        "refresh_token": "fixture-refresh",
                        "expires_in": 3600,
                    },
                )
                if valid
                else httpx.Response(400)
            )
        if path == "logout":
            return httpx.Response(204)
        token = request.headers.get("authorization", "")
        identity = {
            "Bearer header.owner.signature": owner,
            "Bearer header.other.signature": other,
            "Bearer header.anonymous.signature": anonymous,
        }.get(token)
        return (
            httpx.Response(
                200,
                json={
                    "id": str(identity),
                    "role": "authenticated",
                    "is_anonymous": identity == anonymous,
                },
            )
            if identity and identity not in deleted
            else httpx.Response(401)
        )

    async def scenario():
        db = PostgresRepository(dsn)
        nonce = uuid4().hex[:10]
        demo = load_demo().stories[0]
        story = demo.model_copy(
            update={
                "slug": f"ask-fixture-{nonce}",
                "published_at": datetime.now(UTC).date(),
                "title": "Fixture glasswing processor",
                "tags": ["glasswing", "processor"],
                "sources": [
                    demo.sources[0].model_copy(
                        update={"url": f"https://example.test/releases/tag/{nonce}"}
                    )
                ],
                "evidence": None,
                "visual": None,
            }
        )
        app = create_app(
            Settings(
                mode="live",
                database_url=dsn,
                supabase_url="https://auth.example.test",
                supabase_publishable_key="sb_publishable_fixture",
                supabase_admin_key="sb_secret_fixture",
                _env_file=None,
            ),
            ask_transport=httpx.MockTransport(auth),
        )
        async with db.pool:
            try:
                assert await db.save_draft(
                    story, "A synthetic, sourced example exclusively for the Ask tests."
                )
                assert await db.publish(story.slug)
                index = AskIndex(db.pool)
                vector = "[" + ",".join(["1"] + ["0"] * 383) + "]"
                async with db.pool.connection() as conn:
                    await conn.execute(
                        "update nxt.stories set ask_embedding = %s::extensions.vector, ask_embedding_space = 'fixture' where slug = %s",
                        (vector, story.slug),
                    )
                lexical = await index.search(
                    "glasswing",
                    vector,
                    "fixture",
                    story.published_at,
                    story.published_at,
                    "AI",
                    "Model",
                )
                assert lexical[0]["lexical"] == 1 and lexical[0]["vector"] == 1
                assert lexical[0]["similarity"] == 1
                assert not await index.search(
                    "glasswing",
                    vector,
                    "fixture",
                    story.published_at,
                    story.published_at,
                    "Sports",
                    "Model",
                )
                async with (
                    app.router.lifespan_context(app),
                    httpx.AsyncClient(
                        transport=httpx.ASGITransport(app=app), base_url="http://test"
                    ) as client,
                ):
                    assert (await client.get("/v1/ask/history")).status_code == 401
                    assert (
                        await client.get("/v1/ask/history", headers=anonymous_headers)
                    ).status_code == 401
                    assert (
                        await client.post("/v1/ask", json={"question": "glasswing processor"})
                    ).status_code == 401
                    wrong = await client.post(
                        "/v1/ask/session", json={"password": "example-private-value"}
                    )
                    assert wrong.status_code == 400 and "example-private-value" not in wrong.text
                    signed_in = await client.post(
                        "/v1/ask/session",
                        json={
                            "email": "reader@example.test",
                            "password": "fixture-password",
                        },
                    )
                    assert signed_in.json()["access_token"] == "header.owner.signature"
                    assert (
                        await client.post(
                            "/v1/ask/session/refresh", json={"token": "fixture-refresh"}
                        )
                    ).status_code == 200
                    turn = str(uuid4())
                    body = {"question": "What is the glasswing processor?", "turn_id": turn}
                    response = await client.post("/v1/ask", headers=headers, json=body)
                    assert response.status_code == 200, response.text
                    result = response.json()
                    assert result["matched_story"] == story.slug
                    assert result["citations"][0]["story_date"] == story.published_at.isoformat()
                    thread = result["conversation_id"]
                    assert (
                        await client.post("/v1/ask", headers=headers, json=body)
                    ).json() == result
                    foreign = f"/v1/ask/history/{thread}"
                    assert (await client.get(foreign, headers=another)).status_code == 404
                    assert (await client.delete(foreign, headers=another)).status_code == 404
                    assert (
                        await client.post(
                            "/v1/ask", headers=another, json={**body, "conversation_id": thread}
                        )
                    ).status_code == 404
                    assert (await client.get("/v1/ask/history", headers=another)).json()[
                        "conversations"
                    ] == []
                    follow_up = await client.post(
                        "/v1/ask",
                        headers=headers,
                        json={
                            "question": "What are its limitations?",
                            "conversation_id": thread,
                        },
                    )
                    assert follow_up.json()["matched_story"] == story.slug
                    assert len((await client.get(foreign, headers=headers)).json()["turns"]) == 2
                    by_source = await client.post(
                        "/v1/ask",
                        headers=headers,
                        json={"question": f"What shipped? {story.sources[0].url}"},
                    )
                    assert by_source.json()["matched_story"] == story.slug
                    assert by_source.json()["citations"][0]["url"] == story.sources[0].url
                    sync = await client.put(
                        "/v1/ask/bookmarks", headers=headers, json={"slugs": [story.slug]}
                    )
                    assert sync.json() == {"synced": 1}
                    saved = {"question": "Search my bookmarks."}
                    assert (await client.post("/v1/ask", headers=headers, json=saved)).json()[
                        "matched_story"
                    ] == story.slug
                    assert (await client.post("/v1/ask", headers=another, json=saved)).json()[
                        "status"
                    ] == "insufficient_evidence"
                    assert (
                        await client.delete("/v1/ask/session", headers=headers)
                    ).status_code == 204
                    assert ("POST", "/auth/v1/logout") in calls
                    export = await client.get("/v1/ask/account/export", headers=headers)
                    assert export.status_code == 200
                    assert "no-store" in export.headers["Cache-Control"]
                    assert export.json()["bookmarks"] == [story.slug]
                    assert thread in {item["id"] for item in export.json()["conversations"]}
                    assert (await client.get("/v1/ask/account/export", headers=another)).json()[
                        "bookmarks"
                    ] == []
                    wrong_owner = await client.request(
                        "DELETE",
                        "/v1/ask/account",
                        headers=headers,
                        json={"email": "other@example.test", "password": "fixture-password"},
                    )
                    assert wrong_owner.status_code == 403 and not deleted
                    correct = await client.request(
                        "DELETE",
                        "/v1/ask/account",
                        headers=headers,
                        json={"email": "reader@example.test", "password": "fixture-password"},
                    )
                    assert correct.status_code == 204 and deleted == {owner}
                    assert (await client.get("/v1/ask/history", headers=headers)).status_code == 401
                    assert (await client.get("/v1/ask/history", headers=another)).status_code == 200
                    async with db.pool.connection() as conn:
                        erased = await conn.execute(
                            "select 1 from nxt.ask_conversations where owner = %s", (owner,)
                        )
                        assert await erased.fetchone() is None
                        marker = await conn.execute(
                            "select confirmed_at from nxt.ask_account_erasure where owner = %s",
                            (owner,),
                        )
                        assert (await marker.fetchone())[0] is not None
            finally:
                async with db.pool.connection() as conn:
                    for table in (
                        "ask_conversations",
                        "ask_bookmarks",
                        "ask_request_budget",
                        "ask_account_erasure",
                    ):
                        await conn.execute(
                            f"delete from nxt.{table} where owner = any(%s)", ([owner, other],)
                        )
                    await conn.execute("delete from nxt.stories where slug = %s", (story.slug,))

    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        runner.run(scenario())
