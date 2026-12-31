import asyncio
import json
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from contextvars import ContextVar
from time import perf_counter_ns, time_ns
from uuid import UUID, uuid4

import httpx
from starlette.datastructures import Headers, MutableHeaders

from .settings import Settings

logger = logging.getLogger("nxt.telemetry")


def log_event(event: str, **fields) -> None:
    logger.info(json.dumps({"event": event, **fields}, ensure_ascii=True, separators=(",", ":")))


def attributes(fields: dict) -> list[dict]:
    return [
        {
            "key": key,
            "value": {"intValue": str(value)} if type(value) is int else {"stringValue": value},
        }
        for key, value in fields.items()
    ]


current_exporter: ContextVar["TraceExporter | None"] = ContextVar(
    "nxt_trace_exporter", default=None
)
editorial_parent: ContextVar[str | None] = ContextVar("nxt_editorial_parent", default=None)


class TraceExporter:
    def __init__(
        self, settings: Settings, service: str, *, transport: httpx.AsyncBaseTransport | None = None
    ):
        self.endpoint = settings.otlp_traces_url
        self.bearer = settings.otlp_bearer_token
        self.service = service
        self.transport = transport
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=256)
        self.dropped = 0

    def span(
        self,
        name: str,
        trace_id: UUID,
        start: int,
        *,
        kind: int = 1,
        fields: dict,
        error: bool = False,
        span_id: str | None = None,
        parent: str | None = None,
    ):
        if not self.endpoint:
            return
        item = {
            "name": name,
            "traceId": trace_id.hex,
            "spanId": span_id or uuid4().hex[:16],
            "kind": kind,
            "startTimeUnixNano": str(start),
            "endTimeUnixNano": str(time_ns()),
            "attributes": attributes(fields),
            "status": {"code": 2 if error else 0},
        }
        if parent:
            item["parentSpanId"] = parent
        try:
            self.queue.put_nowait(item)
        except asyncio.QueueFull:
            self.dropped += 1
            if self.dropped == 1 or self.dropped % 100 == 0:
                log_event("telemetry_dropped", service=self.service, count=self.dropped)

    async def _send(self, client: httpx.AsyncClient) -> None:
        while True:
            batch = [await self.queue.get()]
            while len(batch) < 32 and not self.queue.empty():
                batch.append(self.queue.get_nowait())
            payload = {
                "resourceSpans": [
                    {
                        "resource": {"attributes": attributes({"service.name": self.service})},
                        "scopeSpans": [{"scope": {"name": "nxt"}, "spans": batch}],
                    }
                ]
            }
            try:
                response = await client.post(self.endpoint, json=payload)
                if not response.is_success:
                    log_event(
                        "telemetry_export_failed",
                        service=self.service,
                        status=response.status_code,
                        spans=len(batch),
                    )
            except httpx.HTTPError:
                log_event("telemetry_export_failed", service=self.service, spans=len(batch))
            finally:
                for _ in batch:
                    self.queue.task_done()

    @asynccontextmanager
    async def run(self) -> AsyncIterator[None]:
        token = current_exporter.set(self)
        try:
            if not self.endpoint:
                yield
                return
            headers = (
                {"Authorization": f"Bearer {self.bearer.get_secret_value()}"} if self.bearer else {}
            )
            async with httpx.AsyncClient(
                timeout=2,
                follow_redirects=False,
                trust_env=False,
                headers=headers,
                transport=self.transport,
            ) as client:
                task = asyncio.create_task(self._send(client))
                try:
                    yield
                finally:
                    with suppress(TimeoutError):
                        async with asyncio.timeout(2):
                            await self.queue.join()
                    task.cancel()
                    with suppress(asyncio.CancelledError):
                        await task
        finally:
            current_exporter.reset(token)


class RequestObservability:
    def __init__(self, app, exporter: TraceExporter):
        self.app = app
        self.exporter = exporter

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        raw_id = Headers(scope=scope).get("x-request-id", "")
        try:
            trace_id = UUID(raw_id) if len(raw_id) == 36 else uuid4()
            if trace_id.int == 0:
                trace_id = uuid4()
        except ValueError:
            trace_id = uuid4()
        scope.setdefault("state", {})["request_id"] = str(trace_id)
        status = 500
        started_at = time_ns()
        start = perf_counter_ns()

        async def track(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                MutableHeaders(scope=message)["X-Request-ID"] = str(trace_id)
            await send(message)

        try:
            await self.app(scope, receive, track)
        finally:
            elapsed = (perf_counter_ns() - start) // 1_000_000
            route = getattr(scope.get("route"), "path", "unmatched")
            method = (
                scope["method"]
                if scope["method"] in {"GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"}
                else "OTHER"
            )
            log_event(
                "http_request",
                request_id=str(trace_id),
                method=method,
                route=route,
                status=status,
                duration_ms=elapsed,
            )
            self.exporter.span(
                f"{method} {route}",
                trace_id,
                started_at,
                kind=2,
                fields={
                    "http.request.method": method,
                    "http.route": route,
                    "http.response.status_code": status,
                },
                error=status >= 500,
            )
