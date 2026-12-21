import re
import unicodedata
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

from langdetect import DetectorFactory, LangDetectException, detect_langs
from pydantic import BaseModel, Field

from apps.api.nxt_api.models import Category, StoryKind

from .config import IngestionSource, canonical_url

DetectorFactory.seed = 0
MIN_DATE = datetime(1990, 1, 1, tzinfo=UTC)
SNIPPET_LIMIT = 500


@dataclass(frozen=True)
class Candidate:
    title: str
    url: str
    published: str | datetime | None
    external_id: str = ""
    description: str = ""
    publisher: str = ""
    author: str = ""
    citation_url: str = ""
    language: str = ""
    topics: tuple[str, ...] = ()


class Article(BaseModel):
    title: str = Field(min_length=1, max_length=220)
    title_key: str = Field(min_length=1, max_length=440)
    canonical_url: str = Field(max_length=2000)
    citation_url: str = Field(max_length=2000)
    publisher: str = Field(min_length=1, max_length=100)
    author: str | None = Field(default=None, min_length=1, max_length=180)
    external_id: str = Field(min_length=1, max_length=2000)
    published_at: datetime
    language: str = Field(pattern=r"^[a-z]{2,3}$")
    category: Category
    kind: StoryKind
    excerpt: str = Field(default="", max_length=SNIPPET_LIMIT)
    model_allowed: bool = False


class PlainText(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.ignored: str | None = None

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "template", "noscript"} and not self.ignored:
            self.ignored = tag

    def handle_endtag(self, tag):
        if tag == self.ignored:
            self.ignored = None

    def handle_data(self, data):
        if not self.ignored:
            self.parts.append(data)


def text(value: str, limit: int) -> str:
    parser = PlainText()
    parser.feed(value[:10000])
    parser.close()
    cleaned = " ".join(" ".join(parser.parts).split())
    if len(cleaned) > limit:
        trimmed = cleaned[:limit].rsplit(" ", 1)[0]
        return trimmed if len(trimmed) >= limit // 2 else cleaned[:limit]
    return cleaned


