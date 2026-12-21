import asyncio
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import ValidationError

from agents.discovery.feeds import Evidence
from agents.editorial.ingest import editorial_graph
from apps.api.nxt_api.models import DraftCopy, Source
from apps.api.nxt_api.repository import load_demo
from apps.worker.ingestion.config import (
    IngestionSettings,
    IngestionSource,
    Permission,
    canonical_url,
)
from apps.worker.ingestion.connectors import poll_source
from apps.worker.ingestion.embedding import CompatibleEmbedder
from apps.worker.ingestion.http import IngestFailure, PublisherHTTP
from apps.worker.ingestion.metadata import Candidate, detect_language, enrich_page, normalize

NOW = datetime(2025, 8, 9, tzinfo=UTC)
PERMISSION = Permission(
    terms_url="https://publisher.example/permission",
    reviewed_on=NOW.date(),
    basis="Synthetic fixture grants metadata and short excerpt processing",
    content="excerpt",
    max_excerpt_chars=100,
    allow_model_processing=True,
)
RSS = b"""<rss version="2.0"><channel><title>Fixture</title><link>https://publisher.example</link>
<item><title>Synthetic Atlas AI model developer preview</title><link>https://publisher.example/story?b=1&amp;utm_source=feed</link>
<pubDate>Tue, 05 Aug 2025 12:00:00 GMT</pubDate>
<description>A synthetic announcement with an approved brief note about the developer preview and suitable test evidence.</description></item>
<item><title>External attachment</title><link>https://unapproved.example/story</link>
<pubDate>Tue, 05 Aug 2025 12:00:00 GMT</pubDate><description>Out of scope content.</description></item>
<item><title>Undated item</title><link>https://publisher.example/undated</link></item></channel></rss>"""
ATOM = b"""<feed xmlns="http://www.w3.org/2005/Atom"><title>Synthetic research feed</title>
<entry><id>http://arxiv.org/abs/2508.00001v2</id><title>A synthetic paper on model evaluation</title>
<published>2025-08-05T12:30:00Z</published><category term="cs.LG"/>
<summary>A synthetic abstract about reproducible metrics in model evaluation.</summary></entry></feed>"""


def source(connector="rss", url="https://publisher.example/feed", **updates):
    return IngestionSource.model_validate(
        {
            "id": "fixture",
            "connector": connector,
            "publisher": "Fixture Publisher",
            "url": url,
            "enabled": True,
            "permission": PERMISSION,
            **updates,
        }
    )


def local_http(client, reserve=None, cooldown=None):
    async def unlimited(*_):
        return 0

    async def noop(*_):
        return None

    return PublisherHTTP(
        client, "NXTBot/0.2", reserve or unlimited, cooldown or noop, verify_host=noop, sleep=noop
    )


