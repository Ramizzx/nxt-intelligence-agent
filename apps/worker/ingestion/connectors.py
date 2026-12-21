import json
import os
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol
from urllib.parse import quote, urljoin, urlsplit

import feedparser
from dotenv import dotenv_values

from .config import IngestionSource, canonical_url
from .http import IngestFailure, PublisherHTTP, Response
from .metadata import Candidate


@dataclass(frozen=True)
class PollResult:
    items: list[Candidate]
    etag: str | None
    last_modified: str | None


class Connector(Protocol):
    async def poll(self, context: "PollContext") -> list[Candidate]: ...


def field(item: dict, key: str) -> str:
    value = item.get(key)
    return value if isinstance(value, str) else ""


def decode(response: Response):
    try:
        return json.loads(response.body)
    except (ValueError, UnicodeError) as error:
        raise IngestFailure(
            "invalid_json", "The publisher did not return valid JSON", retry=True
        ) from error


def records(payload, key: str | None = None) -> list:
    if key and isinstance(payload, dict):
        payload = payload.get(key)
    if not isinstance(payload, list):
        raise IngestFailure(
            "invalid_shape", "The publisher returned an unexpected data format", retry=True
        )
    return payload


def credential(source: IngestionSource) -> str:
    if not source.token_env:
        return ""
    token = os.environ.get(source.token_env) or dotenv_values(".env", interpolate=False).get(
        source.token_env
    )
    if not token or not token.isascii() or any(ord(char) <= 32 for char in token):
        raise IngestFailure(
            "credential_required", "The source's authorized API credential is missing or invalid"
        )
    return token


class PollContext:
    def __init__(
        self, source: IngestionSource, http: PublisherHTTP, etag: str | None, modified: str | None
    ):
        self.source = source
        self.http = http
        self.etag = etag
        self.modified = modified

    async def feed(self, *, auth: dict[str, str] | None = None, accept: str) -> Response:
        headers = dict(auth or {})
        if self.etag:
            headers["If-None-Match"] = self.etag
        if self.modified:
            headers["If-Modified-Since"] = self.modified
        response = await self.http.get(
            self.source,
            self.source.url,
            headers=headers,
            accept=accept,
            allow_not_modified=bool(self.etag or self.modified),
        )
        if response.status != 304:
            self.etag = self._validator(response.headers.get("etag"))
            self.modified = self._validator(response.headers.get("last-modified"))
        return response

    @staticmethod
    def _validator(value: str | None) -> str | None:
        return (
            value
            if value and value.isascii() and value.isprintable() and len(value) < 400
            else None
        )


class RSS:
    async def poll(self, context: PollContext) -> list[Candidate]:
        response = await context.feed(
            accept="application/rss+xml, application/atom+xml, application/xml, text/xml"
        )
        if response.status == 304:
            return []
        feed = feedparser.parse(response.body, resolve_relative_uris=False)
        if not feed.version:
            raise IngestFailure(
                "invalid_feed", "The publisher did not return RSS or Atom", retry=True
            )
        language = field(feed.feed, "language")
        result = []
        for item in feed.entries[: context.source.limit]:
            stamp = item.get("published_parsed")
            url = field(item, "link")
            if context.source.connector == "arxiv":
                url = re.sub(r"^http://(arxiv\.org/abs/)", r"https://\1", field(item, "id") or url)
                url = re.sub(r"v\d+$", "", url)
            try:
                published = datetime(*stamp[:6], tzinfo=UTC) if stamp else None
            except (TypeError, ValueError, OverflowError):
                published = None
            result.append(
                Candidate(
                    title=field(item, "title"),
                    url=urljoin(context.source.url, url) if url else "",
                    published=published,
                    external_id=url if context.source.connector == "arxiv" else field(item, "id"),
                    description=field(item, "summary"),
                    author=", ".join(
                        field(person, "name")
                        for person in item.get("authors", [])[:20]
                        if isinstance(person, dict) and field(person, "name")
                    )
                    or field(item, "author"),
                    language=field(item, "language") or language,
                    topics=tuple(field(tag, "term") for tag in item.get("tags", [])[:20]),
                )
            )
        return result


class NewsAPI:
    async def poll(self, context: PollContext) -> list[Candidate]:
        response = await context.feed(
            auth={"X-Api-Key": credential(context.source)}, accept="application/json"
        )
        if response.status == 304:
            return []
        return [
            Candidate(
                title=field(item, "title"),
                url=field(item, "url"),
                published=field(item, "publishedAt"),
                publisher=field(item["source"], "name")
                if isinstance(item.get("source"), dict)
                else "",
                description=field(item, "description"),
                author=field(item, "author"),
            )
            for item in records(decode(response), "articles")[: context.source.limit]
            if isinstance(item, dict)
        ]


