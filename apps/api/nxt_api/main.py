from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal, cast

from fastapi import FastAPI, HTTPException, Query
from psycopg import Error as DatabaseError
from psycopg_pool import PoolTimeout
from starlette.responses import JSONResponse

from agents.editorial.answer import answer_graph
from agents.personalization.rank import briefing
from agents.visualization.plan import attach_visual

from .ingestion_admin import ingestion_admin_router
from .intelligence_admin import intelligence_admin_router
from .models import (
    AskRequest,
    AskResponse,
    Briefing,
    Catalog,
    Category,
    Duration,
    Health,
    Story,
    StoryPage,
)
from .providers import ProviderError, get_provider
from .radar_models import Key, RadarCatalog, RadarProfile
from .radar_store import RadarStore
from .repository import DemoRepository, PostgresRepository, Repository
from .settings import Settings


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    database = (
        PostgresRepository(settings.database_url.get_secret_value())
        if settings.mode == "live" and settings.database_url
        else None
    )
    repository: Repository = database or DemoRepository()
    radar = RadarStore(database.pool if database else None)
    graph = answer_graph(repository, get_provider(settings))

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if database:
            await database.pool.open()
        try:
            yield
        finally:
            if database:
                await database.pool.close()

    api = FastAPI(
        title="NXT. intelligence API",
        version="0.1.0",
        lifespan=lifespan,
        description="Dated intelligence editions, source-linked story explanations, and grounded answers.",
    )

    api.include_router(ingestion_admin_router(settings, database.pool if database else None))
    api.include_router(intelligence_admin_router(settings, database.pool if database else None))

    @api.exception_handler(DatabaseError)
    @api.exception_handler(PoolTimeout)
    @api.exception_handler(ProviderError)
    async def upstream_unavailable(_, __):
        return JSONResponse(
            status_code=503, content={"detail": "Service unavailable. Try again shortly."}
        )

    @api.get("/health", tags=["Status"], summary="Check API and catalog readiness")
    async def health() -> Health:
        await repository.ping()
        return Health(mode=settings.mode)

    @api.get(
        "/v1/catalog", tags=["Stories"], summary="Read the current bounded edition and archive"
    )
    async def catalog() -> Catalog:
        return await repository.catalog()

    @api.get("/v1/radar", tags=["Radar"], summary="Read verified model, tool, and product releases")
    async def radar_catalog() -> RadarCatalog:
        return await radar.catalog()

    @api.get(
        "/v1/radar/{entry_id}", tags=["Radar"], summary="Read a release and its verified history"
    )
    async def radar_entry(entry_id: Key) -> RadarProfile:
        item = await radar.get(entry_id)
        if item is None:
            raise HTTPException(404, "Radar release not found")
        return RadarProfile(mode=settings.mode, entry=item)

    @api.get("/v1/stories", tags=["Stories"], summary="Filter and page through published stories")
    async def stories(
        category: Category | None = None,
        q: Annotated[str, Query(max_length=120)] = "",
        limit: Annotated[int, Query(ge=1, le=50)] = 12,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> StoryPage:
        query = q.strip().casefold()
        matched = [
            story
            for story in (await repository.catalog()).stories
            if (category is None or category == story.category)
            and query in " ".join([story.title, story.dek, *story.tags]).casefold()
        ]
        matched.sort(key=lambda story: story.published_at, reverse=True)
        return StoryPage(
            stories=matched[offset : offset + limit],
            next_offset=offset + limit if offset + limit < len(matched) else None,
        )

    @api.get(
        "/v1/stories/{slug}", tags=["Stories"], responses={404: {"description": "Story not found"}}
    )
    async def story(slug: str) -> Story:
        item = await repository.get(slug)
        if item is None:
            raise HTTPException(404, "Story not found")
        return attach_visual(item)

    @api.get(
        "/v1/briefing", tags=["Briefings"], summary="Select a one, five, or ten minute briefing"
    )
    async def current_briefing(
        minutes: Literal["1", "5", "10"] = "5",
        interests: Annotated[list[Category] | None, Query(max_length=6)] = None,
    ) -> Briefing:
        edition = await repository.catalog()
        duration = cast(Duration, int(minutes))
        return Briefing(
            date=edition.date,
            minutes=duration,
            stories=briefing(edition, duration, interests or []),
        )

    @api.post("/v1/ask", tags=["Intelligence"], summary="Answer a question with edition citations")
    async def ask(request: AskRequest) -> AskResponse:
        result = await graph.ainvoke({"request": request})
        return result["response"]

    return api


app = create_app()
