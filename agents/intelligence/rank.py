import re
from datetime import datetime

from .config import Weights
from .schemas import Candidate, LedgerEntry, Rank

EVENT_SIGNAL = re.compile(
    r"\b(?:announce[sd]?|launch(?:es|ed)?|release[sd]?|preview|publish(?:es|ed)?|update|introduce[sd]?|research)\b",
    re.I,
)
IMPACT_SIGNAL = re.compile(
    r"\b(?:api|developer|available|support|access|pricing|deploy|open.weight|open.source|license|workflow)\b",
    re.I,
)
RELEVANCE = {
    "AI": 1.0,
    "Technology": 0.9,
    "Science": 0.62,
    "Business": 0.50,
    "Sports": 0.28,
    "Entertainment": 0.28,
}
KIND_IMPORTANCE = {"Model": 0.68, "Tool": 0.62, "Research": 0.62, "Story": 0.45}


def rank_candidate(
    candidate: Candidate, as_of: datetime, weights: Weights, ledger: list[LedgerEntry] = ()
) -> Rank:
    age_days = max(0, (as_of - candidate.published_at).total_seconds() / 86400)
    observed_days = max(0, (as_of - candidate.first_seen_at).total_seconds() / 86400)
    reliability = (0.5 if candidate.primary else 0.25) + candidate.priority / 200
    for source in ledger:
        if source.status == "retrieved":
            reliability = max(
                reliability, (0.5 if source.primary else 0.25) + source.priority / 200
            )
    values = {
        "importance": KIND_IMPORTANCE[candidate.kind]
        + (0.2 if EVENT_SIGNAL.search(candidate.title) else 0),
        "novelty": max(0, 1 - max(age_days, observed_days) / 30),
        "recency": max(0, 1 - age_days / 7),
        "impact": 0.8 if IMPACT_SIGNAL.search(candidate.title) else 0.45,
        "reliability": reliability,
        "relevance": RELEVANCE[candidate.category],
    }
    configured = weights.model_dump()
    score = (
        sum(values[key] * value for key, value in configured.items())
        * 100
        / sum(configured.values())
    )
    return Rank(**{key: round(value, 4) for key, value in values.items()}, score=round(score, 2))
