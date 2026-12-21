import asyncio
import math
import os
from pathlib import Path
from uuid import uuid4

import httpx
import psycopg
import pytest
from fastapi import FastAPI

from agents.editorial.ingest import editorial_graph
from apps.api.nxt_api.ingestion_admin import ingestion_admin_router
from apps.api.nxt_api.models import DraftCopy
from apps.api.nxt_api.repository import PostgresRepository, load_demo, select
from apps.api.nxt_api.settings import Settings
from apps.worker.ingestion.config import IngestionSettings, IngestionSource, Permission
from apps.worker.ingestion.embedding import Embedding
from apps.worker.ingestion.http import PublisherHTTP
from apps.worker.ingestion.queue import MAX_ATTEMPTS
from apps.worker.ingestion.service import IngestionWorker
from apps.worker.ingestion.storage import IngestionStore, conflicting_versions


def migrate(dsn):
    with psycopg.connect(dsn, connect_timeout=5) as connection:
        for table, suffix in (
            ("stories", "story_catalog"),
            ("ingestion_sources", "news_ingestion"),
        ):
            if not connection.execute("select to_regclass(%s)", ("nxt." + table,)).fetchone()[0]:
                file = next(Path("database/migrations").glob("*_" + suffix + ".sql"))
                connection.execute(file.read_text(encoding="utf-8"))


async def nothing(*_):
    return None


async def immediate(*_):
    return 0


class FixtureEmbeddings:
    def __init__(self, label):
        self.label = label
        self.calls = []

    async def embed(self, text):
        self.calls.append(text)
        similarity = 0.9 if "developers get access" in text.lower() else 1
        return Embedding(self.label, (similarity, math.sqrt(1 - similarity**2), *([0.0] * 382)))


class EditorialFixture:
    def __init__(self):
        self.calls = []

    async def complete_json(self, instruction, evidence):
        self.calls.append(evidence)
        assert "official.example" in evidence
        base = DraftCopy.model_validate(load_demo().stories[0].model_dump())
        return base.model_copy(
            update={"title": "Synthetic Atlas developer preview"}
        ).model_dump_json()


def test_version_guards_keep_distinct_releases_apart():
    assert conflicting_versions("OpenAI introduces GPT-5", "News about GPT-5.1")
    assert not conflicting_versions("OpenAI introduces GPT-5", "GPT-5 reaches users")


