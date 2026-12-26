import json
from datetime import date
from functools import cache
from pathlib import Path
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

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
Measurement = Literal["none", "vendor_reported", "independently_measured"]
Unit = Literal["%", "ms", "tokens/s", "points"]
Glyph = Literal["input", "process", "output", "review", "storage", "network", "device", "science"]
Key = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]{0,31}$")]
EvidenceKey = Annotated[str, StringConstraints(pattern=r"^(c[1-9]\d*|s[1-8])$")]
Evidence = Annotated[list[EvidenceKey], Field(min_length=1, max_length=5)]


def plain(value: str) -> str:
    if "<" in value or ">" in value or any(ord(char) < 32 for char in value):
        raise ValueError("Visual copy must be plain text")
    return value


Label = Annotated[str, StringConstraints(min_length=1, max_length=100), AfterValidator(plain)]
Copy = Annotated[str, StringConstraints(min_length=1, max_length=420), AfterValidator(plain)]


class VisualModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class BenchmarkFact(VisualModel):
    model: Label
    metric: Label
    unit: Unit
    value: float = Field(ge=0, le=1_000_000)
    conditions: Label

    @model_validator(mode="after")
    def range_for_unit(self) -> Self:
        if self.unit == "%" and self.value > 100:
            raise ValueError("Percentage values must be between 0 and 100")
        return self


class VisualStep(VisualModel):
    id: Key
    label: Label
    detail: Copy
    glyph: Glyph
    evidence: Evidence


class Milestone(VisualStep):
    date: date


class Connection(VisualModel):
    source: Key
    target: Key
    label: Label


class BenchmarkPoint(VisualModel):
    label: Label
    value: float = Field(ge=0, le=1_000_000)
    evidence: Evidence


class BenchmarkSeries(VisualModel):
    id: Key
    label: Label
    metric: Label
    unit: Unit
    conditions: Label
    origin: Literal["vendor_reported", "independently_measured"]
    caption: Copy
    points: list[BenchmarkPoint] = Field(min_length=2, max_length=8)

    @model_validator(mode="after")
    def valid_points(self) -> Self:
        if len({point.label for point in self.points}) != len(self.points):
            raise ValueError("Benchmark model labels must be distinct within a test")
        if self.unit == "%" and any(point.value > 100 for point in self.points):
            raise ValueError("Percentage values must be between 0 and 100")
        return self


def distinct_ids(items: list) -> None:
    if len({item.id for item in items}) != len(items):
        raise ValueError("Visual items must have distinct identifiers")


class VisualBase(VisualModel):
    version: Literal[1] = 1
    title: Label
    caption: Copy
    accessibility_description: Copy
    evidence: Evidence


class SequenceVisual(VisualBase):
    type: Literal["workflow", "concept", "steps"]
    steps: list[VisualStep] = Field(min_length=2, max_length=5)

    @model_validator(mode="after")
    def distinct(self) -> Self:
        distinct_ids(self.steps)
        return self


class TimelineVisual(VisualBase):
    type: Literal["timeline"]
    milestones: list[Milestone] = Field(min_length=2, max_length=6)

    @model_validator(mode="after")
    def ordered(self) -> Self:
        distinct_ids(self.milestones)
        dates = [item.date for item in self.milestones]
        if dates != sorted(set(dates)):
            raise ValueError("Timeline dates must be distinct and in ascending order")
        return self


class ComparisonVisual(VisualBase):
    type: Literal["before_after"]
    before: VisualStep
    after: VisualStep

    @model_validator(mode="after")
    def distinct(self) -> Self:
        distinct_ids([self.before, self.after])
        return self


class NetworkVisual(VisualBase):
    type: Literal["architecture", "knowledge_map"]
    nodes: list[VisualStep] = Field(min_length=2, max_length=5)
    connections: list[Connection] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def connected(self) -> Self:
        distinct_ids(self.nodes)
        ids = {node.id for node in self.nodes}
        pairs = {(edge.source, edge.target) for edge in self.connections}
        if (
            len(pairs) != len(self.connections)
            or any(left == right for left, right in pairs)
            or {node for pair in pairs for node in pair} != ids
        ):
            raise ValueError("Connections must link the listed nodes")
        return self


class BenchmarkVisual(VisualBase):
    type: Literal["benchmark"]
    series: list[BenchmarkSeries] = Field(min_length=1, max_length=4)

    @model_validator(mode="after")
    def distinct(self) -> Self:
        distinct_ids(self.series)
        return self


class MediaVisual(VisualBase):
    type: Literal["media"]
    asset_id: Key


VisualSpec = Annotated[
    SequenceVisual
    | TimelineVisual
    | ComparisonVisual
    | NetworkVisual
    | BenchmarkVisual
    | MediaVisual,
    Field(discriminator="type"),
]


@cache
def approved_media() -> dict[str, dict]:
    path = Path(__file__).resolve().parents[3] / "packages/schemas/visual-media.json"
    return json.loads(path.read_text(encoding="utf-8"))


def ref_groups(visual: VisualSpec) -> list[list[str]]:
    refs = [visual.evidence]
    if isinstance(visual, SequenceVisual):
        refs.extend(item.evidence for item in visual.steps)
    elif isinstance(visual, TimelineVisual):
        refs.extend(item.evidence for item in visual.milestones)
    elif isinstance(visual, ComparisonVisual):
        refs.extend([visual.before.evidence, visual.after.evidence])
    elif isinstance(visual, NetworkVisual):
        refs.extend(item.evidence for item in visual.nodes)
    elif isinstance(visual, BenchmarkVisual):
        refs.extend(item.evidence for series in visual.series for item in series.points)
    return refs
