"""``core/pinterest/model.py``: a pin's status moves only along the technical design's status
diagram (*Data model*), through one function that refuses every other move."""

from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo

import pytest

from etsy_listings.core.pinterest.model import (
    IllegalPinMoveError,
    MockupSource,
    Pin,
    PinStatus,
    moved,
)

ALLOWED: list[tuple[PinStatus, PinStatus]] = [
    ("pending", "approved"),
    ("pending", "skipped"),
    ("skipped", "pending"),
    ("approved", "pending"),
    ("approved", "uploading"),
    ("uploading", "scheduled"),
    ("uploading", "approved"),
    ("scheduled", "posted"),
    ("pending", "dropped"),
    ("approved", "dropped"),
    ("pending", "removed"),
    ("approved", "removed"),
]


def _pin(status: PinStatus) -> Pin:
    return Pin(
        id="2026-12-28-1",
        week_id=date(2026, 12, 28),
        slot_at=datetime(2026, 12, 28, 20, 0, tzinfo=ZoneInfo("America/New_York")),
        listing_name="moss",
        status=status,
        pattern="mockup",
        source=MockupSource(mockup="listings/moss/renders/lead.png"),
        title="Moss tee",
        description="A moss-green tee.",
        board="Plant shirts",
    )


@pytest.mark.parametrize(("start", "end"), ALLOWED)
def test_every_move_in_the_status_diagram_is_allowed(start: PinStatus, end: PinStatus) -> None:
    pin = _pin(start)

    after = moved(pin, end)

    assert after.status == end
    assert after.model_copy(update={"status": start}) == pin


@pytest.mark.parametrize(
    ("start", "end"),
    [
        ("posted", "pending"),
        ("scheduled", "removed"),
        ("skipped", "approved"),
        ("pending", "pending"),
    ],
)
def test_a_move_off_the_diagram_is_refused(start: PinStatus, end: PinStatus) -> None:
    with pytest.raises(IllegalPinMoveError, match=f"from {start} to {end}"):
        moved(_pin(start), end)
