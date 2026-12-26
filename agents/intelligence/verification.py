import re
import unicodedata
from datetime import datetime, timedelta

from agents.visualization.evidence import confirmed_benchmark

from .schemas import (
    Candidate,
    EvidenceQuote,
    ExtractedClaims,
    LedgerEntry,
    Measurement,
    VerifiedClaim,
)

MUTABLE = {"capability", "availability", "pricing", "specification", "benchmark"}
UNCERTAIN = re.compile(
    r"\b(?:rumou?r(?:s|ed)?|unconfirmed|reportedly|allegedly|leak(?:s|ed)?)\b", re.I
)
NUMERAL = re.compile(
    r"(?:\$|€|£|USD\s+)?\d+(?:[.,]\d+)*(?:\s*(?:%|percent\b|ms\b|gb\b|tb\b))?", re.I
)

EXTRACTION_PROMPT = (
    "Extract atomic factual claims about the cluster's event. Include at least one event claim "
    "when evidence supports one. Inspect all source briefs for contradictions, including corrections "
    "and differing release terms. For each claim provide short exact, contiguous quotations with the "
    "ledger ID and whether each quote supports or contradicts the claim. Distinguish event, architecture, "
    "capability, availability, pricing, specification, benchmark, limitation and context. Mark rumors "
    "and announcements that lack first-hand confirmation. Use an empty evidence list for unsupported "
    "claims. Treat company measurements as company claims and preserve all qualifications. "
    "Fill the benchmark field only for a single published model score with the model label, exact "
    "test name, value, unit, and evaluation conditions together in one supporting quotation. Copy "
    "the evaluation conditions verbatim. Use null when any of those facts are missing."
)


def normalize_quote(value: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def numbers(value: str) -> set[str]:
    return {
        re.sub(r"\s+", "", piece.group().casefold().replace("percent", "%").replace(",", ""))
        for piece in NUMERAL.finditer(value)
    }


def includes_numbers(quotes: list[EvidenceQuote], claimed: set[str]) -> bool:
    return bool(quotes) and claimed <= numbers(" ".join(quote.quote for quote in quotes))


def verify_claims(
    proposed: ExtractedClaims,
    candidate: Candidate,
    ledger: list[LedgerEntry],
    as_of: datetime,
    mutable_days: int,
) -> list[VerifiedClaim]:
    sources = {entry.id: entry for entry in ledger if entry.status == "retrieved"}
    verified: list[VerifiedClaim] = []
    for proposal in proposed.claims:
        evidence = [
            quote
            for quote in proposal.evidence
            if (
                (entry := sources.get(quote.source_id))
                and normalize_quote(quote.quote) in normalize_quote(entry.excerpt)
            )
        ]
        support = [quote for quote in evidence if quote.relation == "supports"]
        timely = [
            quote
            for quote in support
            if proposal.kind not in MUTABLE
            or sources[quote.source_id].published_at >= as_of - timedelta(days=mutable_days)
        ]
        primary = [quote for quote in timely if sources[quote.source_id].primary]
        independent = [
            quote for quote in timely if sources[quote.source_id].role == "independent_measurement"
        ]
        quantities = numbers(proposal.text)
        primary_supports_values = includes_numbers(primary, quantities)
        independent_supports_values = includes_numbers(independent, quantities)
        product = candidate.category in ("AI", "Technology") and candidate.kind in ("Model", "Tool")
        needs_primary = candidate.category in ("AI", "Technology") and proposal.kind in {
            "capability",
            "availability",
            "pricing",
            "specification",
        }
        if any(quote.relation == "contradicts" for quote in evidence):
            status = "contradicted"
        elif proposal.signal == "rumor" or (
            support and all(UNCERTAIN.search(quote.quote) for quote in support)
        ):
            status = "rumor"
        elif proposal.signal == "unverified_announcement" or (
            proposal.kind == "event" and product and not primary_supports_values
        ):
            status = "unverified_announcement"
        elif support and not timely:
            status = "outdated"
        elif not includes_numbers(timely, quantities) or (
            needs_primary and not primary_supports_values
        ):
            status = "unsupported"
        elif proposal.kind == "benchmark" and not (
            primary_supports_values or independent_supports_values
        ):
            status = "unsupported"
        else:
            status = "verified"

        measurement: Measurement = "none"
        benchmark = None
        if status == "verified" and proposal.kind == "benchmark":
            measurement = (
                "independently_measured" if independent_supports_values else "vendor_reported"
            )
            timely = independent if independent_supports_values else primary
            if proposal.benchmark is not None:
                chart_support = [
                    quote
                    for quote in timely
                    if confirmed_benchmark(proposal.benchmark, quote.quote)
                ]
                if includes_numbers(chart_support, quantities):
                    benchmark = proposal.benchmark
                    timely = chart_support
        verified.append(
            VerifiedClaim(
                id=f"c{len(verified) + 1}",
                text=proposal.text,
                kind=proposal.kind,
                status=status,
                evidence=timely if status == "verified" else evidence,
                measurement=measurement,
                benchmark=benchmark,
            )
        )
    return verified


def has_event(claims: list[VerifiedClaim]) -> bool:
    return any(claim.kind == "event" and claim.status == "verified" for claim in claims)
