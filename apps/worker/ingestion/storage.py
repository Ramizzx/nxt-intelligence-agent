import re
from datetime import timedelta
from hashlib import sha256

from apps.api.nxt_api.models import Source, Story
from apps.api.nxt_api.repository import insert_draft, select

from .config import IngestionSource
from .connectors import PollResult
from .embedding import Embedding
from .http import IngestFailure
from .metadata import Article
from .queue import Job, JobQueue

EVENT_WINDOW = timedelta(days=3)
DUPLICATE_SCORE = 0.96
CLUSTER_SCORE = 0.83
RELEASE_VERSION = re.compile(r"\b(gpt|claude|gemini|llama|qwen|iphone)\s*[- ]\s*(\d+(?:\.\d+)*)")


def conflicting_versions(left: str, right: str) -> bool:
    lhs = set(RELEASE_VERSION.findall(left.lower()))
    rhs = set(RELEASE_VERSION.findall(right.lower()))
    for product in {product for product, _ in lhs} & {product for product, _ in rhs}:
        if {version for family, version in lhs if family == product}.isdisjoint(
            version for family, version in rhs if family == product
        ):
            return True
    return False


class IngestionStore(JobQueue):
    async def finish_poll(self, job: Job, result: PollResult, items: list[Article], rejected: int):
        async with self.finishing(job) as conn:
            if conn is None:
                return
            queued = 0
            for item in items:
                key = sha256(item.external_id.encode()).hexdigest()
                queued += await self.add_job(
                    conn, job.run_id, "article", key, item.model_dump(mode="json")
                )
            await conn.execute(
                """
                update nxt.ingestion_runs set discovered = %s, rejected = %s, duplicates = %s
                where id = %s
                """,
                (len(result.items), rejected, len(items) - queued, job.run_id),
            )
            await conn.execute(
                """
                update nxt.ingestion_sources set etag = %s, last_modified = %s, last_success_at = now()
                where id = %s
                """,
                (result.etag, result.last_modified, job.source_id),
            )
            await self.success(conn, job)

    async def needs_enrichment(self, source: IngestionSource, article: Article) -> bool:
        async with self.pool.connection() as conn:
            existing = await self._existing(conn, source.id, article)
            return existing is None or self._prefers_source(source, article, existing)

    @staticmethod
    def _prefers_source(source: IngestionSource, article: Article, existing: dict) -> bool:
        return article.canonical_url == existing["canonical_url"] and (
            not existing["enabled"]
            or (source.primary, source.priority) > (existing["is_primary"], existing["priority"])
        )

    async def _existing(self, conn, source_id: str, article: Article) -> dict | None:
        rows = await select(
            conn,
            """
            select a.id, a.cluster_id, a.canonical_url, s.enabled, s.is_primary, s.priority
            from nxt.articles a join nxt.ingestion_sources s on s.id = a.source_id
            where a.id = (select c.article_id from nxt.ingestion_citations c
                         where c.source_id = %s and c.external_id = %s)
               or a.canonical_url = %s
            order by (a.canonical_url = %s) desc
            limit 1
            """,
            (source_id, article.external_id, article.canonical_url, article.canonical_url),
        )
        return rows[0] if rows else None

    async def finish_article(
        self,
        job: Job,
        source: IngestionSource,
        article: Article,
        embedding: Embedding | None,
        *,
        draft_enabled: bool,
    ):
        vector = embedding.vector() if embedding else None
        async with self.finishing(job) as conn:
            if conn is None:
                return
            lock_key = 22170418
            # Serialize the match and insert across workers. Network and model calls happen outside this lock.
            await conn.execute("select pg_advisory_xact_lock(%s)", (lock_key,))
            existing = await self._existing(conn, source.id, article)
            if existing:
                article_id, cluster_id = existing["id"], existing["cluster_id"]
                if self._prefers_source(source, article, existing):
                    await conn.execute(
                        """
                        update nxt.articles set source_id = %s, title = %s, title_key = %s,
                          publisher = %s, author = %s, published_at = %s, language = %s, category = %s, kind = %s,
                          excerpt = %s, model_allowed = %s, embedding = %s::extensions.vector, embedding_space = %s
                        where id = %s
                        """,
                        (
                            source.id,
                            article.title,
                            article.title_key,
                            article.publisher,
                            article.author,
                            article.published_at,
                            article.language,
                            article.category,
                            article.kind,
                            article.excerpt,
                            article.model_allowed,
                            vector,
                            embedding.space if embedding else None,
                            article_id,
                        ),
                    )
                duplicate = True
            else:
                cluster_id, duplicate_of = await self._match(conn, article, embedding, vector)
                if cluster_id is None:
                    cluster_id = (
                        await select(
                            conn, "insert into nxt.story_clusters default values returning id"
                        )
                    )[0]["id"]
                inserted = await select(
                    conn,
                    """
                    insert into nxt.articles
                       (cluster_id, source_id, duplicate_of, canonical_url, title, title_key, publisher, author,
                        published_at, language, category, kind, excerpt, model_allowed, embedding, embedding_space)
                    values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s::extensions.vector,%s) returning id
                    """,
                    (
                        cluster_id,
                        source.id,
                        duplicate_of,
                        article.canonical_url,
                        article.title,
                        article.title_key,
                        article.publisher,
                        article.author,
                        article.published_at,
                        article.language,
                        article.category,
                        article.kind,
                        article.excerpt,
                        article.model_allowed,
                        vector,
                        embedding.space if embedding else None,
                    ),
                )
                article_id = inserted[0]["id"]
                duplicate = duplicate_of is not None
            await conn.execute(
                """
                insert into nxt.ingestion_citations (source_id, external_id, article_id, publisher, author, title, url, published_at)
                values (%s,%s,%s,%s,%s,%s,%s,%s) on conflict (source_id, external_id) do nothing
                """,
                (
                    source.id,
                    article.external_id,
                    article_id,
                    article.publisher,
                    article.author,
                    article.title,
                    article.citation_url,
                    article.published_at,
                ),
            )
            await self._elect_lead(conn, cluster_id)
            await conn.execute(
                """
                update nxt.ingestion_runs set collected = collected + %s, duplicates = duplicates + %s
                where id = %s
                """,
                (int(not duplicate), int(duplicate), job.run_id),
            )
            if draft_enabled and await self._draft_ready(conn, cluster_id):
                await self.add_job(
                    conn, job.run_id, "draft", str(cluster_id), {"cluster_id": cluster_id}
                )
            await self.success(conn, job)

    @staticmethod
    async def _match(conn, article: Article, embedding: Embedding | None, vector: str | None):
        window = (article.published_at - EVENT_WINDOW, article.published_at + EVENT_WINDOW)
        if len(article.title_key) >= 16 and len(article.title_key.split()) >= 3:
            exact = await select(
                conn,
                """
                select id, cluster_id from nxt.articles where title_key = %s and duplicate_of is null
                  and published_at between %s and %s order by published_at desc, id limit 1
                """,
                (article.title_key, *window),
            )
            if exact:
                return exact[0]["cluster_id"], exact[0]["id"]
        if embedding is not None and vector is not None:
            await conn.execute("set local hnsw.iterative_scan = strict_order")
            neighbors = await select(
                conn,
                """
                select id, cluster_id, title, title_key, embedding operator(extensions.<=>) %s::extensions.vector as distance
                  from nxt.articles where duplicate_of is null and embedding is not null
                    and embedding_space = %s and published_at between %s and %s and category = %s
                  order by distance limit 12
                """,
                (vector, embedding.space, *window, article.category),
            )
            tokens = set(article.title_key.split())
            for row in neighbors:
                affinity = 1 - row["distance"]
                if affinity < CLUSTER_SCORE:
                    break
                if conflicting_versions(article.title, row["title"]):
                    continue
                other = set(row["title_key"].split())
                lexical_overlap = len(tokens & other) / max(1, len(tokens | other))
                matched = (
                    row["id"] if affinity >= DUPLICATE_SCORE and lexical_overlap >= 0.4 else None
                )
                return row["cluster_id"], matched
        return None, None

    @staticmethod
    async def _elect_lead(conn, cluster_id: int):
        await conn.execute(
            """
            update nxt.story_clusters c set updated_at = now(), lead_article_id = (
              select a.id from nxt.articles a join nxt.ingestion_sources s on s.id = a.source_id
                where a.cluster_id = c.id
                order by s.enabled desc, s.is_primary desc, s.priority desc,
                  (a.duplicate_of is null) desc, a.published_at, a.id limit 1
            )
            where c.id = %s
            """,
            (cluster_id,),
        )

    @staticmethod
    async def _draft_ready(conn, cluster_id: int) -> list[dict]:
        return await select(
            conn,
            """
            select a.*, s.is_primary from nxt.story_clusters c
              join nxt.articles a on a.id = c.lead_article_id
              join nxt.ingestion_sources s on s.id = a.source_id
            where c.id = %s and s.enabled and a.model_allowed and length(a.excerpt) >= 40
              and s.permission ->> 'allow_model_processing' = 'true'
              and s.permission ->> 'content' <> 'metadata'
              and (s.is_primary or not (a.category in ('AI', 'Technology') and a.kind in ('Model', 'Tool')))
              and not exists (select 1 from nxt.stories
                              where slug = 'event-' || c.id::text or canonical_url = a.canonical_url)
            """,
            (cluster_id,),
        )

    async def draft_input(self, cluster_id: int):
        async with self.pool.connection() as conn:
            rows = await self._draft_ready(conn, cluster_id)
            return rows[0] if rows else None

    async def citations(self, cluster_id: int, lead_url: str) -> list[Source]:
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select title, publisher, author, url from (
                  select distinct on (c.url) c.title, c.publisher, c.author, c.url, s.is_primary, s.priority, c.published_at
                  from nxt.ingestion_citations c join nxt.articles a on a.id = c.article_id
                    join nxt.ingestion_sources s on s.id = c.source_id
                  where a.cluster_id = %s and c.url <> %s and s.enabled
                  order by c.url, s.is_primary desc, s.priority desc, c.published_at, c.source_id
                ) as attributed order by is_primary desc, priority desc, published_at, url limit 7
                """,
                (cluster_id, lead_url),
            )
            return [Source.model_validate(row) for row in rows]

    async def finish_draft(
        self, job: Job, story: Story | None, article_id: int | None, excerpt: str
    ):
        async with self.finishing(job) as conn:
            if conn is None:
                return
            if story is not None:
                # A newly discovered primary report takes precedence over an in-flight draft.
                inputs = await self._draft_ready(conn, job.payload["cluster_id"])
                if inputs and inputs[0]["id"] != article_id:
                    await self._record_failure(
                        conn,
                        job,
                        IngestFailure(
                            "lead_changed", "The leading source changed during drafting", retry=True
                        ),
                    )
                    return
                if inputs:
                    await insert_draft(conn, story, excerpt)
            await self.success(conn, job)
