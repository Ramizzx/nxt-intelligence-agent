import asyncio

from evals.readiness import run_suite


def test_versioned_readiness_dataset():
    report = asyncio.run(run_suite())
    assert not [case["id"] for case in report["cases"] if not case["pass"]]
    assert report["metrics"]["processing_failure_rate"] == 0
