import ipaddress
import re
from datetime import UTC, date, datetime
from typing import Literal, Self
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit

from pydantic import BaseModel, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from agents.intelligence.schemas import SourceRole
from apps.api.nxt_api.models import Category, StoryKind

SOURCE_ID = r"^[a-z0-9][a-z0-9-]{0,62}$"
TRACKING_KEYS = {"fbclid", "gclid", "mc_cid", "mc_eid", "ref_src"}
CREDENTIAL_KEYS = {
    "key",
    "api_key",
    "apikey",
    "access_token",
    "token",
    "secret",
    "signature",
    "authorization",
}

ConnectorName = Literal["rss", "newsapi", "arxiv", "huggingface", "github", "hackernews"]


def publisher_host(value: str) -> str:
    host = value.rstrip(".").encode("idna").decode("ascii").lower()
    if not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", host) or len(host) > 253:
        raise ValueError("Expected a public publisher hostname")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        if not host.endswith((".local", ".internal", ".localhost")):
            return host
    raise ValueError("Expected a public DNS hostname")


def canonical_url(value: str) -> str:
    value = value.strip()
    if not value or len(value) > 2000 or any(ord(char) < 33 for char in value) or "\\" in value:
        raise ValueError("Invalid publisher URL")
    url = urlsplit(value)
    if (
        url.scheme.lower() != "https"
        or not url.hostname
        or url.username
        or url.password
        or url.port not in (443, None)
    ):
        raise ValueError("Expected a public HTTPS URL without credentials")
    query = parse_qsl(url.query, keep_blank_values=True, max_num_fields=100)
    if any(key.lower() in CREDENTIAL_KEYS for key, _ in query):
        raise ValueError("Use headers for API credentials")
    query = sorted(
        (
            (key, parameter)
            for key, parameter in query
            if not key.lower().startswith("utm_") and key.lower() not in TRACKING_KEYS
        ),
        key=lambda pair: pair[0],
    )
    path = quote(url.path or "/", safe="/%:@!$&'()*+,;=-._~")
    normalized = urlunsplit(("https", publisher_host(url.hostname), path, urlencode(query), ""))
    if len(normalized) > 2000:
        raise ValueError("Publisher URL is too long")
    return normalized


class Permission(BaseModel):
    model_config = {"extra": "forbid", "hide_input_in_errors": True}

    terms_url: str
    reviewed_on: date
    basis: str = Field(min_length=8, max_length=350)
    content: Literal["metadata", "excerpt", "article_excerpt"] = "metadata"
    max_excerpt_chars: int = Field(default=360, ge=40, le=500)
    allow_model_processing: bool = False

    validate_url = field_validator("terms_url")(canonical_url)

    @field_validator("reviewed_on")
    @classmethod
    def reviewed_date(cls, value: date) -> date:
        if value > datetime.now(UTC).date():
            raise ValueError("A policy review cannot be dated in the future")
        return value


class IngestionSource(BaseModel):
    model_config = {"extra": "forbid", "hide_input_in_errors": True}

    id: str = Field(pattern=SOURCE_ID)
    connector: ConnectorName
    publisher: str = Field(min_length=1, max_length=100)
    url: str
    category: Category = "Technology"
    kind: StoryKind = "Story"
    primary: bool = False
    evidence_role: SourceRole | None = None
    priority: int = Field(default=50, ge=0, le=100)
    enabled: bool = False
    interval_seconds: int = Field(default=900, ge=60, le=604800)
    requests_per_minute: int = Field(default=12, ge=1, le=60)
    limit: int = Field(default=10, ge=1, le=30)
    article_hosts: list[str] = Field(default_factory=list, max_length=30)
    token_env: str | None = Field(default=None, pattern=r"^NXT_SOURCE_[A-Z0-9_]+_TOKEN$")
    permission: Permission | None = None

    validate_url = field_validator("url")(canonical_url)

    @field_validator("article_hosts")
    @classmethod
    def validate_hosts(cls, values: list[str]) -> list[str]:
        return [publisher_host(host) for host in values]

    @model_validator(mode="after")
    def require_approval(self) -> Self:
        if self.enabled and self.permission is None:
            raise ValueError("Enabled sources require a recorded permission review")
        if (
            self.enabled
            and self.connector == "newsapi"
            and (not self.token_env or not self.article_hosts)
        ):
            raise ValueError(
                "Authorized news APIs require a token variable and approved publisher hosts"
            )
        if self.token_env and self.connector not in ("newsapi", "github", "huggingface"):
            raise ValueError("This connector does not accept a credential")
        if (
            self.connector == "arxiv"
            and self.permission
            and self.permission.content == "article_excerpt"
        ):
            raise ValueError("The arXiv connector processes API metadata and approved abstracts")
        return self

    @property
    def endpoint_host(self) -> str:
        return urlsplit(self.url).netloc

    @property
    def link_hosts(self) -> set[str]:
        native = {
            "arxiv": "arxiv.org",
            "github": "github.com",
            "huggingface": "huggingface.co",
            "hackernews": "news.ycombinator.com",
        }
        if self.connector == "newsapi":
            return set(self.article_hosts)
        return {
            self.endpoint_host,
            native.get(self.connector, self.endpoint_host),
            *self.article_hosts,
        }

    @property
    def spacing(self) -> float:
        minimum = {"arxiv": 3, "github": 60 if not self.token_env else 0}
        return max(60 / self.requests_per_minute, minimum.get(self.connector, 0))


class IngestionSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="NXT_",
        env_file=".env",
        env_ignore_empty=True,
        extra="ignore",
        hide_input_in_errors=True,
    )

    sources: list[IngestionSource] = Field(default_factory=list, max_length=80)
    ingest_tick_seconds: int = Field(default=5, ge=1, le=60)
    ingest_contact: str | None = Field(default=None, pattern=r"^[\x20-\x7e]{4,160}$")
    embedding_base_url: str = "https://api.openai.com/v1"
    embedding_model: str | None = Field(default=None, min_length=1, max_length=140)
    embedding_api_key: SecretStr | None = None
    embedding_space: str | None = Field(default=None, min_length=1, max_length=200)

    @model_validator(mode="after")
    def validate_sources(self) -> Self:
        if len({source.id for source in self.sources}) != len(self.sources):
            raise ValueError("Source IDs must be unique")
        if sum(source.enabled and source.connector == "arxiv" for source in self.sources) > 1:
            raise ValueError("Use one combined arXiv query to meet arXiv's single-connection limit")
        if self.embedding_model:
            url = urlsplit(self.embedding_base_url)
            if url.query or url.fragment or url.username or url.password:
                raise ValueError(
                    "The embedding base URL cannot contain credentials, a query or fragment"
                )
            if url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1", "::1"}:
                return self
            canonical_url(self.embedding_base_url)
        return self

    @property
    def user_agent(self) -> str:
        return f"NXTBot/0.2 (+{self.ingest_contact})" if self.ingest_contact else "NXTBot/0.2"
