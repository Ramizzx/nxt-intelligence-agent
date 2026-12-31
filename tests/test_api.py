import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from apps.api.nxt_api.main import create_app
from apps.api.nxt_api.repository import load_demo
from apps.api.nxt_api.settings import Settings


@pytest.fixture
def client():
    with TestClient(create_app(Settings(mode="demo", _env_file=None))) as test_client:
        yield test_client


def test_catalog_is_a_consistent_sourced_edition(client):
    assert client.get("/health").json() == {"status": "ok", "mode": "demo"}
    catalog = client.get("/v1/catalog").json()
    assert catalog == load_demo().model_dump(mode="json")
    index = {story["slug"]: story for story in catalog["stories"]}
    assert len(index) == len(catalog["stories"])
    assert {catalog["feature"], *catalog["essentials"], *catalog["emerging"]} <= index.keys()
    for story in index.values():
        assert story["published_at"] <= catalog["date"]
        assert story["sources"]
        for section in story["sections"].values():
            assert len(set(section.values())) == 3


@pytest.mark.parametrize(("minutes", "count"), [(1, 1), (5, 6), (10, 8)])
def test_briefing_selection(client, minutes, count):
    briefing = client.get("/v1/briefing", params={"minutes": minutes, "interests": "Science"})
    assert briefing.status_code == 200
    data = briefing.json()
    assert data["minutes"] == minutes
    assert len(data["stories"]) == count
    assert data["stories"][0]["slug"] == "gpt-oss"
    if count > 1:
        assert data["stories"][1]["category"] == "Science"


def test_search_pagination_story_and_documentation(client):
    metadata = client.get("/openapi.json").json()
    assert metadata["components"]["schemas"]["Story"]
    assert "/v1/ask" in metadata["paths"]
    listing = client.get("/v1/stories", params={"category": "AI", "limit": 1}).json()
    assert listing["next_offset"] == 1
    first = listing["stories"][0]["slug"]
    assert client.get(f"/v1/stories/{first}").status_code == 200
    assert client.get("/v1/stories/absent").status_code == 404
    assert client.get("/v1/stories", params={"limit": 200}).status_code == 422
    assert (
        client.get("/v1/stories", params={"q": "TWA 7"}).json()["stories"][0]["slug"]
        == "webb-twa-7"
    )


def test_environment_validation_requires_database_and_provider_credentials():
    with pytest.raises(ValidationError, match="NXT_DATABASE_URL"):
        Settings(mode="live", database_url=None, _env_file=None)
    with pytest.raises(ValidationError, match="NXT_LLM_MODEL"):
        Settings(
            mode="live",
            llm_provider="openai-compatible",
            llm_api_key=None,
            database_url="postgresql://localhost/nxt",
            _env_file=None,
        )


@pytest.mark.parametrize(
    "address",
    ["http://localhost:8087/v1", "http://127.0.0.1:80/v1", "http://example.com:8087/v1"],
)
def test_local_editorial_provider_rejects_network_endpoints(address):
    with pytest.raises(ValidationError, match="loopback"):
        Settings(
            mode="live",
            database_url="postgresql://localhost/nxt",
            llm_provider="loopback-compatible",
            llm_base_url=address,
            llm_api_key="local-test",
            llm_model="local-test",
            _env_file=None,
        )