def test_news_pipeline_database_and_authenticated_dashboard():
    dsn = os.environ.get("NXT_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set NXT_TEST_DATABASE_URL for a disposable pgvector database")
    migrate(dsn)
    nonce = uuid4().hex[:10]
    permission = Permission(
        terms_url="https://publisher.example/fixture-license",
        reviewed_on="2025-08-01",
        basis="Synthetic publisher fixture authorizes test metadata and excerpts",
        content="excerpt",
        allow_model_processing=True,
    )

    def definition(host, primary=False, excerpt=True):
        return IngestionSource(
            id=f"{host}-{nonce}",
            connector="rss",
            publisher=f"Fixture {host}",
            url=f"https://{host}.example/{nonce}/feed",
            enabled=True,
            primary=primary,
            requests_per_minute=60,
            category="AI",
            kind="Model",
            permission=permission
            if excerpt
            else permission.model_copy(
                update={"content": "metadata", "allow_model_processing": False}
            ),
        )

    wire, official, mirror, similar, broken, spare = [
        definition("wire"),
        definition("official", True),
        definition("mirror"),
        definition("similar"),
        definition("broken"),
        definition("spare", excerpt=False),
    ]
    promote = definition("promote", True).model_copy(
        update={
            "priority": 90,
            "article_hosts": ["wire.example"],
            "permission": permission.model_copy(update={"content": "article_excerpt"}),
        }
    )
    authorized_description = "This fixture description came from a permitted primary article page."
    unexpected_detail = "Fixture exception details stay out of the operator snapshot"
    published_title = f"Synthetic Atlas AI model goes into preview {nonce}"
    titles = {
        "wire.example": f"Developers get access to the fictional Atlas weights {nonce}",
        "official.example": published_title,
        "mirror.example": published_title,
        "similar.example": f"Synthetic Atlas AI model enters preview {nonce}",
        "promote.example": f"Original notice for the synthetic Atlas preview {nonce}",
    }

    def feed_response(request):
        host = request.url.host
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nDisallow: /internal\n")
        if host == "broken.example":
            return httpx.Response(429, headers={"Retry-After": "120"})
        if host == "spare.example":
            raise RuntimeError(unexpected_detail)
        if request.url.path == f"/{nonce}/atlas":
            assert host == "wire.example"
            return httpx.Response(
                200,
                headers={"content-type": "text/html"},
                text=f'<head><meta name="description" content="{authorized_description}"></head>',
            )
        name = titles[host]
        url_host = "wire.example" if host == "promote.example" else host
        url = f"https://{url_host}/{nonce}/atlas"
        description = (
            "" if host == "promote.example" else "The synthetic Atlas preview opens for developers."
        )
        rss = f"""<rss version="2.0"><channel><title>{name}</title><link>{url}</link>
          <item><guid>{url}</guid><title>{name}</title><link>{url}?utm_source=fixture</link>
          <pubDate>Tue, 05 Aug 2025 12:00:00 GMT</pubDate>
          <author>Fixture Desk</author>
          <description>{description}</description>
          </item></channel></rss>"""
        return httpx.Response(200, text=rss)

    async def scenario():
        catalog = PostgresRepository(dsn)
        active = [wire, official, mirror, similar, broken, spare, promote]
        classifier = FixtureEmbeddings(nonce)
        provider = EditorialFixture()
        async with (
            catalog.pool,
            httpx.AsyncClient(transport=httpx.MockTransport(feed_response)) as client,
        ):
            store = IngestionStore(catalog.pool)
            http = PublisherHTTP(
                client, "NXTBot/0.2", immediate, store.cooldown, verify_host=nothing, sleep=nothing
            )
            worker = IngestionWorker(
                store, active, http, embedder=classifier, draft_graph=editorial_graph(provider)
            )
            await store.sync_sources(IngestionSettings(sources=active).sources)
            for definition in (wire, official, mirror, similar):
                assert len(await store.schedule(source_id=definition.id, due_only=False)) == 1
                assert await store.schedule(source_id=definition.id, due_only=False) == []
                assert await worker.drain(definition.id) >= 2

            async with catalog.pool.connection() as conn:
                rows = await select(
                    conn,
                    """
                    select a.id, a.cluster_id, a.duplicate_of, a.source_id, c.lead_article_id
                    from nxt.articles a join nxt.story_clusters c on c.id = a.cluster_id
                    where a.source_id = any(%s) order by a.id
                    """,
                    ([wire.id, official.id, mirror.id, similar.id],),
                )
                assert len(rows) == 4
                assert len({item["cluster_id"] for item in rows}) == 1
                assert rows[0]["duplicate_of"] is None
                assert (
                    rows[1]["id"]
                    == rows[2]["duplicate_of"]
                    == rows[3]["duplicate_of"]
                    == rows[0]["lead_article_id"]
                )
                assert (
                    len(
                        await select(
                            conn,
                            """
                    select url from nxt.ingestion_citations where article_id = any(%s)
                    """,
                            ([row["id"] for row in rows],),
                        )
                    )
                    == 4
                )
            slug = "event-" + str(rows[0]["cluster_id"])
            assert len(provider.calls) == 1
            assert await catalog.get(slug) is None
            draft, excerpt = (await catalog.drafts(slug))[0]
            assert draft["sources"][0]["publisher"] == official.publisher
            assert draft["sources"][0]["author"] == "Fixture Desk"
            assert draft["sources"][1]["publisher"] == wire.publisher
            assert "synthetic Atlas" in excerpt

            assert await store.schedule(source_id=official.id, due_only=False)
            await worker.drain(official.id)
            assert len(classifier.calls) == 4
            assert await store.schedule(source_id=promote.id, due_only=False)
            await worker.drain(promote.id)
            assert len(classifier.calls) == 5 and authorized_description in classifier.calls[-1]
            async with catalog.pool.connection() as conn:
                promoted = await select(
                    conn,
                    """
                    select a.source_id, a.excerpt, a.embedding_space
                    from nxt.articles a where a.id = %s
                    """,
                    (rows[0]["id"],),
                )
                assert promoted == [
                    {
                        "source_id": promote.id,
                        "excerpt": authorized_description,
                        "embedding_space": nonce,
                    }
                ]
                citations = await select(
                    conn,
                    "select source_id from nxt.ingestion_citations where article_id = %s",
                    (rows[0]["id"],),
                )
                assert {item["source_id"] for item in citations} == {wire.id, promote.id}

            first_run = (await store.schedule(source_id=broken.id, due_only=False))[0]
            await worker.drain(broken.id)
            async with catalog.pool.connection() as conn:
                retry = (
                    await select(
                        conn,
                        """
                    select id, state, attempts, extract(epoch from available_at - now()) as seconds
                    from nxt.processing_jobs where run_id = %s
                    """,
                        (first_run,),
                    )
                )[0]
                assert retry["state"] == "retry" and retry["attempts"] == 1
                assert retry["seconds"] >= 110
                await conn.execute(
                    "update nxt.processing_jobs set attempts=%s, available_at=now() where id=%s",
                    (MAX_ATTEMPTS - 1, retry["id"]),
                )
            await worker.drain(broken.id)
            replay = await store.replay(retry["id"])
            assert replay and replay != first_run

            spare_run = (await store.schedule(source_id=spare.id, due_only=False))[0]
            assert await worker.drain(spare.id) == 1
            async with catalog.pool.connection() as conn:
                await conn.execute(
                    "update nxt.processing_jobs set available_at=now() where run_id=%s",
                    (spare_run,),
                )
            old = await store.claim(source_id=spare.id)
            assert old is not None
            async with catalog.pool.connection() as conn:
                await conn.execute(
                    "update nxt.processing_jobs set lease_until=now() - interval '1 second' where id=%s",
                    (old.id,),
                )
            assert await store.claim(source_id=spare.id) is None
            async with store.finishing(old) as conn:
                assert conn is None

            operator_token = "synthetic-operator-token-only-for-local-tests"
            settings = Settings(
                mode="live", database_url=dsn, ingest_admin_token=operator_token, _env_file=None
            )
            api = FastAPI()
            api.include_router(ingestion_admin_router(settings, catalog.pool))
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=api), base_url="http://test"
            ) as admin:
                forbidden = await admin.get("/v1/admin/ingestion")
                assert forbidden.status_code == 401
                assert (
                    await admin.get(
                        "/v1/admin/ingestion", headers={"Authorization": "Bearer wrong"}
                    )
                ).status_code == 401
                response = await admin.get(
                    "/v1/admin/ingestion", headers={"Authorization": f"Bearer {operator_token}"}
                )
                assert response.status_code == 200
                assert response.headers["cache-control"] == "no-store"
                snapshot = response.json()
                counts = snapshot["totals"]
                assert (
                    counts["collected"] >= 2
                    and counts["duplicates"] >= 2
                    and counts["failures"] >= 1
                )
                assert any(
                    run["id"] == first_run and run["status"] == "failed" for run in snapshot["runs"]
                )
                assert any(
                    source["id"] == broken.id and source["health"] == "degraded"
                    for source in snapshot["sources"]
                )
                assert any(
                    error["job_id"] == retry["id"] and error["dead"] for error in snapshot["errors"]
                )
                assert any(
                    error["job_id"] == old.id and error["code"] == "unexpected_processing"
                    for error in snapshot["errors"]
                )
                assert unexpected_detail not in response.text
                assert operator_token not in response.text and excerpt not in response.text

            assert await catalog.publish(slug)
            assert (await catalog.get(slug)).sources[0].publisher == official.publisher

    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        runner.run(scenario())
