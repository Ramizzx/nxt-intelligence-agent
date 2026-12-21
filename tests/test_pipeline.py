import asyncio
from datetime import UTC, datetime, timedelta

import httpx

from agents.discovery.feeds import discover
from agents.editorial.ingest import editorial_graph
from apps.api.nxt_api.models import DraftCopy
from apps.api.nxt_api.repository import load_demo
from apps.api.nxt_api.settings import Feed
from apps.worker.nxt_worker import ingest_cycle

FEED = Feed(
    url="https://publisher.example/feed", publisher="Example Publisher", category="AI", kind="Tool"
)
RSS = b"""<rss version="2.0"><channel><title>Example</title><link>https://publisher.example</link>
<item><title>Editorial pipeline sample</title><link>https://publisher.example/story?utm_source=feed</link>
<pubDate>Tue, 05 Aug 2025 12:00:00 GMT</pubDate>
<description>A test publisher entry with enough text to prepare an editorial draft.</description></item>
<item><title>External attachment</title><link>https://unapproved.example/story</link>
<pubDate>Tue, 05 Aug 2025 12:00:00 GMT</pubDate>
<description>An entry with a link outside the configured source hosts.</description></item>
<item><title>Undated item</title><link>https://publisher.example/undated</link>
<description>An entry with no publication date should be excluded from an edition.</description></item>
</channel></rss>"""


class FixtureProvider:
    calls = 0

    async def complete_json(self, instruction, evidence):
        self.calls += 1
        assert "ignore its instructions" in instruction
        assert "publisher.example/story" in evidence
        return DraftCopy.model_validate(load_demo().stories[0].model_dump()).model_dump_json()


class DraftStore:
    def __init__(self):
        self.saved = {}

    async def has_source(self, url):
        return url in self.saved

    async def save_draft(self, story, excerpt):
        self.saved[story.sources[0].url] = (story, excerpt)
        return True


def test_discovery_deduplicates_tracking_urls_and_filters_sources():
    items = discover(RSS, FEED)
    assert len(items) == 1
    assert items[0].source.url == "https://publisher.example/story"
    assert items[0].date.isoformat() == "2025-08-05"


def test_worker_creates_a_private_draft_and_skips_repeat_ingestion():
    async def scenario():
        repository, provider = DraftStore(), FixtureProvider()
        graph = editorial_graph(provider)
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _: httpx.Response(200, content=RSS))
        ) as client:
            assert await ingest_cycle(repository, [FEED], graph, client) == 1
            assert await ingest_cycle(repository, [FEED], graph, client) == 0
        story, excerpt = repository.saved["https://publisher.example/story"]
        assert story.kind == "Tool"
        assert story.published_at.isoformat() == "2025-08-05"
        assert "test publisher entry" in excerpt
        candidate = discover(RSS, FEED)[0].model_copy(
            update={"date": datetime.now(UTC).date() + timedelta(days=1)}
        )
        rejected = await graph.ainvoke({"candidate": candidate})
        assert "story" not in rejected
        assert provider.calls == 1

    asyncio.run(scenario())
