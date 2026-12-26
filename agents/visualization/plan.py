import re
from collections import defaultdict

from apps.api.nxt_api.models import Story, StoryClaim
from apps.api.nxt_api.visual_models import (
    BenchmarkPoint,
    BenchmarkSeries,
    BenchmarkVisual,
    ComparisonVisual,
    Connection,
    MediaVisual,
    Milestone,
    NetworkVisual,
    SequenceVisual,
    TimelineVisual,
    VisualSpec,
    VisualStep,
    approved_media,
)

WORKFLOW_CUES = re.compile(r"\b(?:agent|agentic|pipeline|workflow|orchestration)\b", re.I)
BEFORE = re.compile(r"\b(?:previously|before|formerly|earlier)\b", re.I)
AFTER = re.compile(r"\b(?:now|after|newly|instead)\b", re.I)
MARKUP_TAG = re.compile(r"</?[a-zA-Z][a-zA-Z0-9]*(?:\s[^<>]*)?/?>")


def brief(text: str, limit: int) -> str:
    text = MARKUP_TAG.sub(" ", text)
    for operator, words in (
        ("<=", "at most"),
        (">=", "at least"),
        ("<", "less than"),
        (">", "greater than"),
    ):
        text = text.replace(operator, f" {words} ")
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    shortened = text[: limit - 1].rsplit(" ", 1)[0]
    return (shortened or text[: limit - 1]) + "…"


def story_steps(story: Story) -> list[VisualStep]:
    bindings = (
        ("what", "What changed", "input"),
        ("how", "How it works", "process"),
        ("why", "Why it matters", "output"),
        ("limits", "What to check", "review"),
    )
    steps = []
    seen = set()
    for section, label, glyph in bindings:
        detail = brief(getattr(story.sections, section).simple, 290)
        if not detail or detail.casefold() in seen:
            continue
        seen.add(detail.casefold())
        evidence = story.evidence.fields.get(f"simple.{section}", []) if story.evidence else []
        steps.append(
            VisualStep(
                id=section,
                label=label,
                detail=detail,
                glyph=glyph,
                evidence=evidence[:5] or ["s1"],
            )
        )
    if not steps:
        steps.append(
            VisualStep(
                id="what",
                label="What changed",
                detail=brief(story.dek, 290) or "Review the published explanation.",
                glyph="input",
                evidence=["s1"],
            )
        )
    if len(steps) < 2:
        steps.append(
            VisualStep(
                id="source",
                label="Where to verify",
                detail=brief(story.sources[0].title, 290)
                or "Read the original source for context.",
                glyph="review",
                evidence=["s1"],
            )
        )
    return steps


def verified_series(claims: list[StoryClaim]) -> list[BenchmarkSeries]:
    groups = defaultdict(dict)
    for claim in claims:
        fact = claim.benchmark
        if not fact or claim.measurement == "none":
            continue
        for url in claim.source_urls:
            key = (fact.metric, fact.unit, fact.conditions, claim.measurement, url)
            groups[key][fact.model] = BenchmarkPoint(
                label=fact.model, value=fact.value, evidence=[claim.id]
            )
    result = []
    covered = set()
    for (metric, unit, conditions, origin, _), points in sorted(
        groups.items(), key=lambda pair: (-len(pair[1]), pair[0])
    ):
        if len(points) < 2 or (metric, unit, conditions, origin) in covered:
            continue
        covered.add((metric, unit, conditions, origin))
        result.append(
            BenchmarkSeries(
                id=f"test-{len(result) + 1}",
                label=metric,
                metric=metric,
                unit=unit,
                conditions=conditions,
                origin=origin,
                caption=conditions,
                points=list(points.values())[:8],
            )
        )
        if len(result) == 4:
            break
    return result


