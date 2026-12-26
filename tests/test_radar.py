import asyncio
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from apps.api.nxt_api.main import create_app
from apps.api.nxt_api.radar_models import RadarCatalog
from apps.api.nxt_api.radar_store import RadarStore, load_demo_radar
from apps.api.nxt_api.repository import PostgresRepository
from apps.api.nxt_api.settings import Settings


def test_demo_radar_exposes_cited_profiles_unknown_fields_and_history():
    with TestClient(create_app(Settings(mode="demo", _env_file=None))) as client:
        response = client.get("/v1/radar")
        assert response.status_code == 200
        catalog = RadarCatalog.model_validate(response.json())
        assert catalog.mode == "demo"
        assert {entry.kind for entry in catalog.entries} == {"model", "tool", "product"}
        model = client.get("/v1/radar/gpt-oss-20b")
        assert model.status_code == 200
        model = model.json()["entry"]["snapshots"][0]
        assert model["license"]["value"].startswith("Apache 2.0")
        assert model["prices"] is None
        assert model["context"]["value"]["tokens"] == 131_072
        history = client.get("/v1/radar/notebooklm-video-overviews").json()["entry"]["snapshots"]
        assert [item["as_of"] for item in history] == ["2025-07-29", "2025-08-25"]
        assert history[0]["availability"] != history[1]["availability"]
        assert client.get("/v1/radar/unknown-release").status_code == 404
        assert client.get("/v1/radar/invalid_ID").status_code == 422


@pytest.mark.parametrize(
    ("mutate", "expected"),
    [
        (lambda item: item["prices"]["refs"].clear(), "at least 1"),
        (lambda item: item["prices"].update(refs=["absent"]), "distinct, existing"),
        (lambda item: item["prices"].update(refs=["metr"]), "incompatible evidence"),
        (lambda item: item["independent"][0].update(refs=["launch"]), "incompatible evidence"),
        (lambda item: item["context"]["value"].update(tokens="400000"), "valid integer"),
        (lambda item: item["prices"]["value"][0].update(amount=-1), "greater than or equal"),
        (lambda item: item["prices"]["value"][0].update(direction="service"), "input or output"),
        (lambda item: item["prices"]["value"].append(item["prices"]["value"][0]), "unique unit"),
        (lambda item: item["benchmarks"][0]["value"].update(score=101), "at most 100"),
        (lambda item: item["benchmarks"][0]["value"].update(methodology=""), "at least 1"),
        (lambda item: item["sources"]["docs"].update(url="http://example.org"), "HTTPS"),
        (lambda item: item["links"]["value"].update(try_it="metr"), "must be cited"),
        (lambda item: item["availability"].update(checked_on="2025-08-01"), "verification date"),
    ],
)
def test_rejects_invalid_extracted_facts(mutate, expected):
    data = load_demo_radar().model_dump(mode="json")
    mutate(data["entries"][0]["snapshots"][0])
    with pytest.raises(ValidationError, match=expected):
        RadarCatalog.model_validate(data)


def test_append_only_radar_publication_and_live_api(migrated_database):
    nonce = uuid4().hex[:12]
    fixture = load_demo_radar().model_dump(mode="json")
    fixture["mode"] = "live"
    entry = fixture["entries"][0]
    fixture["entries"] = [entry]
    entry["id"] = f"test-radar-{nonce}"
    original = RadarCatalog.model_validate(fixture)
    changed = entry["snapshots"][0].copy()
    changed = {**changed, "as_of": "2025-09-01"}
    changed_price = {**changed["prices"]["value"][0], "amount": 1.1}
    changed["prices"] = {
        **changed["prices"],
        "value": [changed_price, changed["prices"]["value"][1]],
    }
    changed["context"] = {**changed["context"], "checked_on": "2025-08-07"}
    entry["snapshots"].append(changed)
    revised = RadarCatalog.model_validate(fixture)
    conflict = original.model_dump(mode="json")
    conflict["entries"][0]["snapshots"][0]["prices"]["value"][0]["amount"] = 2.0
    conflicting_payload = RadarCatalog.model_validate(conflict)
    dsn = migrated_database

    async def scenario():
        database = PostgresRepository(dsn)
        async with database.pool:
            radar = RadarStore(database.pool)
            assert await radar.publish(original) == 1
            assert await radar.publish(original) == 0
            assert await radar.publish(revised) == 1
            with pytest.raises(ValueError, match="different .* snapshot"):
                await radar.publish(conflicting_payload)
            fetched = await radar.get(entry["id"])
            assert fetched == revised.entries[0]
            assert entry["id"] in {item.id for item in (await radar.catalog()).entries}
            assert isinstance(await radar.candidates(), list)
        app = create_app(Settings(mode="live", database_url=dsn, _env_file=None))
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as client,
        ):
            view = await client.get(f"/v1/radar/{entry['id']}")
            assert view.status_code == 200
            assert view.json()["mode"] == "live"
            assert len(view.json()["entry"]["snapshots"]) == 2

    async def cleanup():
        database = PostgresRepository(dsn)
        async with database.pool, database.pool.connection() as conn:
            await conn.execute("delete from nxt.radar_entries where id = %s", (entry["id"],))

    try:
        with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
            runner.run(scenario())
    finally:
        with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
            runner.run(cleanup())