def title_key(value: str) -> str:
    return " ".join(re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", value).casefold()))[:440]


def byline(value: str) -> str | None:
    filtered = re.sub(r"\S+@\S+\.[^\s(),<>]+", "", value).strip(" (),")
    return text(filtered, 180) or None


def detect_language(title: str, excerpt: str, hint: str = "") -> str:
    fallback = re.split("[-_]", hint.lower(), maxsplit=1)[0]
    if not re.fullmatch(r"[a-z]{2,3}", fallback):
        fallback = "und"
    value = f"{title} {excerpt}"
    if sum(char.isalpha() for char in value) < 30:
        return fallback
    try:
        languages = detect_langs(value)
    except LangDetectException:
        return fallback
    return languages[0].lang.split("-")[0] if languages and languages[0].prob >= 0.8 else fallback


def classify(
    source: IngestionSource, heading: str, topics: tuple[str, ...]
) -> tuple[Category, StoryKind]:
    terms = f"{heading} {' '.join(topics)}".lower()
    if source.connector == "huggingface":
        return "AI", "Model"
    if source.connector == "arxiv":
        return (
            "AI"
            if any(topic.lower() in {"cs.ai", "cs.cl", "cs.lg"} for topic in topics)
            else source.category
        ), "Research"
    if source.category in {"Technology", "AI"}:
        if re.search(
            r"\b(ai|llm|artificial intelligence|gpt|gemini|claude|openai|hugging face)\b", terms
        ):
            kind = (
                "Model"
                if re.search(r"\b(model|weights|gpt|gemini|claude)\b", terms)
                else source.kind
            )
            return "AI", kind
    return source.category, source.kind


def approved_link(value: str, source: IngestionSource) -> str:
    address = canonical_url(value)
    if urlsplit(address).netloc not in source.link_hosts:
        raise ValueError("Article host is outside the source's approved scope")
    return address


def normalize(raw: Candidate, source: IngestionSource, now: datetime) -> Article:
    published = (
        datetime.fromisoformat(raw.published) if isinstance(raw.published, str) else raw.published
    )
    if published is None or published.tzinfo is None:
        raise ValueError("Publication timestamp requires a time zone")
    published = published.astimezone(UTC)
    if published < MIN_DATE or published > now + timedelta(minutes=2):
        raise ValueError("Publication timestamp is out of range")
    heading = text(raw.title, 220)
    address = approved_link(raw.url, source)
    citation = approved_link(raw.citation_url, source) if raw.citation_url else address
    excerpt = ""
    if source.permission and source.permission.content != "metadata":
        excerpt = text(raw.description, source.permission.max_excerpt_chars)
    category, kind = classify(source, heading, raw.topics)
    external_id = raw.external_id.strip() or citation
    if len(external_id.encode()) > 1024 or any(ord(char) < 32 for char in external_id):
        external_id = "sha256:" + sha256(external_id.encode()).hexdigest()
    return Article(
        title=heading,
        title_key=title_key(heading),
        canonical_url=address,
        citation_url=citation,
        publisher=text(raw.publisher, 100) or source.publisher,
        author=byline(raw.author),
        external_id=external_id,
        published_at=published,
        language=detect_language(heading, excerpt, raw.language),
        category=category,
        kind=kind,
        excerpt=excerpt,
        model_allowed=bool(source.permission and source.permission.allow_model_processing),
    )


class PageMetadata(HTMLParser):
    """Read head metadata from a permitted public article."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.in_head = True
        self.canonical = ""
        self.description = ""
        self.directives: list[str] = []
        self.paywall = False
        self.language = ""

    def handle_starttag(self, tag, attrs):
        data = dict(attrs)
        if tag == "body":
            self.in_head = False
        if tag == "html":
            self.language = data.get("lang") or ""
        if not self.in_head:
            if tag in {"div", "section", "article"}:
                classes = (data.get("class") or "").lower().split()
                self.paywall |= any(
                    name in {"paywall", "subscription-wall", "subscriber-only"} for name in classes
                )
            return
        if tag == "link" and "canonical" in (data.get("rel") or "").lower().split():
            self.canonical = data.get("href") or ""
        if tag == "meta":
            name = (data.get("name") or data.get("property") or "").lower()
            value = data.get("content") or ""
            if name in {"robots", "nxtbot"}:
                self.directives.append(value)
            if name in {"og:description", "description"} and not self.description:
                self.description = value

    def handle_endtag(self, tag):
        if tag == "head":
            self.in_head = False


def enrich_page(
    article: Article, source: IngestionSource, body: str, robots_header: str
) -> Article:
    parser = PageMetadata()
    parser.feed(body)
    if parser.paywall or re.search(
        r"""["']isAccessibleForFree["']\s*:\s*(?:false|["']false["'])""", body, re.I
    ):
        return article.model_copy(update={"excerpt": "", "model_allowed": False})
    directives = " ".join([robots_header, *parser.directives]).lower()
    if re.search(r"\b(?:none|noindex|nosnippet|noarchive|noai)\b", directives):
        return article.model_copy(update={"excerpt": "", "model_allowed": False})
    assert source.permission is not None
    mentions = [int(value) for value in re.findall(r"max-snippet\s*:\s*(\d+)", directives)]
    limit = (
        min(source.permission.max_excerpt_chars, *mentions)
        if mentions
        else source.permission.max_excerpt_chars
    )
    excerpt = text(parser.description or article.excerpt, limit) if limit else ""
    address = article.canonical_url
    if parser.canonical:
        try:
            address = approved_link(urljoin(address, parser.canonical), source)
        except ValueError:
            pass
    return article.model_copy(
        update={
            "canonical_url": address,
            "excerpt": excerpt,
            "language": detect_language(
                article.title, excerpt, parser.language or article.language
            ),
        }
    )
