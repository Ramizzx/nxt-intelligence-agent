from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from .settings import https_url
from .visual_models import (
    BenchmarkFact,
    BenchmarkVisual,
    ClaimKind,
    Measurement,
    MediaVisual,
    TimelineVisual,
    VisualSpec,
    approved_media,
    ref_groups,
)

Category = Literal["AI", "Technology", "Science", "Business", "Sports", "Entertainment"]
ReadingMode = Literal["simple", "professional", "technical"]
StoryKind = Literal["Model", "Tool", "Research", "Story"]
Duration = Literal[1, 5, 10]


class Source(BaseModel):
    publisher: str = Field(min_length=1, max_length=100)
    author: str | None = Field(default=None, min_length=1, max_length=180)
    title: str = Field(min_length=1, max_length=220)
    url: str = Field(min_length=9, max_length=2000)

    validate_url = field_validator("url")(https_url)


class Art(BaseModel):
    src: str = Field(pattern=r"^/images/[a-z0-9-]+\.webp$")
    alt: str = Field(min_length=1, max_length=220)
    credit: str = Field(min_length=1, max_length=220)


class Explanation(BaseModel):
    simple: str = Field(min_length=15, max_length=1200)
    professional: str = Field(min_length=15, max_length=1200)
    technical: str = Field(min_length=15, max_length=1200)


class Sections(BaseModel):
    what: Explanation
    how: Explanation
    why: Explanation
    action: Explanation
    limits: Explanation


class DraftCopy(BaseModel):
    title: str = Field(min_length=1, max_length=130)
    dek: str = Field(min_length=1, max_length=320)
    sections: Sections


class StoryClaim(BaseModel):
    id: str = Field(pattern=r"^c[1-9]\d*$")
    text: str = Field(max_length=280)
    measurement: Measurement
    source_urls: list[str] = Field(min_length=1, max_length=8)
    kind: ClaimKind | None = None
    benchmark: BenchmarkFact | None = None
    milestone: date | None = None


class StoryEvidence(BaseModel):
    claims: list[StoryClaim] = Field(max_length=12)
    fields: dict[str, list[str]]


class Story(DraftCopy):
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=100)
    category: Category
    kind: StoryKind
    published_at: date
    minutes: int = Field(ge=1, le=10)
    tags: list[str] = Field(default_factory=list, max_length=12)
    sources: list[Source] = Field(min_length=1, max_length=8)
    art: Art | None = None
    takeaway: Explanation | None = None
    evidence: StoryEvidence | None = None
    editorial_score: float | None = Field(default=None, ge=0, le=100)
    visual: VisualSpec | None = None

    @model_validator(mode="after")
    def visual_evidence(self) -> "Story":
        if self.visual is None:
            return self
        urls = {source.url for source in self.sources}
        claims = {claim.id: claim for claim in self.evidence.claims} if self.evidence else {}
        sources = {f"s{index}" for index in range(1, len(self.sources) + 1)}
        for refs in ref_groups(self.visual):
            if any(
                ref not in sources
                and (ref not in claims or not set(claims[ref].source_urls) <= urls)
                for ref in refs
            ):
                raise ValueError("Visual evidence must resolve to the story's claims or sources")
        if isinstance(self.visual, BenchmarkVisual):
            for series in self.visual.series:
                report_urls = []
                for point in series.points:
                    fact = BenchmarkFact(
                        model=point.label,
                        metric=series.metric,
                        unit=series.unit,
                        value=point.value,
                        conditions=series.conditions,
                    )
                    matching = [
                        claim
                        for ref in point.evidence
                        if (claim := claims.get(ref))
                        and claim.measurement == series.origin
                        and claim.benchmark == fact
                    ]
                    if not matching:
                        raise ValueError(
                            "Every benchmark point requires matching verified measurements"
                        )
                    report_urls.append({url for claim in matching for url in claim.source_urls})
                if not set.intersection(*report_urls):
                    raise ValueError("A benchmark series must share a comparable source report")
        if isinstance(self.visual, TimelineVisual):
            for item in self.visual.milestones:
                if not any(
                    ref in claims and claims[ref].milestone == item.date for ref in item.evidence
                ):
                    raise ValueError("Every timeline milestone requires a verified date")
        if isinstance(self.visual, MediaVisual):
            asset = approved_media().get(self.visual.asset_id)
            if not asset or asset["url"] not in urls:
                raise ValueError("Media requires an approved asset and its original source")
        return self


class Catalog(BaseModel):
    mode: Literal["demo", "live"]
    date: date
    updated_at: datetime | None = None
    feature: str | None = None
    essentials: list[str]
    emerging: list[str]
    stories: list[Story]


class Briefing(BaseModel):
    date: date
    minutes: Duration
    stories: list[Story]


class StoryPage(BaseModel):
    stories: list[Story]
    next_offset: int | None


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=500)
    mode: ReadingMode = "simple"
    context_slug: str | None = Field(
        default=None, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=100
    )
    conversation_id: UUID | None = None
    turn_id: UUID | None = None
    context_models: list[str] = Field(default_factory=list, max_length=2)

    @field_validator("question", mode="before")
    @classmethod
    def trim_question(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class Citation(Source):
    story_slug: str | None = None
    model_id: str | None = None
    story_date: date | None = None
    source_date: date | None = None
    origin: str | None = None


class AskBlock(BaseModel):
    kind: Literal["facts", "analysis", "uncertainty"]
    text: str = Field(min_length=1, max_length=1600)
    citations: list[int] = Field(default_factory=list, max_length=16)


class AskResponse(BaseModel):
    answer: str
    citations: list[Citation]
    matched_story: str | None = None
    status: Literal["answered", "insufficient_evidence"]
    blocks: list[AskBlock] = Field(default_factory=list, max_length=12)
    follow_ups: list[str] = Field(default_factory=list, max_length=3)
    model_ids: list[str] = Field(default_factory=list, max_length=4)
    conversation_id: UUID | None = None


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    mode: Literal["demo", "live"]
