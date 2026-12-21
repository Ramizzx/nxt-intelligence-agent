import re
import zlib

from apps.api.nxt_api.models import Story

DIMENSIONS = 384
STOP = set(
    "about after also are can could did does for from have how into its make more need new now "
    "one should show than that the their them there these they thing this use was were what when "
    "where which who why will with would you your tell help please much kind model models story "
    "stories work works happened matter compare does has latest today".split()
)


def terms(text: str) -> set[str]:
    text = text.lower()
    words = re.findall(r"[a-z0-9]{3,}", text)
    compounds = re.findall(r"[a-z0-9]{2,}(?:-[a-z0-9]+)+", text)
    return set(words + compounds) - STOP


def story_text(story: Story) -> str:
    return " ".join([story.slug, story.title, *story.tags, story.dek, story.sections.what.simple])


def vector_for(text: str) -> str:
    buckets = [0] * DIMENSIONS
    for word in terms(text):
        buckets[zlib.crc32(word.encode()) % DIMENSIONS] += 1
    return "[" + ",".join(str(bucket) for bucket in buckets) + "]"


def relevant(question: str, stories: list[Story], context_slug: str | None) -> list[Story]:
    query = terms(question)
    if re.search(
        r"\b(current|live|today's)\s+(price|score|weather|stock|exchange rate)", question, re.I
    ):
        return []
    ranked: list[tuple[int, Story]] = []
    for story in stories:
        names = terms(" ".join([story.slug, story.title, *story.tags]))
        score = len(names & query) * 3 + len((terms(story_text(story)) - names) & query)
        if score >= 3:
            ranked.append((score, story))
    if ranked:
        ranked.sort(key=lambda item: item[0], reverse=True)
        return [story for score, story in ranked if score * 2 >= ranked[0][0]][:3]
    contextual = re.search(r"\b(it|its|this|that|they|their|them)\b", question, re.I)
    if context_slug and contextual:
        return [story for story in stories if story.slug == context_slug]
    return []
