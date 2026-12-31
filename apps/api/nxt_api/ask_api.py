import asyncio
import json
import logging
from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg import Error as DatabaseError
from psycopg_pool import PoolTimeout
from pydantic import BaseModel, Field, StringConstraints, ValidationError

from agents.editorial.ask_graph import build_ask_graph
from agents.editorial.ask_tools import AskTools
from apps.worker.ingestion.config import IngestionSettings
from apps.worker.ingestion.embedding import CompatibleEmbedder

from .ask_auth import AskAuth, AuthSession, Login, RefreshSession
from .ask_storage import (
    AccountExport,
    AskIndex,
    AskStorage,
    Conversation,
    ConversationSummary,
    Turn,
)
from .models import AskRequest, AskResponse
from .providers import get_provider
from .radar_store import RadarStore
from .repository import PostgresRepository, Repository
from .settings import Settings

logger = logging.getLogger("nxt.ask")
auth_scheme = HTTPBearer(auto_error=False)
Credential = Annotated[HTTPAuthorizationCredentials | None, Depends(auth_scheme)]
BookmarkSlug = Annotated[
    str, StringConstraints(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=100)
]


class BookmarkSync(BaseModel):
    slugs: list[BookmarkSlug] = Field(max_length=500)


class History(BaseModel):
    mode: str
    account: UUID | None = None
    conversations: list[ConversationSummary] = Field(default_factory=list)


async def read_input(request: Request, schema, maximum: int = 4096):
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > maximum:
            raise HTTPException(413, "Ask request exceeds its size limit")
        raw.extend(chunk)
    try:
        return schema.model_validate_json(raw)
    except ValidationError as error:
        raise HTTPException(400, "Invalid Ask request") from error


def event(kind: str, **data) -> str:
    return json.dumps({"type": kind, **data}, ensure_ascii=False) + "\n"


def body_schema(model: type[BaseModel]) -> dict:
    return {
        "requestBody": {
            "required": True,
            "content": {
                "application/json": {"schema": model.model_json_schema()},
            },
        }
    }