def plan_visual(story: Story) -> VisualSpec:
    """Select an explanatory layout using the verified story contract."""
    if story.visual is not None:
        return story.visual
    sources = {source.url: f"s{index}" for index, source in enumerate(story.sources, 1)}
    for asset_id, asset in approved_media().items():
        if asset["url"] in sources:
            return MediaVisual(
                type="media",
                asset_id=asset_id,
                title="Look at the original evidence",
                caption="Use the source credit to read the publisher's explanation of the image.",
                accessibility_description=asset["alt"],
                evidence=[sources[asset["url"]]],
            )
    claims = story.evidence.claims if story.evidence else []
    scores = verified_series(claims)
    if scores:
        return BenchmarkVisual(
            type="benchmark",
            title="How the models compare",
            caption="Compare scores within each test and check the conditions beside it.",
            accessibility_description="Bar chart and data table of reported model scores with original evidence links.",
            evidence=scores[0].points[0].evidence,
            series=scores,
        )
    dates = {
        claim.milestone: claim
        for claim in claims
        if claim.milestone is not None and claim.milestone <= story.published_at
    }
    if len(dates) >= 2:
        return TimelineVisual(
            type="timeline",
            title="How the story developed",
            caption="These milestones are dated in the original evidence.",
            accessibility_description="Select a dated milestone to read what happened and open its sources.",
            evidence=[dates[min(dates)].id],
            milestones=[
                Milestone(
                    id=f"event-{index}",
                    date=day,
                    label=brief(claim.text, 68),
                    detail=brief(claim.text, 290),
                    glyph="output",
                    evidence=[claim.id],
                )
                for index, (day, claim) in enumerate(sorted(dates.items())[-6:], 1)
            ],
        )
    before = next((claim for claim in claims if BEFORE.search(claim.text)), None)
    after = next((claim for claim in claims if claim != before and AFTER.search(claim.text)), None)
    if before and after:
        return ComparisonVisual(
            type="before_after",
            title="What changed",
            caption="Switch between the two conditions described in the evidence.",
            accessibility_description="A qualitative comparison with a separately cited description for each condition.",
            evidence=[before.id, after.id],
            before=VisualStep(
                id="before",
                label="Before",
                detail=brief(before.text, 290),
                glyph="input",
                evidence=[before.id],
            ),
            after=VisualStep(
                id="after",
                label="After",
                detail=brief(after.text, 290),
                glyph="output",
                evidence=[after.id],
            ),
        )

    steps = story_steps(story)
    pieces = [claim for claim in claims if claim.kind in {"architecture", "specification"}]
    if len(pieces) >= 2:
        details = [
            VisualStep(
                id=f"part-{index}",
                label=brief(claim.text, 58),
                detail=brief(claim.text, 290),
                glyph="process",
                evidence=[claim.id],
            )
            for index, claim in enumerate(pieces[:4], 1)
        ]
        return NetworkVisual(
            type="architecture",
            title="Inside the system",
            caption="The central node shows the change. Its connections lead to documented system details.",
            accessibility_description="Select a system detail to read the corresponding verified claim.",
            evidence=steps[0].evidence,
            nodes=[steps[0], *details],
            connections=[
                Connection(source=steps[0].id, target=item.id, label="System detail")
                for item in details
            ],
        )
    if story.kind == "Research" and len(steps) >= 3:
        return NetworkVisual(
            type="knowledge_map",
            title="How the evidence fits together",
            caption="Explore the observation, its mechanism, and the limits of the finding.",
            accessibility_description="A knowledge map linking the finding to related parts of its explanation.",
            evidence=steps[0].evidence,
            nodes=steps,
            connections=[
                Connection(source=steps[0].id, target=item.id, label=item.label)
                for item in steps[1:]
            ],
        )
    sequence = "steps"
    if len(steps) >= 3:
        sequence = "workflow" if WORKFLOW_CUES.search(story.title) else "concept"
    return SequenceVisual(
        type=sequence,
        title={
            "workflow": "Walk through the workflow",
            "concept": "Understand the concept",
            "steps": "Read the evidence in steps",
        }[sequence],
        caption="Explore each part of the explanation and open the original evidence.",
        accessibility_description="An ordered visual guide with labels, explanatory text, and evidence links for each part.",
        evidence=steps[0].evidence,
        steps=steps,
    )


def attach_visual(story: Story) -> Story:
    if story.visual is not None:
        return story
    data = story.model_dump(mode="json")
    data["visual"] = plan_visual(story).model_dump(mode="json")
    return Story.model_validate(data)
