import asyncio
import json
from time import time_ns
from uuid import UUID, uuid4

import httpx
from fastapi.testclient import TestClient

from apps.api.nxt_api.main import create_app
from apps.api.nxt_api.settings import Settings
from apps.api.nxt_api.telemetry import TraceExporter
from apps.worker.ingestion.config import IngestionSource
from apps.worker.ingestion.http import PublisherHTTP


def test_publisher_transport_preserves_host_and_tls_identity_with_a_pinned_address():
    async def resolve(host):
        assert host == "publisher.example"
        return "192.0.2.31"  # Documentation address intercepted by the mock transport.

    async def reserve(*_):
        return 0

    async def cooldown(*_):
        raise AssertionError("Unexpected publisher cooldown")

    calls = []

    def response(request):
        calls.append(request.url.path)
        assert request.url.host == "192.0.2.31"
        assert request.headers["host"] == "publisher.example"
        assert request.headers["connection"] == "close"
        assert request.extensions["sni_hostname"] == "publisher.example"
        return httpx.Response(
            200, text="User-agent: *\nDisallow:" if request.url.path == "/robots.txt" else "Fixture"
        )

    async def check():
        source = IngestionSource.model_validate(
            {
                "id": "fixture",
                "publisher": "Fixture",
                "connector": "rss",
                "url": "https://publisher.example/feed",
                "enabled": True,
                "permission": {
                    "terms_url": "https://publisher.example/terms",
                    "basis": "A synthetic fixture permits this defensive transport test.",
                    "reviewed_on": "2025-08-01",
                    "content": "metadata",
                },
            }
        )
        async with httpx.AsyncClient(transport=httpx.MockTransport(response)) as client:
            publisher = PublisherHTTP(
                client, "NXTBot/fixture", reserve, cooldown, verify_host=resolve
            )
            result = await publisher.get(source, source.url)
            assert result.body == b"Fixture"

    asyncio.run(check())
    assert calls == ["/robots.txt", "/feed"]


def test_request_correlation_logs_a_route_template_without_query_text(caplog):
    caplog.set_level("INFO", logger="nxt.telemetry")
    request_id = str(uuid4())
    with TestClient(create_app(Settings(mode="demo", _env_file=None))) as client:
        response = client.get(
            "/v1/stories?q=private-fixture-search", headers={"X-Request-ID": request_id}
        )
        assert response.headers["X-Request-ID"] == request_id
        generated = client.get("/health", headers={"X-Request-ID": "invalid fixture"}).headers[
            "X-Request-ID"
        ]
        assert UUID(generated).int != 0
    records = [
        json.loads(record.message) for record in caplog.records if record.name == "nxt.telemetry"
    ]
    assert records[0]["route"] == "/v1/stories"
    assert records[0]["request_id"] == request_id
    assert "private-fixture-search" not in caplog.text


def test_otlp_uses_hex_trace_ids_and_bounded_redacted_spans():
    exporter = TraceExporter(
        Settings(otlp_traces_url="https://collector.example.test/v1/traces", _env_file=None),
        "nxt-test",
    )
    trace_id = uuid4()
    for _ in range(260):
        exporter.span(
            "classification", trace_id, time_ns(), fields={"nxt.stage.outcome": "completed"}
        )
    span = exporter.queue.get_nowait()
    assert span["traceId"] == trace_id.hex
    assert len(span["spanId"]) == 16
    assert span["attributes"] == [
        {"key": "nxt.stage.outcome", "value": {"stringValue": "completed"}}
    ]
    assert exporter.dropped == 4


def test_otlp_dispatches_the_recorded_span_to_the_configured_collector():
    seen = []

    def collector(request):
        assert str(request.url) == "https://collector.example.test/v1/traces"
        seen.append(json.loads(request.content))
        return httpx.Response(200, json={})

    async def send():
        exporter = TraceExporter(
            Settings(otlp_traces_url="https://collector.example.test/v1/traces", _env_file=None),
            "nxt-test",
            transport=httpx.MockTransport(collector),
        )
        async with exporter.run():
            exporter.span("workflow", uuid4(), time_ns(), fields={"nxt.stage.outcome": "ready"})

    asyncio.run(send())
    trace = seen[0]["resourceSpans"][0]
    assert trace["resource"]["attributes"][0]["value"]["stringValue"] == "nxt-test"
    assert trace["scopeSpans"][0]["spans"][0]["name"] == "workflow"