def ask_router(
    settings: Settings,
    repository: Repository,
    database: PostgresRepository | None,
    radar: RadarStore,
    client: httpx.AsyncClient,
) -> APIRouter:
    api = APIRouter(prefix="/v1/ask", tags=["Ask NXT"])
    auth = AskAuth(settings, client)
    storage = AskStorage(database.pool) if database else None
    index = AskIndex(database.pool) if database else None
    embeddings = IngestionSettings() if database else None
    embedder = (
        CompatibleEmbedder(embeddings, client)
        if embeddings and embeddings.embedding_model
        else None
    )
    graph = build_ask_graph(
        AskTools(
            repository,
            radar,
            index,
            storage,
            embedder,
            get_provider(settings) if database and settings.ask_rerank else None,
        )
    )
    capacity = asyncio.Semaphore(12)

    async def account(credentials: Credential):
        if storage is None:
            return None
        return await private_owner(credentials)

    async def authenticated_owner(credentials: Credential) -> UUID:
        if storage is None:
            raise HTTPException(404, "Private conversations are available in live mode")
        return await auth.account(credentials.credentials if credentials else None)

    async def private_owner(credentials: Credential) -> UUID:
        owner = await authenticated_owner(credentials)
        if storage and await storage.is_closing(owner):
            raise HTTPException(410, "Account deletion is pending")
        return owner

    async def prepare(body: AskRequest, owner: UUID | None):
        turn_id = body.turn_id or uuid4()
        thread = body.conversation_id or turn_id
        prior = None
        if storage and owner:
            prior = await storage.conversation(owner, thread)
            if body.conversation_id and prior is None:
                raise HTTPException(404, "Conversation not found")
            if prior:
                for item in prior.turns:
                    if item.id == turn_id:
                        if item.question != body.question:
                            raise HTTPException(409, "The turn ID belongs to another question")
                        return thread, turn_id, prior, item.reply
            if not await storage.reserve(owner):
                raise HTTPException(429, "Please wait before asking another question")
        return thread, turn_id, prior, None

    async def respond(body: AskRequest, owner: UUID | None, prepared: tuple):
        thread, turn_id, existing, replay = prepared
        if replay:
            return replay
        as_of = datetime.now(UTC).date() if storage else (await repository.catalog()).date
        if owner:
            previous = (
                next(
                    (
                        turn.reply
                        for turn in reversed(existing.turns)
                        if turn.reply.status == "answered"
                    ),
                    None,
                )
                if existing
                else None
            )
            body = body.model_copy(
                update={
                    "context_slug": body.context_slug
                    or (previous.matched_story if previous else None),
                    "context_models": previous.model_ids[:2] if previous else [],
                }
            )
        try:
            async with asyncio.timeout(1):
                await capacity.acquire()
        except TimeoutError as error:
            raise HTTPException(503, "Ask NXT is busy") from error
        try:
            async with asyncio.timeout(16):
                result = await graph.ainvoke({"request": body, "owner": owner, "as_of": as_of})
        except TimeoutError as error:
            raise HTTPException(503, "Ask NXT timed out") from error
        finally:
            capacity.release()
        answer = result["response"]
        if storage and owner:
            answer = answer.model_copy(update={"conversation_id": thread})
            if not await storage.save(
                owner, thread, existing, Turn(id=turn_id, question=body.question, reply=answer)
            ):
                current = await storage.conversation(owner, thread)
                for item in current.turns if current else []:
                    if item.id == turn_id and item.question == body.question:
                        return item.reply
                raise HTTPException(409, "This conversation changed. Retry your question.")
        return answer

    @api.post(
        "",
        summary="Answer a question with verified citations",
        openapi_extra=body_schema(AskRequest),
    )
    async def ask(request: Request, owner: Annotated[UUID | None, Depends(account)]) -> AskResponse:
        body = await read_input(request, AskRequest)
        return await respond(body, owner, await prepare(body, owner))

    @api.post(
        "/stream",
        summary="Stream validated answer blocks and the final citation ledger",
        openapi_extra=body_schema(AskRequest),
        responses={200: {"content": {"application/x-ndjson": {"schema": {"type": "string"}}}}},
    )
    async def stream(request: Request, owner: Annotated[UUID | None, Depends(account)]):
        body = await read_input(request, AskRequest)
        prepared = await prepare(body, owner)

        async def events():
            yield event("status", message="Checking verified sources…")
            try:
                answer = await respond(body, owner, prepared)
            except HTTPException as error:
                yield event("error", message=error.detail)
                return
            except (DatabaseError, PoolTimeout):
                logger.warning("Ask retrieval or storage unavailable")
                yield event("error", message="Ask NXT is temporarily unavailable")
                return
            for block in answer.blocks:
                yield event("block", block=block.model_dump(mode="json"))
            yield event("done", reply=answer.model_dump(mode="json"))

        return StreamingResponse(
            events(),
            media_type="application/x-ndjson",
            headers={"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"},
        )

    @api.get("/history", summary="List conversations owned by the authenticated account")
    async def history(
        owner: Annotated[UUID | None, Depends(account)], response: Response
    ) -> History:
        response.headers["Cache-Control"] = "private, no-store"
        if storage and owner:
            return History(
                mode="live", account=owner, conversations=await storage.conversations(owner)
            )
        return History(mode="demo")

    @api.get("/history/{thread}", summary="Read an owned conversation")
    async def conversation(
        thread: UUID, owner: Annotated[UUID, Depends(private_owner)], response: Response
    ) -> Conversation:
        assert storage
        item = await storage.conversation(owner, thread)
        if not item:
            raise HTTPException(404, "Conversation not found")
        response.headers["Cache-Control"] = "private, no-store"
        return item

    @api.delete("/history/{thread}", status_code=204, summary="Delete an owned conversation")
    async def delete(thread: UUID, owner: Annotated[UUID, Depends(private_owner)]):
        assert storage
        if not await storage.delete(owner, thread):
            raise HTTPException(404, "Conversation not found")
        return Response(status_code=204, headers={"Cache-Control": "private, no-store"})

    @api.put("/bookmarks", summary="Replace the authenticated account’s Ask bookmark index")
    async def bookmarks(request: Request, owner: Annotated[UUID, Depends(private_owner)]):
        assert storage
        body = await read_input(request, BookmarkSync, maximum=64_000)
        synced = await storage.replace_bookmarks(owner, body.slugs)
        if synced is None:
            raise HTTPException(410, "Account deletion is pending")
        return {"synced": synced}

    @api.get("/account", summary="Check the current account’s privacy controls")
    async def account_status(
        owner: Annotated[UUID, Depends(authenticated_owner)], response: Response
    ):
        assert storage
        response.headers["Cache-Control"] = "private, no-store"
        return {
            "deletion_available": auth.admin_key is not None,
            "pending": await storage.is_closing(owner),
        }

    @api.get("/account/export", summary="Export the authenticated account’s data")
    async def account_export(
        owner: Annotated[UUID, Depends(authenticated_owner)], response: Response
    ) -> AccountExport:
        assert storage
        response.headers["Cache-Control"] = "private, no-store"
        return await storage.export(owner)

    @api.delete(
        "/account",
        status_code=204,
        summary="Reauthenticate and delete your NXT account",
        openapi_extra=body_schema(Login),
    )
    async def erase_account(request: Request, owner: Annotated[UUID, Depends(authenticated_owner)]):
        assert storage
        if not auth.admin_key:
            raise HTTPException(503, "Account deletion is unavailable")
        body = await read_input(request, Login)
        repeated = await auth.session(
            "password", {"email": body.email, "password": body.password.get_secret_value()}
        )
        try:
            verified = await auth.account(repeated.access_token)
        finally:
            await auth.signout(repeated.access_token)
        if owner != verified:
            raise HTTPException(403, "Verify the credentials of the signed-in account")
        await storage.erase(owner)
        await auth.delete_user(owner)
        await storage.confirm_erasure(owner)
        return Response(status_code=204, headers={"Cache-Control": "private, no-store"})

    @api.post(
        "/session",
        summary="Sign in with a Supabase account",
        response_model=AuthSession,
        openapi_extra=body_schema(Login),
    )
    async def login(request: Request, response: Response):
        if not storage:
            raise HTTPException(404)
        body = await read_input(request, Login)
        response.headers["Cache-Control"] = "private, no-store"
        return await auth.session(
            "password", {"email": body.email, "password": body.password.get_secret_value()}
        )

    @api.post(
        "/session/refresh",
        summary="Refresh an Ask session",
        response_model=AuthSession,
        openapi_extra=body_schema(RefreshSession),
    )
    async def refresh(request: Request, response: Response):
        if not storage:
            raise HTTPException(404)
        body = await read_input(request, RefreshSession)
        response.headers["Cache-Control"] = "private, no-store"
        return await auth.session("refresh_token", {"refresh_token": body.token})

    @api.delete("/session", status_code=204, summary="Revoke the current Supabase refresh session")
    async def signout(credentials: Credential):
        if storage and credentials:
            await auth.signout(credentials.credentials)
        return Response(status_code=204, headers={"Cache-Control": "private, no-store"})

    return api
