import asyncio
import logging
from contextlib import suppress
from datetime import UTC, datetime

from psycopg import Error as DatabaseError
from psycopg_pool import PoolTimeout

from agents.discovery.feeds import Evidence
from apps.api.nxt_api.models import Source
from apps.api.nxt_api.providers import ProviderError

from .config import IngestionSource
from .connectors import poll_source
from .embedding import Embedder
from .http import IngestFailure, PublisherHTTP
from .metadata import Article, approved_link, enrich_page, normalize
from .queue import LEASE_SECONDS, Job
from .storage import IngestionStore

logger = logging.getLogger("nxt.ingestion")


class IngestionWorker:
    def __init__(
        self,
        store: IngestionStore,
        sources: list[IngestionSource],
        http: PublisherHTTP,
        *,
        embedder: Embedder | None = None,
        draft_graph=None,
    ):
        self.store = store
        self.sources = {source.id: source for source in sources}
        self.http = http
        self.embedder = embedder
        self.draft_graph = draft_graph

    async def drain(self, source_id: str | None = None) -> int:
        processed = 0
        while job := await self.store.claim(source_id=source_id):
            await self._run_with_lease(job)
            processed += 1
        return processed

    async def _run_with_lease(self, job: Job) -> None:
        task = asyncio.create_task(self._run(job))
        try:
            while not task.done():
                finished, _ = await asyncio.wait({task}, timeout=LEASE_SECONDS / 3)
                if not finished and not await self.store.renew(job):
                    return
            await task
        finally:
            if not task.done():
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task

    async def _run(self, job: Job) -> None:
        try:
            source = self.sources.get(job.source_id)
            if source is None or not source.enabled or source.permission is None:
                raise IngestFailure("source_disabled", "Source access is disabled")
            if job.kind == "fetch":
                await self._fetch(job, source)
            elif job.kind == "article":
                await self._process(job, source)
            else:
                await self._draft(job)
        except IngestFailure as error:
            await self.store.fail(job, error)
            logger.warning("Source %s, job %d: %s", job.source_id, job.id, error.code)
        except ProviderError:
            await self.store.fail(
                job,
                IngestFailure("editorial_provider", "The editorial provider failed", retry=True),
            )
        except ValueError:
            await self.store.fail(
                job, IngestFailure("invalid_payload", "The processing payload failed validation")
            )
        except (DatabaseError, PoolTimeout):
            raise
        except Exception as error:
            logger.error("Source %s, job %d: %s", job.source_id, job.id, type(error).__name__)
            await self.store.fail(
                job,
                IngestFailure(
                    "unexpected_processing", "Processing failed unexpectedly", retry=True
                ),
            )

    async def _fetch(self, job: Job, source: IngestionSource) -> None:
        validators = await self.store.validators(source.id)
        result = await poll_source(source, self.http, *validators)
        now = datetime.now(UTC)
        accepted = []
        rejected = 0
        for item in result.items:
            try:
                accepted.append(normalize(item, source, now))
            except ValueError:
                rejected += 1
        await self.store.finish_poll(job, result, accepted, rejected)

    async def _process(self, job: Job, source: IngestionSource) -> None:
        item = Article.model_validate(job.payload)
        assert source.permission is not None
        article = item.model_copy(
            update={
                "canonical_url": approved_link(item.canonical_url, source),
                "citation_url": approved_link(item.citation_url, source),
                "excerpt": item.excerpt[: source.permission.max_excerpt_chars]
                if source.permission.content != "metadata"
                else "",
                "model_allowed": item.model_allowed and source.permission.allow_model_processing,
            }
        )
        enrich = await self.store.needs_enrichment(source, article)
        if enrich and source.permission.content == "article_excerpt":
            response = await self.http.get(
                source,
                article.canonical_url,
                article=True,
                accept="text/html, application/xhtml+xml",
            )
            if "html" not in response.headers.get("content-type", "").lower():
                raise IngestFailure(
                    "article_format", "The publisher did not return an HTML article"
                )
            article = enrich_page(
                article,
                source,
                response.body.decode("utf-8", errors="replace"),
                response.headers.get("x-robots-tag", ""),
            )
            enrich = await self.store.needs_enrichment(source, article)
        vector = None
        if enrich and self.embedder and article.model_allowed:
            vector = await self.embedder.embed(f"{article.title}\n{article.excerpt}")
        await self.store.finish_article(
            job, source, article, vector, draft_enabled=self.draft_graph is not None
        )

    async def _draft(self, job: Job) -> None:
        cluster_id = job.payload.get("cluster_id")
        if type(cluster_id) is not int or cluster_id <= 0:
            raise ValueError("Invalid draft cluster")
        if self.draft_graph is None:
            raise IngestFailure(
                "editorial_disabled", "A configured editorial provider is required to draft"
            )
        row = await self.store.draft_input(cluster_id)
        if not row:
            await self.store.finish_draft(job, None, None, "")
            return
        evidence = Evidence(
            slug=f"event-{cluster_id}",
            category=row["category"],
            kind=row["kind"],
            source=Source(
                title=row["title"],
                publisher=row["publisher"],
                author=row["author"],
                url=row["canonical_url"],
            ),
            date=row["published_at"].date(),
            excerpt=row["excerpt"],
            is_primary=row["is_primary"],
        )
        result = await self.draft_graph.ainvoke({"candidate": evidence})
        story = result.get("story")
        if story:
            evidence_links = await self.store.citations(cluster_id, evidence.source.url)
            story = story.model_copy(update={"sources": [evidence.source, *evidence_links]})
        await self.store.finish_draft(job, story, row["id"], evidence.excerpt)
