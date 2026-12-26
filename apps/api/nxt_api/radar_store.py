from functools import cache
from pathlib import Path

from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

from .radar_models import RadarCatalog, RadarEntry
from .repository import select

DEMO_PATH = Path(__file__).resolve().parents[3] / "packages/schemas/demo/radar.json"


@cache
def load_demo_radar() -> RadarCatalog:
    return RadarCatalog.model_validate_json(DEMO_PATH.read_bytes())


class RadarStore:
    def __init__(self, pool: AsyncConnectionPool | None):
        self.pool = pool

    async def catalog(self) -> RadarCatalog:
        if self.pool is None:
            return load_demo_radar()
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select e.id, e.kind, history.snapshots
                from nxt.radar_entries e
                cross join lateral (
                  select max(as_of) as latest,
                         jsonb_agg(payload order by as_of) as snapshots
                  from (
                    select as_of, payload from nxt.radar_snapshots
                    where entry_id = e.id order by as_of desc limit 12
                  ) recent
                ) history
                where history.latest is not null
                order by history.latest desc, e.released_on desc, e.id
                limit 100
                """,
            )
        return RadarCatalog(mode="live", entries=[RadarEntry.model_validate(row) for row in rows])

    async def get(self, entry_id: str) -> RadarEntry | None:
        if self.pool is None:
            return next((item for item in load_demo_radar().entries if item.id == entry_id), None)
        async with self.pool.connection() as conn:
            rows = await select(
                conn,
                """
                select e.id, e.kind, jsonb_agg(s.payload order by s.as_of) as snapshots
                from nxt.radar_entries e
                cross join lateral (
                  select as_of, payload from nxt.radar_snapshots
                  where entry_id = e.id order by as_of desc limit 50
                ) s
                where e.id = %s
                group by e.id, e.kind
                """,
                (entry_id,),
            )
        return RadarEntry.model_validate(rows[0]) if rows else None

    async def publish(self, catalog: RadarCatalog) -> int:
        if self.pool is None or catalog.mode != "live":
            raise ValueError("Publishing requires a live database and a live snapshot file")
        created = 0
        async with self.pool.connection() as conn, conn.transaction():
            for entry in sorted(catalog.entries, key=lambda item: item.id):
                release = entry.snapshots[0].release.value
                await conn.execute(
                    "insert into nxt.radar_entries values (%s, %s, %s) on conflict do nothing",
                    (entry.id, entry.kind, release),
                )
                (existing,) = await select(
                    conn,
                    "select kind, released_on from nxt.radar_entries where id = %s for update",
                    (entry.id,),
                )
                if (existing["kind"], existing["released_on"]) != (entry.kind, release):
                    raise ValueError(f"{entry.id} conflicts with the stored type or release date")
                for snapshot in entry.snapshots:
                    payload = snapshot.model_dump(mode="json")
                    cursor = await conn.execute(
                        """
                        insert into nxt.radar_snapshots (entry_id, as_of, payload) values (%s, %s, %s)
                        on conflict do nothing
                        """,
                        (entry.id, snapshot.as_of, Jsonb(payload)),
                    )
                    if cursor.rowcount:
                        created += 1
                        continue
                    (stored,) = await select(
                        conn,
                        """
                        select payload from nxt.radar_snapshots where entry_id = %s and as_of = %s
                        """,
                        (entry.id, snapshot.as_of),
                    )
                    if stored["payload"] != payload:
                        raise ValueError(
                            f"{entry.id} already has a different {snapshot.as_of} snapshot"
                        )
        return created

    async def candidates(self) -> list[dict]:
        if self.pool is None:
            return []
        async with self.pool.connection() as conn:
            return await select(
                conn,
                """
                select distinct c.url, c.title, c.publisher, c.published_at, s.evidence_role
                from nxt.ingestion_citations c
                join nxt.ingestion_sources s on s.id = c.source_id
                join nxt.articles a on a.id = c.article_id
                where s.enabled and s.is_primary
                  and a.category in ('AI', 'Technology') and a.kind in ('Model', 'Tool', 'Research')
                order by c.published_at desc, c.url
                limit 50
                """,
            )
