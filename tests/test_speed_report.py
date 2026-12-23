"""The speed check's table: what each row says, and when it is over its limit."""

from __future__ import annotations

import json

import pytest

from tests.support.speed import Limit, Row, SpeedReport

NO_LIMIT = Limit()
STEADY = [38.0, 30.0, 60.0, 32.0, 35.0]


def _row(limit: Limit = NO_LIMIT, runs: list[float] = STEADY) -> Row:
    return Row("S1", "Next order, page readable", runs, link="slow", limit=limit)


def test_a_row_gives_its_median_its_middle_half_and_its_slowest_run() -> None:
    report = SpeedReport()
    report.record(_row())
    assert report.table().splitlines() == [
        "| Id | What | Link | Median | Middle half | Slowest | Limit |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        "| S1 | Next order, page readable | slow | 35.0 ms | 32.0-38.0 | 60.0 | none |",
    ]


def test_a_single_measurement_has_no_spread_and_a_shift_keeps_its_small_numbers() -> None:
    report = SpeedReport()
    report.record(
        Row("S9", "JavaScript every page loads", [916.4], unit="KB"),
        Row(
            "S10", "An order loads", [0.0, 0.0012, 0.0123], unit="shift", limit=Limit(slowest=0.02)
        ),
    )
    assert report.table().splitlines()[2:] == [
        "| S9 | JavaScript every page loads | local | 916.4 KB | - | - | none |",
        "| S10 | An order loads | local | 0.0012 | 0.0006-0.0067 | 0.0123 | slowest 0.0200 |",
    ]


def test_a_row_inside_its_limit_passes() -> None:
    SpeedReport().record(_row(Limit(median=35, slowest=60)))


@pytest.mark.parametrize(
    ("limit", "why"),
    [
        (Limit(median=34.9), "median 35.0 ms, limit 34.9 ms"),
        (Limit(median=50, slowest=59), "slowest 60.0 ms, limit 59.0 ms"),
    ],
)
def test_a_row_over_its_limit_fails_and_is_still_in_the_table(limit: Limit, why: str) -> None:
    report = SpeedReport()
    within = Row("S2", "Its pictures", [90.0], limit=Limit(median=100))
    with pytest.raises(AssertionError) as failure:
        report.record(_row(limit), within)
    assert str(failure.value) == f"S1 Next order, page readable (slow): {why}"
    assert report.rows == [_row(limit), within]


def test_the_file_holds_every_run_and_what_it_ran_on() -> None:
    report = SpeedReport()
    report.record(_row(Limit(median=50)))
    written = json.loads(report.as_json(browser="Chromium 1.2"))
    assert written["browser"] == "Chromium 1.2"
    assert written["at"]
    assert written["machine"]
    assert written["rows"] == [
        {
            "id": "S1",
            "what": "Next order, page readable",
            "link": "slow",
            "unit": "ms",
            "median": 35.0,
            "slowest": 60.0,
            "limit": {"median": 50, "slowest": None},
            "runs": STEADY,
        }
    ]
