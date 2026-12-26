import re
from datetime import date, datetime

from apps.api.nxt_api.visual_models import BenchmarkFact

DATE_LITERAL = re.compile(
    r"\b\d{4}-\d{2}-\d{2}\b|\b(?:January|February|March|April|May|June|July|August|"
    r"September|October|November|December) \d{1,2}, \d{4}\b",
    re.I,
)


def confirmed_benchmark(fact: BenchmarkFact, excerpt: str) -> bool:
    text = " ".join(excerpt.casefold().split())
    if fact.metric.casefold() not in text or fact.conditions.casefold() not in text:
        return False
    model = re.escape(fact.model.casefold())
    unit = r"(?:%|percent)" if fact.unit == "%" else re.escape(fact.unit)
    pair = rf"(?<![\w-]){model}(?:\s+(?:scored|achieved|recorded|reached|measured))?\s*:?[ ]*([0-9]+(?:\.[0-9]+)?)\s*{unit}(?![\w/])"
    return any(float(value) == fact.value for value in re.findall(pair, text))


def verified_milestone(claim: str, excerpts: list[str]) -> date | None:
    found = set(DATE_LITERAL.findall(claim))
    if len(found) != 1:
        return None
    value = found.pop()
    if not any(value.casefold() in excerpt.casefold() for excerpt in excerpts):
        return None
    try:
        return (
            date.fromisoformat(value)
            if value[0].isdigit()
            else datetime.strptime(value, "%B %d, %Y").date()
        )
    except ValueError:
        return None
