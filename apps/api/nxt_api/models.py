from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from .settings import https_url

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
    measurement: Literal["none", "vendor_reported", "independently_measured"]
    source_urls: list[str] = Field(min_length=1, max_length=8)


class StoryEvidence(BaseModel):
    claims: list[StoryClaim] = Field(max_length=10)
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

    @field_validator("question", mode="before")
    @classmethod
    def trim_question(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class Citation(Source):
    story_slug: str


class AskResponse(BaseModel):
    answer: str
    citations: list[Citation]
    matched_story: str | None = None
    status: Literal["answered", "insufficient_evidence"]


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    mode: Literal["demo", "live"]
