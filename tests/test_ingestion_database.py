import asyncio
import math
from uuid import uuid4

import httpx
from fastapi import FastAPI

from agents.intelligence.config import IntelligenceSettings
from agents.intelligence.model import EditorialModels
from agents.intelligence.research import Research
from agents.intelligence.schemas import ReviewDecision
from apps.api.nxt_api.ingestion_admin import ingestion_admin_router
from apps.api.nxt_api.intelligence_admin import intelligence_admin_router
from apps.api.nxt_api.repository import PostgresRepository, select
from apps.api.nxt_api.settings import Settings
from apps.worker.ingestion.config import IngestionSettings, IngestionSource, Permission
from apps.worker.ingestion.embedding import Embedding
from apps.worker.ingestion.http import PublisherHTTP
from apps.worker.ingestion.queue import MAX_ATTEMPTS
from apps.worker.ingestion.service import IngestionWorker
from apps.worker.ingestion.storage import IngestionStore, conflicting_versions
from apps.worker.intelligence_runner import IntelligenceRunner
from apps.worker.intelligence_store import IntelligenceStore, postgres_checkpoints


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


def test_version_guards_keep_distinct_releases_apart():
    assert conflicting_versions("OpenAI introduces GPT-5", "News about GPT-5.1")
    assert not conflicting_versions("OpenAI introduces GPT-5", "GPT-5 reaches users")


def test_news_pipeline_database_and_authenticated_dashboard(migrated_database, fixture_model):
    dsn = migrated_database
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
        provider = fixture_model()
        intelligence = IntelligenceSettings()
        async with (
            catalog.pool,
            httpx.AsyncClient(transport=httpx.MockTransport(feed_response)) as client,
            postgres_checkpoints(dsn) as checkpoints,
        ):
            store = IngestionStore(catalog.pool)
            http = PublisherHTTP(
                client, "NXTBot/0.2", immediate, store.cooldown, verify_host=nothing, sleep=nothing
            )
            editorial_store = IntelligenceStore(catalog.pool)
            research = Research(intelligence, active, http)
            models = EditorialModels(intelligence, provider)
            workflow = IntelligenceRunner(
                editorial_store, intelligence, research, models, checkpoints
            )
            worker = IngestionWorker(store, active, http, embedder=classifier, workflow=workflow)
            await store.sync_sources(IngestionSettings(sources=active).sources)
            for definition in (wire, official, mirror, similar):
                assert len(await store.schedule(source_id=definition.id, due_only=False)) == 1
                assert await store.schedule(source_id=definition.id, due_only=False) == []
                assert await worker.drain(definition.id) >= 2
                if definition.id == wire.id:
                    async with catalog.pool.connection() as conn:
                        cluster = (
                            await select(
                                conn,
                                "select cluster_id from nxt.articles where source_id = %s",
                                (wire.id,),
                            )
                        )[0]["cluster_id"]
                    review = await editorial_store.latest(cluster)
                    assert review["status"] == "review"
                    assert review["snapshot"]["claims"][0]["status"] == "unverified_announcement"
                    restarted = IntelligenceRunner(
                        editorial_store, intelligence, research, models, checkpoints
                    )
                    await restarted.decide(review["id"], ReviewDecision(action="withhold"))
                    assert (await editorial_store.get(review["id"]))["reason"] == "editor_withheld"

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
            assert len(provider.calls) == 4
            cached = await editorial_store.latest(rows[0]["cluster_id"])
            assert cached["status"] == "ready" and cached["cache_hits"] >= 2
            assert cached["snapshot"]["story"]["evidence"]["claims"]
            assert cached["snapshot"]["story"]["visual"]["steps"]
            assert cached["snapshot"]["traces"][-1]["stage"] == "visual_planning"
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
            api.include_router(intelligence_admin_router(settings, catalog.pool))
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
                results = await admin.get(
                    "/v1/admin/intelligence", headers={"Authorization": f"Bearer {operator_token}"}
                )
                assert results.status_code == 200
                usage = results.json()["usage"]
                assert usage["attempts"] >= 3 and usage["reported_input_tokens"] >= 300
                assert usage["priced_attempts"] >= 3
                assert usage["estimated_usd"] > 0
                trace_run = next(
                    run
                    for run in results.json()["runs"]
                    if run["cluster_id"] == rows[0]["cluster_id"]
                )
                details = await admin.get(
                    f"/v1/admin/intelligence/{trace_run['id']}",
                    headers={"Authorization": f"Bearer {operator_token}"},
                )
                assert details.status_code == 200 and details.headers["cache-control"] == "no-store"
                assert any(
                    trace["stage"] == "quality_control" for trace in details.json()["traces"]
                )
                assert (
                    await admin.get(f"/v1/admin/intelligence/{trace_run['id']}")
                ).status_code == 401

            async with catalog.pool.connection() as conn:
                await conn.execute(
                    "update nxt.ingestion_sources set enabled=false where id=%s", (promote.id,)
                )
            assert not await catalog.publish(slug)
            async with catalog.pool.connection() as conn:
                await conn.execute(
                    "update nxt.ingestion_sources set enabled=true where id=%s", (promote.id,)
                )
            assert await catalog.publish(slug)
            assert (await catalog.get(slug)).sources[0].publisher == promote.publisher

    with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
        runner.run(scenario())
