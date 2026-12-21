import re
from datetime import UTC, date, datetime
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import NAMESPACE_URL, uuid5

import feedparser
import httpx
from pydantic import BaseModel

from apps.api.nxt_api.models import Category, Source, StoryKind
from apps.api.nxt_api.settings import Feed

MAX_FEED_BYTES = 2_000_000
MAX_ITEMS = 12


class Evidence(BaseModel):
    slug: str
    category: Category
    kind: StoryKind
    source: Source
    date: date
    excerpt: str


class TextOnly(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def text_only(value: str) -> str:
    parser = TextOnly()
    parser.feed(value)
    parser.close()
    return " ".join(" ".join(parser.parts).split())


def discover(raw: bytes, feed: Feed) -> list[Evidence]:
    allowed = {urlsplit(feed.url).hostname, *(host.lower() for host in feed.source_hosts)}
    evidence = []
    for item in feedparser.parse(raw).entries[:MAX_ITEMS]:
        url = urlsplit(item.get("link", ""))
        stamp = item.get("published_parsed")
        title = text_only(item.get("title", ""))[:220]
        excerpt = text_only(item.get("summary", ""))[:6000]
        if (
            url.scheme != "https"
            or url.hostname not in allowed
            or url.username
            or url.password
            or not stamp
            or not title
            or len(excerpt) < 40
        ):
            continue
        date_published = datetime(*stamp[:6], tzinfo=UTC).date()
        if date_published > datetime.now(UTC).date():
            continue
        query = [
            (key, value)
            for key, value in parse_qsl(url.query, keep_blank_values=True)
            if not key.lower().startswith("utm_") and key.lower() != "fbclid"
        ]
        address = urlunsplit(
            (url.scheme, url.netloc.lower(), url.path or "/", urlencode(query), "")
        )
        if len(address) > 2000:
            continue
        prefix = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:72].rstrip("-") or "story"
        slug = f"{prefix}-{uuid5(NAMESPACE_URL, address).hex[:12]}"
        evidence.append(
            Evidence(
                slug=slug,
                category=feed.category,
                kind=feed.kind,
                date=date_published,
                source=Source(title=title, publisher=feed.publisher, url=address),
                excerpt=excerpt,
            )
        )
    return evidence


async def fetch_feed(client: httpx.AsyncClient, feed: Feed) -> list[Evidence]:
    raw = bytearray()
    async with client.stream("GET", feed.url, follow_redirects=False) as response:
        response.raise_for_status()
        async for chunk in response.aiter_bytes():
            raw.extend(chunk)
            if len(raw) > MAX_FEED_BYTES:
                raise ValueError("Feed exceeded the response size limit")
    return discover(bytes(raw), feed)
