from apps.api.nxt_api.models import Catalog, Category, Duration, Story

STORY_LIMITS: dict[Duration, int] = {1: 1, 5: 6, 10: 8}


def briefing(catalog: Catalog, minutes: Duration, interests: list[Category]) -> list[Story]:
    stories = {story.slug: story for story in catalog.stories}
    ordered = [stories[slug] for slug in catalog.essentials if slug in stories]
    ordered.sort(key=lambda story: story.category not in interests)
    feature = stories.get(catalog.feature or "")
    if feature:
        ordered = [feature, *ordered]
    return ordered[: STORY_LIMITS[minutes]]