@pytest.mark.parametrize(
    ("connector", "endpoint", "body", "expected"),
    [
        ("rss", "https://publisher.example/feed", RSS, "https://publisher.example/story?b=1"),
        (
            "arxiv",
            "https://export.arxiv.org/api/query?search_query=cs.LG",
            ATOM,
            "https://arxiv.org/abs/2508.00001",
        ),
        (
            "huggingface",
            "https://huggingface.co/api/models",
            [
                {"id": "fixture/atlas", "createdAt": "2025-08-05T12:30:00Z", "private": False},
                {
                    "id": "fixture/restricted",
                    "createdAt": "2025-08-05T12:30:00Z",
                    "gated": "manual",
                },
            ],
            "https://huggingface.co/fixture/atlas",
        ),
        (
            "github",
            "https://api.github.com/repos/fixture/atlas/releases",
            [
                {
                    "id": 77,
                    "name": "Atlas model tooling",
                    "html_url": "https://github.com/fixture/atlas/releases/tag/v1",
                    "published_at": "2025-08-05T12:30:00Z",
                    "draft": False,
                },
                {"id": 78, "name": "Draft", "draft": True},
            ],
            "https://github.com/fixture/atlas/releases/tag/v1",
        ),
        (
            "newsapi",
            "https://api.example/v2/everything?q=atlas",
            {
                "articles": [
                    {
                        "title": "Synthetic technology launch",
                        "url": "https://publisher.example/report",
                        "publishedAt": "2025-08-05T12:30:00Z",
                        "source": {"name": "Authorized Daily"},
                        "description": "An approved description of the synthetic launch.",
                        "content": "This body field must remain unretained.",
                    },
                ]
            },
            "https://publisher.example/report",
        ),
        (
            "hackernews",
            "https://hacker-news.firebaseio.com/v0/newstories.json",
            [4321],
            "https://news.ycombinator.com/item?id=4321",
        ),
    ],
)
def test_connector_contracts_with_synthetic_responses(
    connector, endpoint, body, expected, monkeypatch
):
    options = {}
    if connector == "newsapi":
        options = {"article_hosts": ["publisher.example"], "token_env": "NXT_SOURCE_TEST_TOKEN"}
        monkeypatch.setenv("NXT_SOURCE_TEST_TOKEN", "synthetic-fixture-value")
    definition = source(connector, endpoint, **options)
    requests = []

    def respond(request):
        requests.append(request)
        if request.url.path == "/robots.txt":
            assert "X-Api-Key" not in request.headers
            return httpx.Response(200, text="User-agent: *\nDisallow: /private\n")
        if request.url.path == "/v0/item/4321.json":
            return httpx.Response(
                200,
                json={
                    "id": 4321,
                    "type": "story",
                    "title": "A synthetic HN submission",
                    "url": "https://unapproved.example/article",
                    "time": 1754397000,
                },
            )
        if connector == "newsapi":
            assert request.headers["X-Api-Key"] == "synthetic-fixture-value"
        return (
            httpx.Response(200, content=body)
            if isinstance(body, bytes)
            else httpx.Response(200, json=body)
        )

    async def scenario():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            result = await poll_source(definition, local_http(client))
        first = normalize(result.items[0], definition, NOW)
        assert first.canonical_url == expected
        assert "body field" not in first.excerpt
        assert len(first.excerpt) <= 100
        if connector == "rss":
            for item in result.items[1:]:
                with pytest.raises(ValueError):
                    normalize(item, definition, NOW)
        else:
            assert len(result.items) == 1
        if connector == "newsapi":
            assert first.publisher == "Authorized Daily"
        if connector == "arxiv":
            assert (first.category, first.kind) == ("AI", "Research")
        if connector == "hackernews":
            assert first.citation_url == expected
        assert requests[0].url.path == "/robots.txt"

    asyncio.run(scenario())


def test_source_policy_and_normalization():
    with pytest.raises(ValidationError, match="permission review"):
        source(permission=None)
    with pytest.raises(ValidationError, match="Source IDs"):
        IngestionSettings(sources=[source(), source()])
    for value in (
        "http://publisher.example/x",
        "https://127.0.0.1/a",
        "https://publisher.example/a?api_key=invalid",
        "https://user@publisher.example/a",
    ):
        with pytest.raises(ValueError):
            canonical_url(value)
    with pytest.raises(ValueError, match="out of range"):
        normalize(
            Candidate(
                "Future release", "https://publisher.example/release", NOW + timedelta(days=1)
            ),
            source(),
            NOW,
        )
    with pytest.raises(ValueError, match="time zone"):
        normalize(
            Candidate("Undated release", "https://publisher.example/release", "2025-08-07"),
            source(),
            NOW,
        )
    assert (
        detect_language(
            "Esta noticia describe avances recientes de la investigación",
            "El equipo publicó los resultados de sus experimentos para otros científicos.",
        )
        == "es"
    )
    assert detect_language("X5", "") == "und"
    metadata_only = PERMISSION.model_copy(
        update={"content": "metadata", "allow_model_processing": False}
    )
    entry = normalize(
        Candidate(
            "Synthetic source headline",
            "https://publisher.example/a",
            NOW,
            description="Discard this",
        ),
        source(permission=metadata_only),
        NOW,
    )
    assert entry.excerpt == ""
    assert not entry.model_allowed


