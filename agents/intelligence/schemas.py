from typing import Literal, TypedDict

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from apps.api.nxt_api.models import Category, StoryKind

SourceRole = Literal[
    "announcement", "documentation", "primary", "independent_reporting", "independent_measurement"
]
ClaimKind = Literal[
    "event",
    "architecture",
    "capability",
    "availability",
    "pricing",
    "specification",
    "benchmark",
    "limitation",
    "context",
]
ClaimStatus = Literal[
    "verified", "unsupported", "contradicted", "unverified_announcement", "rumor", "outdated"
]
Measurement = Literal["none", "vendor_reported", "independently_measured"]
WorkflowStatus = Literal["running", "review", "withheld", "ready"]
JsonObject = dict[str, object]


class Structured(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Candidate(Structured):
    cluster_id: int
    title: str
    category: Category
    kind: StoryKind
    language: str
    published_at: AwareDatetime
    first_seen_at: AwareDatetime
    coverage: int
    primary: bool
    priority: int
    canonical_url: str


class LedgerEntry(Structured):
    id: str
    source_id: str
    url: str
    title: str
    publisher: str
    author: str | None = None
    role: SourceRole
    primary: bool
    priority: int
    published_at: AwareDatetime
    retrieved_at: AwareDatetime
    excerpt: str = Field(max_length=500)
    status: Literal["retrieved", "metadata_only", "unavailable", "quarantined"]


class EvidenceQuote(Structured):
    source_id: str
    quote: str = Field(min_length=15, max_length=350)
    relation: Literal["supports", "contradicts"]


class ProposedClaim(Structured):
    text: str = Field(min_length=12, max_length=280)
    kind: ClaimKind
    signal: Literal["stated", "unverified_announcement", "rumor"]
    evidence: list[EvidenceQuote] = Field(max_length=5)


class ExtractedClaims(Structured):
    claims: list[ProposedClaim] = Field(max_length=10)


class VerifiedClaim(Structured):
    id: str
    text: str
    kind: ClaimKind
    status: ClaimStatus
    measurement: Measurement = "none"
    evidence: list[EvidenceQuote]


class Rank(Structured):
    importance: float
    novelty: float
    recency: float
    impact: float
    reliability: float
    relevance: float
    score: float


class Statement(Structured):
    text: str = Field(max_length=620)
    claim_ids: list[str] = Field(max_length=5)


class SummaryMode(Structured):
    what: Statement
    how: Statement
    why: Statement
    action: Statement
    limits: Statement
    takeaway: Statement


class Summary(Structured):
    title: Statement
    dek: Statement
    simple: SummaryMode
    professional: SummaryMode
    technical: SummaryMode

    def fields(self) -> dict[str, Statement]:
        result = {"title": self.title, "dek": self.dek}
        for level in ("simple", "professional", "technical"):
            for field in SummaryMode.model_fields:
                result[f"{level}.{field}"] = getattr(getattr(self, level), field)
        return result


class AuditIssue(Structured):
    field: str = Field(min_length=1, max_length=40)
    code: Literal[
        "claim_not_supported",
        "contradiction",
        "misleading",
        "missing_attribution",
        "exaggerated",
        "reading_level",
    ]


class SemanticAudit(Structured):
    checked: list[str] = Field(max_length=20)
    issues: list[AuditIssue] = Field(max_length=20)


class ModelUsage(Structured):
    stage: str
    provider: Literal["primary", "fallback"]
    model: str
    outcome: Literal["ok", "invalid_output", "unavailable", "timeout"]
    input_tokens: int | None = Field(default=None, ge=0)
    output_tokens: int | None = Field(default=None, ge=0)
    estimated_usd: float | None = Field(default=None, ge=0)


class Trace(Structured):
    stage: str
    started_at: AwareDatetime
    duration_ms: int
    outcome: str
    detail: str = ""


class ReviewDecision(Structured):
    action: Literal["withhold", "use_verified"]


class WorkflowState(TypedDict, total=False):
    run_id: str
    as_of: str
    candidate: JsonObject
    archive: list[JsonObject]
    ledger: list[JsonObject]
    claims: list[JsonObject]
    rank: JsonObject
    summary: JsonObject | None
    story: JsonObject | None
    traces: list[JsonObject]
    usage: list[JsonObject]
    issues: list[str]
    attempt: int
    fetches: int
    status: WorkflowStatus
    reason: str
    decision: str
