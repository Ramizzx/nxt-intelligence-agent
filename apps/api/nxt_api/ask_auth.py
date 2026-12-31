import re
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints

from .settings import Settings

Bearer = Annotated[
    str,
    StringConstraints(pattern=r"^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$", max_length=3500),
]
Refresh = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{8,512}$")]


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    email: str = Field(pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$", max_length=254)
    password: SecretStr = Field(min_length=1, max_length=256)


class RefreshSession(BaseModel):
    token: Refresh


class AuthSession(BaseModel):
    access_token: Bearer
    refresh_token: Refresh
    expires_in: int = Field(gt=0, le=86400)


class SupabaseIdentity(BaseModel):
    id: UUID
    role: str
    is_anonymous: bool


class AskAuth:
    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        self.client = client
        self.url = settings.supabase_url.rstrip("/") + "/auth/v1" if settings.supabase_url else None
        self.key = settings.supabase_publishable_key
        self.admin_key = settings.supabase_admin_key

    async def _call(self, method: str, path: str, token: str | None = None, **kwargs):
        if not self.url or not self.key:
            raise HTTPException(503, "Ask NXT sign-in is unavailable")
        headers = {"apikey": self.key.get_secret_value()}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        try:
            reply = await self.client.request(method, self.url + path, headers=headers, **kwargs)
        except httpx.HTTPError as error:
            raise HTTPException(503, "Sign-in service is unavailable") from error
        if reply.status_code == 429:
            raise HTTPException(429, "Too many sign-in attempts")
        if reply.status_code in (400, 401, 403, 422):
            raise HTTPException(401, "Sign in to Ask NXT")
        if not reply.is_success:
            raise HTTPException(503, "Sign-in service is unavailable")
        return reply

    async def account(self, token: str | None) -> UUID:
        if (
            not token
            or len(token) > 3500
            or not re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", token)
        ):
            raise HTTPException(401, "Sign in to Ask NXT")
        reply = await self._call("GET", "/user", token)
        try:
            identity = SupabaseIdentity.model_validate_json(reply.content)
        except ValueError as error:
            raise HTTPException(503, "Sign-in service returned an invalid account") from error
        if identity.role != "authenticated" or identity.is_anonymous:
            raise HTTPException(401, "Sign in with an NXT account")
        return identity.id

    async def session(self, grant: str, payload: dict[str, str]) -> AuthSession:
        reply = await self._call("POST", "/token", params={"grant_type": grant}, json=payload)
        try:
            return AuthSession.model_validate_json(reply.content)
        except ValueError as error:
            raise HTTPException(503, "Sign-in service returned an invalid session") from error

    async def signout(self, token: str):
        await self._call("POST", "/logout", token, params={"scope": "local"})

    async def delete_user(self, owner: UUID) -> None:
        if not self.url or not self.admin_key:
            raise HTTPException(503, "Account deletion is unavailable")
        key = self.admin_key.get_secret_value()
        headers = {"apikey": key}
        if not key.startswith("sb_secret_"):
            headers["Authorization"] = f"Bearer {key}"
        try:
            response = await self.client.request(
                "DELETE",
                f"{self.url}/admin/users/{owner}",
                headers=headers,
                json={"should_soft_delete": False},
                follow_redirects=False,
            )
        except httpx.HTTPError as error:
            raise HTTPException(503, "Account deletion is pending. Try again later.") from error
        if response.is_success:
            return
        if response.status_code == 404:
            try:
                problem = response.json()
                if isinstance(problem, dict) and "user_not_found" in (
                    problem.get("code"),
                    problem.get("error_code"),
                ):
                    return
            except ValueError:
                pass
        raise HTTPException(503, "Account deletion is pending. Try again later.")