class GitHub:
    async def poll(self, context: PollContext) -> list[Candidate]:
        token = credential(context.source)
        headers = {"X-GitHub-Api-Version": "2026-03-10"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
            endpoint = urlsplit(context.source.url)
            if not re.fullmatch(r"/repos/[^/]+/[^/]+/releases/?", endpoint.path):
                raise IngestFailure("github_scope", "Use a GitHub repository releases endpoint")
            repository = (
                f"https://{endpoint.netloc}{endpoint.path.rstrip('/').removesuffix('/releases')}"
            )
            info = decode(
                await context.http.get(
                    context.source,
                    repository,
                    headers=headers,
                    accept="application/vnd.github+json",
                )
            )
            if not isinstance(info, dict) or info.get("private") is not False:
                raise IngestFailure(
                    "github_private", "The repository is not confirmed to be public"
                )
        response = await context.feed(auth=headers, accept="application/vnd.github+json")
        if response.status == 304:
            return []
        return [
            Candidate(
                title=field(item, "name") or field(item, "tag_name"),
                url=field(item, "html_url"),
                published=field(item, "published_at"),
                external_id=str(item.get("id") or ""),
                description=field(item, "body"),
            )
            for item in records(decode(response))[: context.source.limit]
            if isinstance(item, dict) and not item.get("draft")
        ]


class HuggingFace:
    async def poll(self, context: PollContext) -> list[Candidate]:
        token = credential(context.source)
        response = await context.feed(
            auth={"Authorization": f"Bearer {token}"} if token else None,
            accept="application/json",
        )
        if response.status == 304:
            return []
        result = []
        for item in records(decode(response))[: context.source.limit]:
            if not isinstance(item, dict) or any(
                item.get(key) for key in ("private", "gated", "disabled")
            ):
                continue
            model_id = field(item, "id") or field(item, "modelId")
            if not re.fullmatch(r"[\w.-]+/[\w.-]+", model_id):
                continue
            result.append(
                Candidate(
                    title=f"{model_id} model repository",
                    url=f"https://huggingface.co/{quote(model_id)}",
                    published=field(item, "createdAt"),
                    external_id=model_id,
                    topics=(field(item, "pipeline_tag"),),
                )
            )
        return result


class HackerNews:
    async def poll(self, context: PollContext) -> list[Candidate]:
        # The list can stay unchanged while individual items are updated.
        context.etag = context.modified = None
        response = await context.feed(accept="application/json")
        stories: list[Candidate] = []
        host = urlsplit(context.source.url).netloc
        for item_id in records(decode(response))[: context.source.limit]:
            if type(item_id) is not int or not 0 < item_id < 2**63:
                continue
            detail = await context.http.get(
                context.source,
                f"https://{host}/v0/item/{item_id}.json",
                accept="application/json",
            )
            item = decode(detail)
            if (
                not isinstance(item, dict)
                or item.get("type") != "story"
                or item.get("dead")
                or item.get("deleted")
            ):
                continue
            discussion = f"https://news.ycombinator.com/item?id={item_id}"
            url = discussion
            try:
                original = canonical_url(field(item, "url"))
                if urlsplit(original).netloc in context.source.article_hosts:
                    url = original
            except ValueError:
                pass
            timestamp = item.get("time")
            stories.append(
                Candidate(
                    title=field(item, "title"),
                    url=url,
                    citation_url=discussion,
                    external_id=str(item_id),
                    published=datetime.fromtimestamp(timestamp, UTC)
                    if type(timestamp) is int and 0 < timestamp < 4_102_444_800
                    else None,
                )
            )
        return stories


CONNECTORS: dict[str, Connector] = {
    "rss": RSS(),
    "arxiv": RSS(),
    "newsapi": NewsAPI(),
    "github": GitHub(),
    "huggingface": HuggingFace(),
    "hackernews": HackerNews(),
}


async def poll_source(
    source: IngestionSource,
    http: PublisherHTTP,
    etag: str | None = None,
    modified: str | None = None,
) -> PollResult:
    context = PollContext(source, http, etag, modified)
    items = await CONNECTORS[source.connector].poll(context)
    return PollResult(items, context.etag, context.modified)
