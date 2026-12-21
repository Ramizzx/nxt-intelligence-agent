import asyncio
import re
from datetime import UTC, datetime

from apps.worker.ingestion.config import IngestionSource
from apps.worker.ingestion.http import IngestFailure, PublisherHTTP
from apps.worker.ingestion.metadata import Candidate as ArticleCandidate
from apps.worker.ingestion.metadata import approved_link, enrich_page, normalize

from .config import IntelligenceSettings, ResearchTarget, title_matches
from .schemas import Candidate, LedgerEntry

INJECTION = re.compile(
    r"(?:\b(?:ignore|override|disregard)\b.{0,60}\b(?:instructions?|prompt|rules)\b"
    r"|\b(?:system|developer)\s+(?:prompt|message)\s*:"
    r"|\[(?:/?INST|/?SYS)\]|<\|(?:system|assistant|developer)\|>)",
    re.I | re.S,
)


def screen(entry: LedgerEntry) -> LedgerEntry:
    if INJECTION.search(" ".join((entry.title, entry.publisher, entry.excerpt))):
        return entry.model_copy(update={"status": "quarantined", "excerpt": ""})
    return entry


class Research:
    def __init__(
        self, config: IntelligenceSettings, sources: list[IngestionSource], http: PublisherHTTP
    ):
        self.config = config
        self.sources = {source.id: source for source in sources}
        self.http = http

    def targets(
        self, candidate: Candidate, as_of: datetime
    ) -> list[tuple[ResearchTarget, IngestionSource, str]]:
        results = []
        for target in self.config.research_targets:
            source = self.sources.get(target.source_id)
            if not (
                source
                and source.enabled
                and source.permission
                and source.permission.allow_model_processing
                and source.permission.content == "article_excerpt"
                and title_matches(candidate.title, candidate.category, target, as_of)
            ):
                continue
            try:
                address = approved_link(target.url, source)
            except ValueError:
                continue
            results.append((target, source, address))
        return results

    async def __call__(
        self, candidate: Candidate, archive: list[LedgerEntry], as_of: datetime
    ) -> tuple[list[LedgerEntry], int]:
        seen = {entry.url for entry in archive}
        targets = []
        for target, source, url in self.targets(candidate, as_of):
            if url not in seen:
                targets.append((target, source, url))
                seen.add(url)
        targets = targets[: min(self.config.max_fetches, self.config.max_sources - 1)]
        ledger = [screen(entry) for entry in archive[: self.config.max_sources - len(targets)]]
        fetches = 0
        for target, source, url in targets:
            fetches += 1
            entry = await self.fetch(target, source, url, as_of)
            if all(item.url != entry.url for item in ledger):
                ledger.append(screen(entry))
        return [
            entry.model_copy(update={"id": f"s{index}"}) for index, entry in enumerate(ledger, 1)
        ], fetches

    async def fetch(
        self, target: ResearchTarget, source: IngestionSource, url: str, as_of: datetime
    ) -> LedgerEntry:
        entry = LedgerEntry(
            id="",
            source_id=source.id,
            url=url,
            title=target.title,
            publisher=source.publisher,
            role=target.role,
            primary=source.primary,
            priority=source.priority,
            published_at=target.published_at,
            retrieved_at=datetime.now(UTC),
            status="unavailable",
            excerpt="",
        )
        try:
            async with asyncio.timeout(self.config.research_timeout_seconds):
                response = await self.http.get(
                    source, url, article=True, accept="text/html, application/xhtml+xml"
                )
            if "html" not in response.headers.get("content-type", "").casefold():
                return entry
            article = normalize(
                ArticleCandidate(target.title, url, target.published_at), source, as_of
            )
            article = enrich_page(
                article,
                source,
                response.body.decode("utf-8", errors="replace"),
                response.headers.get("x-robots-tag", ""),
            )
            excerpt = article.excerpt if article.model_allowed else ""
            return entry.model_copy(
                update={
                    "excerpt": excerpt,
                    "url": article.canonical_url,
                    "status": "retrieved" if len(excerpt) >= 40 else "metadata_only",
                }
            )
        except (IngestFailure, TimeoutError, ValueError):
            return entry
