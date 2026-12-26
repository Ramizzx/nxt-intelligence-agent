import re

from agents.visualization.evidence import verified_milestone
from apps.api.nxt_api.models import Source, Story, StoryClaim, StoryEvidence

from .schemas import Candidate, LedgerEntry, Rank, Summary, SummaryMode, VerifiedClaim
from .verification import numbers

SUMMARIZE_PROMPT = (
    "Write a grounded editorial summary from the supplied verified claims. Provide a factual title "
    "(up to 130 characters), a short dek (up to 320), and simple, professional, and technical modes. "
    "Each mode answers what happened, how it works, why it matters, what readers can do, limits, "
    "and a key takeaway. Use everyday language a 10-year-old understands in simple, business and "
    "industry implications in professional, and supported mechanisms and developer uses in technical. "
    "Each field is one short statement with the IDs of every claim it relies on. Cite the event in "
    "the title, dek, and all what fields. For an unknown detail use empty text and no references; "
    "the application will supply a disclosure. Attribute any vendor-reported measurement in the "
    "same statement using 'the company reported' or similar clear attribution. Keep the measurement "
    "conditions. Paraphrase the facts in your own words. Avoid hype, markup, quotes, predictions, "
    "new quantities, and links."
)
AUDIT_PROMPT = (
    "Independently compare every supplied summary field with its cited claims and their quotations. "
    "Also compare those claims to the rest of the ledger for contradictions and conditions the draft "
    "omitted. Flag unsupported inferences, omitted attribution, invented numbers, exaggerated "
    "capabilities, misleading headlines, or terminology a 10-year-old would struggle with in simple. "
    "List every examined field ID in checked, even when it passes. Only use supplied field IDs."
)
GAPS = {
    "how": "The available sources give too little detail to explain how this works.",
    "why": "The available sources give too little detail to assess the wider impact.",
    "action": "The available sources give too little detail to recommend a next step.",
    "limits": "The available sources give too little detail to establish the limitations.",
    "takeaway": "The evidence supports the reported event. Further details are still uncertain.",
}
HYPE = re.compile(
    r"\b(?:revolutionary|game[- ]changing|never fails|flawless|guaranteed|perfect|unlimited|world.s (?:best|fastest))\b",
    re.I,
)
ATTRIBUTION = re.compile(
    r"\b(?:reported|says|said|according to|estimates|claims|its own tests)\b", re.I
)
MARKUP = re.compile(r"<[^>]+>|https?://|\*\*|[`]")


def check_summary(summary: Summary, claims: list[VerifiedClaim]) -> list[str]:
    known = {claim.id: claim for claim in claims if claim.status == "verified"}
    issues = []
    for field, statement in summary.fields().items():
        text = statement.text
        section = field.split(".")[-1]
        must_cover_event = section in {"title", "dek", "what"}
        refs = statement.claim_ids
        if not text and not refs and not must_cover_event:
            continue
        if (
            not text
            or not refs
            or any(key not in known for key in refs)
            or len(set(refs)) != len(refs)
        ):
            issues.append(f"{field}:missing_citation")
            continue
        linked = [known[key] for key in refs]
        if must_cover_event and all(claim.kind != "event" for claim in linked):
            issues.append(f"{field}:missing_event")
        if not numbers(text) <= numbers(" ".join(claim.text for claim in linked)):
            issues.append(f"{field}:unsupported_number")
        if HYPE.search(text) or MARKUP.search(text):
            issues.append(f"{field}:misleading_language")
        if any(
            claim.measurement == "vendor_reported" for claim in linked
        ) and not ATTRIBUTION.search(text):
            issues.append(f"{field}:missing_attribution")
        if (field == "title" and len(text) > 130) or (field == "dek" and len(text) > 320):
            issues.append(f"{field}:length")
        if "." in field and (
            len(text) < 15 or (field.startswith("simple.") and len(text.split()) > 42)
        ):
            issues.append(f"{field}:reading_level")
    return issues


def to_story(
    candidate: Candidate,
    rank: Rank,
    summary: Summary,
    claims: list[VerifiedClaim],
    ledger: list[LedgerEntry],
) -> Story:
    levels = ("simple", "professional", "technical")
    sections = {
        section: {
            level: getattr(getattr(summary, level), section).text or GAPS[section]
            for level in levels
        }
        for section in SummaryMode.model_fields
    }
    fields = {key: line.claim_ids for key, line in summary.fields().items() if line.claim_ids}
    used = {claim_id for ids in fields.values() for claim_id in ids}
    used.update(claim.id for claim in claims if claim.benchmark is not None)
    by_id = {entry.id: entry for entry in ledger}
    references = [
        StoryClaim(
            id=claim.id,
            text=claim.text,
            measurement=claim.measurement,
            kind=claim.kind,
            benchmark=claim.benchmark,
            milestone=verified_milestone(claim.text, [item.quote for item in claim.evidence])
            if claim.kind == "event"
            else None,
            source_urls=list(dict.fromkeys(by_id[item.source_id].url for item in claim.evidence)),
        )
        for claim in claims
        if claim.status == "verified" and claim.id in used
    ]
    urls = {url for reference in references for url in reference.source_urls}
    ordered = sorted(ledger, key=lambda entry: entry.url != candidate.canonical_url)
    sources = [
        Source(url=entry.url, title=entry.title, publisher=entry.publisher, author=entry.author)
        for entry in ordered
        if entry.status in {"retrieved", "metadata_only"}
        and (entry.url in urls or entry.url == candidate.canonical_url)
    ]
    words = sum(len(value["simple"].split()) for value in sections.values())
    return Story(
        slug=f"event-{candidate.cluster_id}",
        title=summary.title.text,
        dek=summary.dek.text,
        category=candidate.category,
        kind=candidate.kind,
        published_at=candidate.published_at.date(),
        minutes=max(1, min(10, (words + 199) // 200)),
        sources=sources,
        sections={key: value for key, value in sections.items() if key != "takeaway"},
        takeaway=sections["takeaway"],
        evidence=StoryEvidence(claims=references, fields=fields),
        editorial_score=rank.score,
    )
