from datetime import datetime
from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import AwareDatetime, BaseModel, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from apps.api.nxt_api.models import Category

from .schemas import SourceRole


class Weights(BaseModel):
    model_config = {"extra": "forbid"}

    importance: float = Field(0.23, ge=0, le=1)
    novelty: float = Field(0.15, ge=0, le=1)
    recency: float = Field(0.14, ge=0, le=1)
    impact: float = Field(0.20, ge=0, le=1)
    reliability: float = Field(0.16, ge=0, le=1)
    relevance: float = Field(0.12, ge=0, le=1)

    @model_validator(mode="after")
    def positive(self) -> Self:
        if not sum(self.model_dump().values()):
            raise ValueError("At least one ranking weight must be positive")
        return self


class ResearchTarget(BaseModel):
    model_config = {"extra": "forbid", "hide_input_in_errors": True}

    source_id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,62}$")
    url: str = Field(min_length=9, max_length=2000)
    title: str = Field(min_length=1, max_length=220)
    role: SourceRole
    published_at: AwareDatetime
    category: Category
    match_terms: list[str] = Field(min_length=1, max_length=8)

    @field_validator("match_terms")
    @classmethod
    def terms(cls, values: list[str]) -> list[str]:
        values = [value.strip().casefold() for value in values]
        if any(not 2 <= len(value) <= 80 for value in values):
            raise ValueError("Research terms must contain 2 to 80 characters")
        return values


class IntelligenceSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="NXT_INTELLIGENCE_",
        env_file=".env",
        env_ignore_empty=True,
        extra="ignore",
        hide_input_in_errors=True,
    )

    weights: Weights = Field(default_factory=Weights)
    research_targets: list[ResearchTarget] = Field(default_factory=list, max_length=80)
    minimum_score: float = Field(38, ge=0, le=100)
    max_sources: int = Field(8, ge=2, le=8)
    max_fetches: int = Field(3, ge=0, le=6)
    max_calls: int = Field(8, ge=3, le=15)
    max_output_tokens: int = Field(3400, ge=500, le=8000)
    max_attempts: int = Field(2, ge=1, le=3)
    call_timeout_seconds: float = Field(25, ge=1, le=120)
    research_timeout_seconds: float = Field(35, ge=1, le=90)
    run_timeout_seconds: float = Field(240, ge=5, le=900)
    cache_hours: int = Field(24, ge=1, le=168)
    mutable_evidence_days: int = Field(45, ge=1, le=365)
    output_format: Literal["json_schema", "json_object"] = "json_schema"
    input_usd_per_million: float | None = Field(default=None, ge=0, le=10_000)
    output_usd_per_million: float | None = Field(default=None, ge=0, le=10_000)
    fallback_base_url: str = "https://api.openai.com/v1"
    fallback_model: str | None = Field(default=None, min_length=1, max_length=200)
    fallback_api_key: SecretStr | None = None
    fallback_output_format: Literal["json_schema", "json_object"] = "json_schema"
    fallback_input_usd_per_million: float | None = Field(default=None, ge=0, le=10_000)
    fallback_output_usd_per_million: float | None = Field(default=None, ge=0, le=10_000)

    @model_validator(mode="after")
    def fallback(self) -> Self:
        if bool(self.fallback_model) != bool(self.fallback_api_key):
            raise ValueError("Configure both a fallback model and API key")
        if self.fallback_model:
            address = urlsplit(self.fallback_base_url)
            if (
                address.scheme != "https"
                or not address.hostname
                or address.username
                or address.password
                or address.query
                or address.fragment
            ):
                raise ValueError(
                    "Use an HTTPS fallback provider URL without credentials or a query"
                )
        if (self.fallback_input_usd_per_million is None) != (
            self.fallback_output_usd_per_million is None
        ):
            raise ValueError("Configure both fallback token prices")
        if (self.input_usd_per_million is None) != (self.output_usd_per_million is None):
            raise ValueError("Configure both primary token prices")
        return self


def title_matches(title: str, subject: Category, target: ResearchTarget, now: datetime) -> bool:
    title = title.casefold()
    return (
        subject == target.category
        and target.published_at <= now
        and all(term in title for term in target.match_terms)
    )
