from datetime import date

from pydantic import BaseModel

from apps.api.nxt_api.models import Category, Source, StoryKind


class Evidence(BaseModel):
    slug: str
    category: Category
    kind: StoryKind
    source: Source
    date: date
    excerpt: str
    is_primary: bool = True
