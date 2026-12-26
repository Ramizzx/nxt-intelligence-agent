from datetime import UTC, date, datetime
from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from .settings import https_url

Key = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=80)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=640)]
SourceKind = Literal["official", "independent"]
EntryKind = Literal["model", "tool", "product"]
Modality = Literal["text", "image", "audio", "video", "embedding"]
Capability = Literal[
    "reasoning", "coding", "tool-calling", "structured-output", "embeddings", "video-generation"
]


class RadarRecord(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, hide_input_in_errors=True)


class Source(RadarRecord):
    title: Text
    publisher: Text
    url: Annotated[str, StringConstraints(max_length=1024)]
    kind: SourceKind
    published_on: date | None = None

    @field_validator("url")
    @classmethod
    def valid_url(cls, value: str) -> str:
        if any(char.isspace() or ord(char) < 32 for char in value) or "\\" in value:
            raise ValueError("Expected a navigable HTTPS URL")
        return https_url(value)


class Verified[T](RadarRecord):
    value: T
    checked_on: date
    refs: list[Key] = Field(min_length=1, max_length=6)


class Identity(RadarRecord):
    name: Text
    provider: Text


class Availability(RadarRecord):
    status: Literal["available", "preview", "rolling-out", "withdrawn"]
    scope: Text


class ContextWindow(RadarRecord):
    tokens: (
        Annotated[int, Field(gt=0, le=100_000_000, strict=True)]
        | Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,2}(\.[0-9]{1,3})?[KMB]$")]
    )
    scope: Literal["total context", "input limit", "sequence limit"]


class Price(RadarRecord):
    amount: float = Field(ge=0, strict=True)
    currency: Literal["USD", "EUR", "GBP"]
    unit: Literal["million tokens", "request", "second", "month"]
    direction: Literal["input", "output", "service"]
    basis: Literal["standard", "cached", "batch", "subscription"]
    band: Text

    def comparison_key(self):
        return self.currency, self.unit, self.direction, self.basis, self.band

    @model_validator(mode="after")
    def validate_units(self) -> Self:
        if (self.unit == "million tokens") != (self.direction in {"input", "output"}):
            raise ValueError(
                "Token rates need an input or output direction and service rates need service"
            )
        if (self.unit == "month") != (self.basis == "subscription"):
            raise ValueError("Monthly rates must use the subscription basis")
        return self


class OfficialLinks(RadarRecord):
    docs: Key
    try_it: Key | None = None


class Benchmark(RadarRecord):
    name: Text
    suite: Key
    cohort: Key | None = None
    methodology: Text
    configuration: Text
    score: float = Field(ge=0, strict=True)
    unit: Literal["percent", "points", "minutes"]

    @model_validator(mode="after")
    def validate_score(self) -> Self:
        if self.unit == "percent" and self.score > 100:
            raise ValueError("Percentage scores must be at most 100")
        return self


class Guidance(RadarRecord):
    audience: Text
    use_cases: list[Text] = Field(min_length=1, max_length=5)


class Predecessor(RadarRecord):
    id: Key
    change: Text


Labels = Annotated[list[Text], Field(min_length=1, max_length=12)]
Modalities = Annotated[list[Modality], Field(min_length=1, max_length=5)]
Capabilities = Annotated[list[Capability], Field(min_length=1, max_length=6)]
Rates = Annotated[list[Price], Field(min_length=1, max_length=16)]
Notes = Annotated[list[Verified[Text]], Field(max_length=8)]
Evaluations = Annotated[list[Verified[Benchmark]], Field(max_length=12)]


