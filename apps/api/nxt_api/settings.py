from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def https_url(value: str) -> str:
    url = urlsplit(value)
    if url.scheme != "https" or not url.hostname or url.username or url.password:
        raise ValueError("Expected an HTTPS URL without embedded credentials")
    return value


class Feed(BaseModel):
    url: str
    publisher: str = Field(min_length=1, max_length=100)
    category: Literal["AI", "Technology", "Science", "Business", "Sports", "Entertainment"]
    kind: Literal["Story", "Model", "Tool", "Research"] = "Story"
    source_hosts: list[str] = Field(default_factory=list, max_length=10)

    validate_url = field_validator("url")(https_url)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="NXT_",
        env_file=".env",
        env_ignore_empty=True,
        extra="ignore",
        hide_input_in_errors=True,
    )

    mode: Literal["demo", "live"] = "demo"
    database_url: SecretStr | None = None
    database_pool_size: int = Field(default=5, ge=1, le=20)
    llm_provider: Literal["extractive", "openai-compatible", "loopback-compatible"] = "extractive"
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: SecretStr | None = None
    llm_model: str | None = None
    feeds: list[Feed] = Field(default_factory=list, max_length=30)
    ingest_admin_token: SecretStr | None = Field(default=None, min_length=32, max_length=256)
    supabase_url: str | None = None
    supabase_publishable_key: SecretStr | None = None
    supabase_admin_key: SecretStr | None = None
    ask_rerank: bool = False
    otlp_traces_url: str | None = None
    otlp_bearer_token: SecretStr | None = None

    @field_validator("ingest_admin_token")
    @classmethod
    def validate_operator_token(cls, token: SecretStr | None) -> SecretStr | None:
        if token:
            value = token.get_secret_value()
            if not value.isascii() or any(ord(char) < 33 or ord(char) > 126 for char in value):
                raise ValueError(
                    "Use printable ASCII without spaces for the ingestion operator token"
                )
        return token

    @model_validator(mode="after")
    def require_live_configuration(self) -> Self:
        if self.otlp_traces_url:
            endpoint = urlsplit(self.otlp_traces_url)
            if endpoint.query or endpoint.fragment or endpoint.path != "/v1/traces":
                raise ValueError("NXT_OTLP_TRACES_URL must be an OTLP /v1/traces endpoint")
            if endpoint.scheme != "http" or endpoint.hostname not in {
                "localhost",
                "127.0.0.1",
                "::1",
            }:
                https_url(self.otlp_traces_url)
            elif endpoint.username or endpoint.password or self.otlp_bearer_token:
                raise ValueError("Use HTTPS with credentials for OTLP")
        elif self.otlp_bearer_token:
            raise ValueError("An OTLP bearer token requires NXT_OTLP_TRACES_URL")
        if bool(self.supabase_url) != bool(self.supabase_publishable_key):
            raise ValueError("Set both NXT_SUPABASE_URL and NXT_SUPABASE_PUBLISHABLE_KEY")
        if self.supabase_admin_key and not self.supabase_url:
            raise ValueError("NXT_SUPABASE_ADMIN_KEY requires a configured Supabase project")
        if self.supabase_url:
            https_url(self.supabase_url)
            url = urlsplit(self.supabase_url)
            if url.path not in ("", "/") or url.query or url.fragment:
                raise ValueError("NXT_SUPABASE_URL must be the project origin")
        if self.mode == "live":
            if not self.database_url:
                raise ValueError("NXT_DATABASE_URL is required in live mode")
            if urlsplit(self.database_url.get_secret_value()).scheme not in {
                "postgres",
                "postgresql",
            }:
                raise ValueError("NXT_DATABASE_URL must be a PostgreSQL connection URL")
        if self.mode == "live" and self.llm_provider != "extractive":
            if not self.llm_model or not self.llm_api_key:
                raise ValueError("NXT_LLM_MODEL and NXT_LLM_API_KEY are required for this provider")
            if self.llm_provider == "openai-compatible":
                https_url(self.llm_base_url)
            else:
                endpoint = urlsplit(self.llm_base_url)
                if (
                    endpoint.scheme != "http"
                    or endpoint.hostname != "127.0.0.1"
                    or endpoint.port is None
                    or endpoint.port < 1024
                    or endpoint.netloc != f"127.0.0.1:{endpoint.port}"
                    or endpoint.path.rstrip("/") != "/v1"
                    or endpoint.query
                    or endpoint.fragment
                ):
                    raise ValueError(
                        "Use an explicit IPv4 loopback HTTP port and /v1 for local inference"
                    )
        return self
