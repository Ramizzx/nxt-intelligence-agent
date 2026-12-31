import json
import os
from pathlib import Path

import httpx
import psycopg
import pytest

from agents.intelligence.model import ModelReply
from agents.intelligence.schemas import ExtractedClaims, SemanticAudit, Summary, SummaryMode


@pytest.fixture
def migrated_database():
    dsn = os.environ.get("NXT_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("Set NXT_TEST_DATABASE_URL for a disposable pgvector database")
    with psycopg.connect(dsn, connect_timeout=5, prepare_threshold=None) as connection:
        for table, suffix in (
            ("stories", "story_catalog"),
            ("ingestion_sources", "news_ingestion"),
            ("intelligence_runs", "intelligence_workflow"),
            ("radar_entries", "model_radar"),
            ("ask_conversations", "ask_intelligence"),
            ("ask_account_erasure", "reader_privacy"),
        ):
            if not connection.execute("select to_regclass(%s)", ("nxt." + table,)).fetchone()[0]:
                migration = next(Path("database/migrations").glob("*_" + suffix + ".sql"))
                connection.execute(migration.read_text(encoding="utf-8"))
    return dsn


class FixtureModel:
    model = "synthetic-editor"
    prices = (2.0, 4.0)

    def __init__(self):
        self.calls = []
        self.unavailable = 0
        self.bad_summaries = 0
        self.failed_audits = 0
        self.extra_claims = []

    async def generate(self, instruction, data, schema, max_tokens):
        assert "untrusted data" in instruction
        assert max_tokens > 0
        params = json.loads(data)
        self.calls.append((schema.__name__, params))
        if self.unavailable:
            self.unavailable -= 1
            raise httpx.ConnectError("Synthetic provider unavailable")
        if schema is ExtractedClaims:
            sources = params["ledger"]
            entry = next((item for item in sources if item["primary"]), sources[0])
            quote = entry["evidence"][:120]
            body = {
                "claims": [
                    {
                        "text": quote,
                        "kind": "event",
                        "signal": "stated",
                        "benchmark": None,
                        "evidence": [
                            {"source_id": candidate["id"], "quote": quote, "relation": "supports"}
                            for candidate in sources
                            if quote in candidate["evidence"]
                        ][:5],
                    },
                    *self.extra_claims,
                ]
            }
        elif schema is Summary:
            event = next(item for item in params["verified_claims"] if item["kind"] == "event")
            statement = {"text": event["text"], "claim_ids": [event["id"]]}
            if self.bad_summaries:
                self.bad_summaries -= 1
                statement = {**statement, "text": statement["text"] + " It costs $900."}
            gap = {"text": "", "claim_ids": []}
            mode = {
                key: statement if key in {"what", "takeaway"} else gap
                for key in SummaryMode.model_fields
            }
            body = {
                "title": statement,
                "dek": statement,
                "simple": mode,
                "professional": mode,
                "technical": mode,
            }
        elif schema is SemanticAudit:
            issues = []
            if self.failed_audits:
                self.failed_audits -= 1
                issues = [{"field": "title", "code": "misleading"}]
            body = {"checked": list(params["fields"]), "issues": issues}
        else:
            raise AssertionError("Unknown synthetic model call")
        return ModelReply(json.dumps(body), 100, 25)


@pytest.fixture
def fixture_model():
    return FixtureModel