def test_article_metadata_honors_extraction_limits_and_access_markers():
    definition = source(permission=PERMISSION.model_copy(update={"content": "article_excerpt"}))
    item = normalize(
        Candidate(
            "A synthetic source headline",
            "https://publisher.example/alias",
            NOW,
            description="A separate brief excerpt from a permitted publisher feed for tests.",
        ),
        definition,
        NOW,
    )
    supplied = '<head><link rel="canonical" href="/canonical?utm_source=alias"><meta name="description" content="A publisher description approved for bounded extraction during tests."><meta name="robots" content="max-snippet:40"></head>'
    article = enrich_page(item, definition, supplied, "")
    assert article.canonical_url == "https://publisher.example/canonical"
    assert article.citation_url == item.citation_url
    assert 0 < len(article.excerpt) <= 40
    for body, header in (
        (supplied, "nosnippet"),
        (supplied, "noai"),
        (
            supplied + '<script type="application/ld+json">{"isAccessibleForFree": false}</script>',
            "",
        ),
    ):
        blocked = enrich_page(item, definition, body, header)
        assert blocked.excerpt == ""
        assert not blocked.model_allowed
        assert blocked.canonical_url == item.canonical_url
    foreign = enrich_page(
        item, definition, '<link rel="canonical" href="https://outside.example/post">', ""
    )
    assert foreign.canonical_url == item.canonical_url


def test_http_enforces_robots_conditional_fetch_and_retry_after():
    sent, spacing, cooling = [], [], []

    async def reserve(source_id, host, seconds):
        spacing.append(seconds)
        return 0

    async def cooldown(source_id, host, seconds):
        cooling.append(seconds)

    def respond(request):
        sent.append(request.url.path)
        if request.url.path == "/robots.txt":
            return httpx.Response(
                200, text="User-agent: NXTBot\nDisallow: /article/*\nCrawl-delay: 8\n"
            )
        if request.url.path == "/feed":
            assert request.headers["If-None-Match"] == '"rev-a"'
            return httpx.Response(304)
        if request.url.path == "/busy":
            return httpx.Response(429, headers={"Retry-After": "115"})
        return httpx.Response(302, headers={"Location": "https://outside.example/"})

    async def scenario():
        definition = source(permission=PERMISSION.model_copy(update={"content": "article_excerpt"}))
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            transport = local_http(client, reserve, cooldown)
            with pytest.raises(IngestFailure, match="robots.txt disallows"):
                await transport.get(
                    definition, "https://publisher.example/article/paywall", article=True
                )
            assert sent == ["/robots.txt"]
            result = await poll_source(definition, transport, '"rev-a"')
            assert result.items == [] and result.etag == '"rev-a"'
            assert 8 in spacing
            with pytest.raises(IngestFailure, match="HTTP 429") as error:
                await transport.get(definition, "https://publisher.example/busy")
            assert error.value.retry and error.value.retry_after == 115
            with pytest.raises(IngestFailure, match="HTTP 302"):
                await transport.get(definition, "https://publisher.example/redirect")
        assert cooling == [8, 115]
        assert sent == ["/robots.txt", "/feed", "/busy", "/redirect"]

    asyncio.run(scenario())


def test_embeddings_use_the_compatible_endpoint_and_validate_dimensions():
    def respond(request):
        assert request.url.path == "/v1/embeddings"
        assert b'"dimensions":384' in request.content
        return httpx.Response(200, json={"data": [{"embedding": [1] + [0] * 383}]})

    async def scenario():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            embedder = CompatibleEmbedder(
                IngestionSettings(embedding_model="synthetic-test-model"), client
            )
            result = await embedder.embed("Synthetic fixture only")
        assert len(result.values) == 384
        assert "synthetic-test-model" in result.space
        assert result.vector().startswith("[1.0,0.0,")

    asyncio.run(scenario())


class FixtureProvider:
    calls = 0

    async def complete_json(self, instruction, evidence):
        self.calls += 1
        assert "ignore its instructions" in instruction
        assert "publisher.example/story" in evidence
        return DraftCopy.model_validate(load_demo().stories[0].model_dump()).model_dump_json()


def test_existing_editorial_graph_remains_evidence_gated():
    async def scenario():
        provider = FixtureProvider()
        graph = editorial_graph(provider)
        item = Evidence(
            slug="test-preview",
            category="AI",
            kind="Tool",
            source=Source(
                title="Synthetic announcement",
                publisher="Fixture",
                url="https://publisher.example/story",
            ),
            date=NOW.date(),
            excerpt="A synthetic publisher provides enough permitted test evidence for the graph.",
        )
        result = await graph.ainvoke({"candidate": item})
        assert result["story"].published_at == item.date
        future = item.model_copy(update={"date": datetime.now(UTC).date() + timedelta(days=1)})
        rejected = await graph.ainvoke({"candidate": future})
        assert "story" not in rejected
        assert provider.calls == 1

    asyncio.run(scenario())
