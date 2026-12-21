"""``core/pinterest/scenes.py``: the month's Kittl AI scenes (technical design, *The scene
budget*; spec, *What a pin looks like*). Each accepted scene uses one, the count starts again
when the month changes, and a remake on its way holds one back. The clock is the test's."""

from __future__ import annotations

from datetime import date, datetime

from etsy_listings.core.pinterest.model import MockupSource, Pin, PinWeek, Remaking
from etsy_listings.core.pinterest.scenes import scene_budget, use_scene
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace

DEC = datetime(2026, 12, 14, 12, 0).astimezone()
LAST_OF_DEC = datetime(2026, 12, 31, 23, 30).astimezone()
FIRST_OF_JAN = datetime(2027, 1, 1, 0, 30).astimezone()
WEEK = date(2026, 12, 28)


def test_each_scene_uses_one_of_the_month_s_budget(ws: Workspace) -> None:
    assert scene_budget(ws, 15, now=DEC).used == 0

    use_scene(ws, now=DEC)
    use_scene(ws, now=DEC)

    budget = scene_budget(ws, 15, now=DEC)
    assert (budget.month, budget.used, budget.left) == ("2026-12", 2, 13)


def test_the_count_starts_again_when_the_month_changes(ws: Workspace) -> None:
    for _ in range(3):
        use_scene(ws, now=LAST_OF_DEC)

    assert scene_budget(ws, 3, now=LAST_OF_DEC).left == 0
    january = scene_budget(ws, 3, now=FIRST_OF_JAN)
    assert (january.month, january.used, january.left) == ("2027-01", 0, 3)
    assert january.resets_on == date(2027, 2, 1)

    use_scene(ws, now=FIRST_OF_JAN)
    assert scene_budget(ws, 3, now=FIRST_OF_JAN).used == 1


def test_a_remake_on_its_way_holds_a_scene_back(ws: Workspace) -> None:
    store = PinterestStore(ws)
    store.put_week(PinWeek(id=WEEK, status="ready", created_at=DEC))
    store.put_pin(
        Pin(
            id=f"{WEEK.isoformat()}-1",
            week_id=WEEK,
            slot_at=None,
            listing_name="moss",
            status="pending",
            pattern="mockup",
            source=MockupSource(mockup="m.png"),
            title="t",
            description="d",
            board="b",
            remaking=Remaking(pattern="model", prompt="Setting: a park", sent_at=DEC),
        )
    )
    use_scene(ws, now=DEC)

    budget = scene_budget(ws, 3, now=DEC)

    assert (budget.used, budget.remaking, budget.left) == (1, 1, 1)
