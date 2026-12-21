"""``GET /api/pinterest/stats`` (technical design, *Read-back and stats*; interactions, *Pin
stats*): totals and a weekly clicks series for a range of whole weeks, from the read-backs'
snapshots. A snapshot holds a pin's counts to its ``range_end``, so a week's numbers are what
each pin gained since its snapshot before."""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.pinterest.model import (
    MockupSource,
    Pattern,
    Pin,
    PinMedia,
    PinStats,
    PinWeek,
)
from etsy_listings.core.pinterest.slots import EASTERN
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING

WEEK = date(2026, 11, 30)
SUNDAYS = [date(2026, 12, 6), date(2026, 12, 13), date(2026, 12, 20)]


def _snapshot(sunday: date, clicks: int, impressions: int = 0, saves: int = 0) -> PinStats:
    read = datetime.combine(sunday + timedelta(days=1), time(9), UTC)
    return PinStats(
        read_at=read,
        range_end=sunday,
        impressions=impressions,
        saves=saves,
        outbound_clicks=clicks,
    )


@pytest.fixture
def store(workspace_root: Path) -> PinterestStore:
    store = PinterestStore(Workspace.discover(root_override=workspace_root))
    store.put_week(
        PinWeek(
            id=WEEK,
            status="done",
            created_at=datetime(2026, 11, 28, tzinfo=UTC),
            slots=tuple(
                datetime.combine(WEEK + timedelta(days=n), time(20), EASTERN) for n in range(7)
            ),
        )
    )
    return store


def _pin(store: PinterestStore, n: int, pattern: Pattern, *stats: PinStats) -> None:
    store.put_pin(
        Pin(
            id=f"{WEEK.isoformat()}-{n}",
            week_id=WEEK,
            slot_at=datetime.combine(WEEK + timedelta(days=n), time(20), EASTERN),
            listing_name=FIXTURE_LISTING,
            status="posted",
            pattern=pattern,
            source=MockupSource(mockup="m.png"),
            media=PinMedia(file=f".state/pinterest/m/{n}.jpg", render="done"),
            title=f"Pin {n}",
            description="A shirt.",
            board="Shirts",
            stats=stats,
        )
    )


def _stats(client: TestClient, start: str, end: str) -> dict[str, Any]:
    answer = client.get("/api/pinterest/stats", params={"from": start, "to": end})
    assert answer.status_code == 200, answer.text
    body: dict[str, Any] = answer.json()
    return body


def test_before_any_read_back_the_stats_say_so(client: TestClient) -> None:
    stats = _stats(client, "2026-12-01", "2026-12-27")

    assert stats["read"] is False
    assert stats["outbound_clicks"] == 0


def test_a_week_counts_what_each_pin_gained_since_its_last_snapshot(
    client: TestClient, store: PinterestStore
) -> None:
    _pin(store, 1, "mockup", _snapshot(SUNDAYS[0], 2, 100, 1), _snapshot(SUNDAYS[1], 5, 250, 3))
    _pin(store, 2, "video", _snapshot(SUNDAYS[1], 4, 80, 2), _snapshot(SUNDAYS[2], 9, 90, 2))
    _pin(store, 3, "model", _snapshot(SUNDAYS[2], 1, 10, 0))

    stats = _stats(client, "2026-11-30", "2026-12-20")

    assert stats["read"] is True
    assert (stats["pins"], stats["impressions"], stats["outbound_clicks"], stats["saves"]) == (
        3,
        350,
        15,
        5,
    )
    weeks = [(w["start"], w["app_made"], w["scenes"], w["videos"]) for w in stats["weeks"]]
    assert weeks == [
        ("2026-11-30", 2, 0, 0),
        ("2026-12-07", 3, 0, 4),
        ("2026-12-14", 0, 1, 5),
    ]
    assert [(p["id"], p["clicks"]) for p in stats["top"]] == [
        (f"{WEEK.isoformat()}-2", 9),
        (f"{WEEK.isoformat()}-1", 5),
        (f"{WEEK.isoformat()}-3", 1),
    ]
    assert stats["top"][0]["image_url"].startswith("/api/pinterest/pins/")


@pytest.mark.parametrize(
    ("start", "end", "clicks", "weeks"),
    [
        ("2026-12-14", "2026-12-20", 6, 1),  # last week
        ("2026-12-07", "2026-12-20", 13, 2),
        ("2026-09-21", "2026-12-20", 15, 13),  # last 3 months
        ("2025-12-22", "2026-12-20", 15, 52),  # last year
    ],
)
def test_each_range_totals_its_own_weeks(
    client: TestClient, store: PinterestStore, *, start: str, end: str, clicks: int, weeks: int
) -> None:
    _pin(store, 1, "mockup", _snapshot(SUNDAYS[0], 2), _snapshot(SUNDAYS[1], 5))
    _pin(store, 2, "video", _snapshot(SUNDAYS[1], 4), _snapshot(SUNDAYS[2], 9))
    _pin(store, 3, "model", _snapshot(SUNDAYS[2], 1))

    stats = _stats(client, start, end)

    assert stats["outbound_clicks"] == clicks
    assert len(stats["weeks"]) == weeks
    assert stats["weeks"][-1]["start"] == "2026-12-14"


def test_a_count_that_drops_adds_nothing(client: TestClient, store: PinterestStore) -> None:
    # An older pin's 4-week window loses its first clicks: its total can fall.
    _pin(store, 1, "mockup", _snapshot(SUNDAYS[0], 6), _snapshot(SUNDAYS[1], 4))

    stats = _stats(client, "2026-12-07", "2026-12-13")

    assert stats["outbound_clicks"] == 0
