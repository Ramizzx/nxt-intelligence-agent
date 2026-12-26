from datetime import date

import pytest
from pydantic import ValidationError

from agents.visualization.evidence import confirmed_benchmark, verified_milestone
from agents.visualization.plan import attach_visual, brief
from apps.api.nxt_api.models import Story
from apps.api.nxt_api.repository import load_demo
from apps.api.nxt_api.visual_models import BenchmarkFact


def demo(slug: str) -> Story:
    return next(story for story in load_demo().stories if story.slug == slug)


def test_all_demo_stories_have_valid_evidence_linked_visuals():
    stories = load_demo().stories
    assert all(story.visual for story in stories)
    assert {story.visual.type for story in stories} == {
        "workflow",
        "concept",
        "steps",
        "timeline",
        "before_after",
        "architecture",
        "knowledge_map",
        "benchmark",
        "media",
    }


def test_live_benchmark_plans_require_a_comparable_report():
    demo_story = demo("gpt-5")
    story = demo_story.model_copy(update={"visual": None})
    visual = attach_visual(story).visual
    assert visual.type == "benchmark" and len(visual.series) == 2
    assert {point.value for series in visual.series for point in series.points} >= {
        85.7,
        71.0,
        54.7,
    }
    first, second = story.evidence.claims[:2]
    different = second.model_copy(
        update={
            "benchmark": second.benchmark.model_copy(
                update={"conditions": "Different test conditions"}
            ),
        }
    )
    incomparable = story.model_copy(
        update={
            "evidence": story.evidence.model_copy(update={"claims": [first, different]}),
        }
    )
    assert attach_visual(incomparable).visual.type != "benchmark"


@pytest.mark.parametrize("mutation", ["value", "source", "conditions", "model", "origin"])
def test_benchmark_rejects_values_detached_from_their_evidence(mutation):
    data = demo("gpt-5").model_dump(mode="json")
    series = data["visual"]["series"][0]
    point = series["points"][0]
    if mutation == "value":
        point["value"] = 85.8
    if mutation == "source":
        point["evidence"] = ["s2"]
    if mutation == "conditions":
        series["conditions"] = "Different protocol"
    if mutation == "model":
        point["label"] = "Unreported model"
    if mutation == "origin":
        series["origin"] = "independently_measured"
    with pytest.raises(ValidationError, match="verified measurements"):
        Story.model_validate(data)


def test_visual_contract_rejects_markup_unknown_media_and_unverified_dates():
    data = demo("notebooklm-video").model_dump(mode="json")
    data["visual"]["steps"][0]["detail"] = "<div>A generated interface</div>"
    with pytest.raises(ValidationError, match="plain text"):
        Story.model_validate(data)
    data = demo("webb-twa-7").model_dump(mode="json")
    data["visual"]["asset_id"] = "arbitrary-image"
    with pytest.raises(ValidationError, match="approved asset"):
        Story.model_validate(data)
    data = demo("genie-3").model_dump(mode="json")
    data["visual"]["milestones"][0]["date"] = "2024-02-22"
    with pytest.raises(ValidationError, match="verified date"):
        Story.model_validate(data)


def test_benchmark_and_date_proofs_require_exact_evidence():
    fact = BenchmarkFact(
        model="Atlas", metric="Orchid test", value=85.7, unit="%", conditions="with tools disabled"
    )
    assert confirmed_benchmark(fact, "In the Orchid test with tools disabled, Atlas scored 85.7%.")
    assert not confirmed_benchmark(
        fact, "In the Orchid test with tools disabled, Atlas mini scored 85.7%."
    )
    assert not confirmed_benchmark(
        fact, "In the Orchid test with tools disabled, Atlas scored 85.7 ms."
    )
    assert not confirmed_benchmark(
        fact, "In the Orchid test with tools enabled, Atlas scored 85.7%."
    )
    claim = "The fictional release was announced on March 2, 2025."
    assert verified_milestone(claim, [claim]) == date(2025, 3, 2)
    assert verified_milestone(claim, ["There was a fictional release."]) is None


def test_visual_copy_preserves_thresholds_when_removing_markup():
    assert brief("<p>RAM <= 16 GB.</p>", 100) == "RAM at most 16 GB."
    assert (
        brief("The reported latency was <5 ms.", 100) == "The reported latency was less than 5 ms."
    )