class Snapshot(RadarRecord):
    as_of: date
    sources: dict[Key, Source] = Field(min_length=1, max_length=24)
    identity: Verified[Identity]
    release: Verified[date]
    availability: Verified[Availability] | None = None
    weights: Verified[Literal["open-weight", "proprietary"]] | None = None
    inputs: Verified[Modalities] | None = None
    outputs: Verified[Modalities] | None = None
    context: Verified[ContextWindow] | None = None
    prices: Verified[Rates] | None = None
    license: Verified[Text] | None = None
    api: Verified[Text] | None = None
    capabilities: Verified[Capabilities] | None = None
    limitations: Verified[Labels] | None = None
    links: Verified[OfficialLinks]
    predecessor: Verified[Predecessor] | None = None
    guidance: Verified[Guidance] | None = None
    benchmarks: Evaluations = Field(default_factory=list)
    claims: Notes = Field(default_factory=list)
    independent: Notes = Field(default_factory=list)
    open_questions: Notes = Field(default_factory=list)

    @model_validator(mode="after")
    def evidence_integrity(self) -> Self:
        today = datetime.now(UTC).date()
        if not self.release.value <= self.as_of <= today:
            raise ValueError(
                "Release and snapshot dates must be chronological and not in the future"
            )
        for field_name in type(self).model_fields:
            value = getattr(self, field_name)
            values = [value] if isinstance(value, Verified) else value
            if not isinstance(values, list):
                continue
            for field in values:
                if not self.release.value <= field.checked_on <= today:
                    raise ValueError(f"{field_name} has an invalid verification date")
                expected = "independent" if field_name == "independent" else "official"
                cited = [self.sources.get(ref) for ref in field.refs]
                if len(set(field.refs)) != len(field.refs) or any(
                    source is None for source in cited
                ):
                    raise ValueError(f"{field_name} needs distinct, existing sources")
                allowed = {source.kind for source in cited if source}
                if (field_name == "benchmarks" and (len(allowed) != 1 or len(cited) != 1)) or (
                    field_name not in {"benchmarks", "open_questions"} and allowed != {expected}
                ):
                    raise ValueError(f"{field_name} has an incompatible evidence type")
                if any(
                    source.published_on and source.published_on > field.checked_on
                    for source in cited
                    if source
                ):
                    raise ValueError(f"{field_name} cites evidence published after verification")
        links = self.links.value
        if {links.docs, links.try_it} - {None, *self.links.refs}:
            raise ValueError("Official links must be cited in the links field")
        if self.prices:
            keys = [price.comparison_key() for price in self.prices.value]
            if len(set(keys)) != len(keys):
                raise ValueError("Each price must have a unique unit and billing scope")
        for label in (self.inputs, self.outputs, self.capabilities):
            if label and len(set(label.value)) != len(label.value):
                raise ValueError("Duplicate modality or capability")
        comparisons = [
            (item.refs[0], item.value.suite, item.value.cohort)
            for item in self.benchmarks
            if item.value.cohort is not None
        ]
        if len(set(comparisons)) != len(comparisons):
            raise ValueError("More than one result for a benchmark cohort")
        return self


class RadarEntry(RadarRecord):
    id: Key
    kind: EntryKind
    snapshots: list[Snapshot] = Field(min_length=1, max_length=50)

    @model_validator(mode="after")
    def chronological(self) -> Self:
        dates = [snapshot.as_of for snapshot in self.snapshots]
        if sorted(set(dates)) != dates:
            raise ValueError("Snapshots must have unique, ascending effective dates")
        release = self.snapshots[0].release.value
        if any(
            snapshot.release.value != release
            or (snapshot.predecessor and snapshot.predecessor.value.id == self.id)
            for snapshot in self.snapshots
        ):
            raise ValueError("Release dates must agree and predecessors must be separate entries")
        return self


class RadarCatalog(RadarRecord):
    mode: Literal["demo", "live"]
    entries: list[RadarEntry] = Field(max_length=100)

    @model_validator(mode="after")
    def unique_entries(self) -> Self:
        if len({entry.id for entry in self.entries}) != len(self.entries):
            raise ValueError("Radar entry IDs must be unique")
        return self


class RadarProfile(RadarRecord):
    mode: Literal["demo", "live"]
    entry: RadarEntry
