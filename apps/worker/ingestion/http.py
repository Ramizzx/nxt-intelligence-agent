import asyncio
import ipaddress
import socket
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from time import monotonic
from urllib.parse import urlsplit

import httpx
from protego import Protego

from .config import IngestionSource, canonical_url

MAX_RESPONSE_BYTES = 2_000_000
MAX_ROBOTS_BYTES = 512_000
MAX_RATE_WAIT = 65.0
BOT = "NXTBot"


class IngestFailure(Exception):
    def __init__(self, code: str, message: str, *, retry: bool = False, retry_after: float = 0):
        super().__init__(message)
        self.code = code
        self.retry = retry
        self.retry_after = retry_after


@dataclass(frozen=True)
class Response:
    body: bytes
    headers: httpx.Headers
    status: int


def retry_after(headers: httpx.Headers, now: datetime) -> float:
    value = headers.get("retry-after", "")
    if value.isascii() and value.isdigit() and len(value) <= 10:
        return float(value)
    try:
        date = parsedate_to_datetime(value)
        return max(0, (date.astimezone(UTC) - now).total_seconds())
    except (ValueError, TypeError, OverflowError):
        return 0


async def require_public_dns(host: str) -> str:
    try:
        entries = await asyncio.wait_for(
            asyncio.get_running_loop().getaddrinfo(host, 443, type=socket.SOCK_STREAM),
            timeout=5,
        )
    except (OSError, TimeoutError) as error:
        raise IngestFailure("dns", "Could not resolve publisher DNS", retry=True) from error
    if not entries or any(not ipaddress.ip_address(item[4][0]).is_global for item in entries):
        raise IngestFailure("address_blocked", "Publisher DNS returned a non-public address")
    # Prefer IPv4 where available for hosts with partially deployed IPv6.
    return min(
        (item[4][0] for item in entries), key=lambda item: ipaddress.ip_address(item).version
    )


class PublisherHTTP:
    def __init__(
        self,
        client: httpx.AsyncClient,
        user_agent: str,
        reserve: Callable[[str, str, float], Awaitable[float]],
        cooldown: Callable[[str, str, float], Awaitable[None]],
        *,
        verify_host: Callable[[str], Awaitable[str | None]] = require_public_dns,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ):
        self.client = client
        self.user_agent = user_agent
        self.reserve = reserve
        self.cooldown = cooldown
        self.verify_host = verify_host
        self.sleep = sleep
        self.robots: dict[str, tuple[float, Protego]] = {}

    async def get(
        self,
        source: IngestionSource,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        article: bool = False,
        accept: str = "*/*",
        allow_not_modified: bool = False,
    ) -> Response:
        if not source.enabled or source.permission is None:
            raise IngestFailure("source_disabled", "Source access is disabled")
        try:
            address = canonical_url(url)
        except ValueError as error:
            raise IngestFailure("url_invalid", "The publisher URL is invalid") from error
        host = urlsplit(address).netloc
        if host not in (source.link_hosts if article else {source.endpoint_host}):
            raise IngestFailure("host_blocked", "The publisher host is outside the approved scope")
        if article and source.permission.content != "article_excerpt":
            raise IngestFailure("content_scope", "Article page access has not been approved")
        if article and headers:
            raise IngestFailure("article_headers", "Article requests use the public access path")
        rules = await self._robots(source, host)
        if not rules.can_fetch(address, BOT):
            raise IngestFailure("robots_denied", "The publisher's robots.txt disallows this URL")
        request_rate = rules.request_rate(BOT)
        spacing = self._spacing(source, rules)
        if rules.visit_time(BOT) or (request_rate and request_rate.start_time):
            raise IngestFailure("robots_window", "This source requires a robots access window")
        return await self._send(
            source,
            address,
            spacing,
            MAX_RESPONSE_BYTES,
            {"Accept": accept, **(headers or {})},
            allow_not_modified=allow_not_modified,
        )

    async def _robots(self, source: IngestionSource, host: str) -> Protego:
        cached = self.robots.get(host)
        if cached and cached[0] > monotonic():
            return cached[1]
        response = await self._send(
            source,
            f"https://{host}/robots.txt",
            source.spacing,
            MAX_ROBOTS_BYTES,
            {"Accept": "text/plain"},
            allow_missing=True,
        )
        # A successful HTML login or challenge page is not a robots policy.
        if response.body.lstrip().startswith(b"<"):
            raise IngestFailure(
                "robots_unreadable", "The publisher's robots response was not plain text"
            )
        rules = Protego.parse(response.body.decode("utf-8-sig", errors="replace"))
        self.robots[host] = (monotonic() + 1800, rules)
        spacing = self._spacing(source, rules)
        if spacing > source.spacing:
            await self.cooldown(source.id, host, spacing)
        return rules

    @staticmethod
    def _spacing(source: IngestionSource, rules: Protego) -> float:
        rate = rules.request_rate(BOT)
        interval = rate.seconds / rate.requests if rate and rate.requests > 0 else 0
        return max(source.spacing, rules.crawl_delay(BOT) or 0, interval)

    async def _send(
        self,
        source: IngestionSource,
        url: str,
        spacing: float,
        size: int,
        headers: dict[str, str],
        *,
        allow_missing: bool = False,
        allow_not_modified: bool = False,
    ) -> Response:
        host = urlsplit(url).netloc
        deadline = monotonic() + MAX_RATE_WAIT
        while wait := await self.reserve(source.id, host, spacing):
            if monotonic() + wait > deadline:
                raise IngestFailure(
                    "source_throttled",
                    "Source request budget is paused",
                    retry=True,
                    retry_after=wait,
                )
            await self.sleep(wait)
        approved_ip = await self.verify_host(host)
        request = httpx.Request("GET", url, headers={"User-Agent": self.user_agent, **headers})
        if approved_ip:
            request.url = request.url.copy_with(host=approved_ip)
            request.headers["Host"] = host
            request.headers["Connection"] = "close"
            request.extensions["sni_hostname"] = host
        try:
            async with asyncio.timeout(30):
                return await self._read(
                    source, host, request, size, allow_missing, allow_not_modified
                )
        except (httpx.HTTPError, TimeoutError) as error:
            raise IngestFailure(
                "transport", "The publisher connection failed", retry=True
            ) from error

    async def _read(
        self, source, host, request, size, allow_missing, allow_not_modified
    ) -> Response:
        response = await self.client.send(request, stream=True, follow_redirects=False)
        try:
            status = response.status_code
            headers = response.headers
            if (allow_missing and status in (404, 410)) or (allow_not_modified and status == 304):
                return Response(b"", headers, status)
            if not 200 <= status < 300:
                now = datetime.now(UTC)
                after = retry_after(headers, now)
                limited = status == 429 or (
                    status == 403 and headers.get("x-ratelimit-remaining") == "0"
                )
                if limited:
                    reset = headers.get("x-ratelimit-reset", "")
                    if reset.isascii() and reset.isdigit() and len(reset) <= 12:
                        after = max(after, int(reset) - now.timestamp())
                    after = max(after, 60)
                    await self.cooldown(source.id, host, after)
                raise IngestFailure(
                    "rate_limited" if limited else "publisher_http",
                    f"Publisher returned HTTP {status}",
                    retry=limited or status in (408, 425) or status >= 500,
                    retry_after=after,
                )
            body = bytearray()
            async for chunk in response.aiter_bytes():
                body.extend(chunk)
                if len(body) > size:
                    raise IngestFailure(
                        "response_size", "The publisher response exceeded the size limit"
                    )
            return Response(bytes(body), headers, status)
        finally:
            await response.aclose()
