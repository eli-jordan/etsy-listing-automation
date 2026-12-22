"""``core/pinterest/store.py``: pin weeks, pins, boards and SEO variants round-trip through
``state.db`` (technical design, *Data model*), and the last time each listing was pinned."""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from etsy_listings.core.pinterest.model import (
    ArtworkSource,
    Board,
    MockupSource,
    Pin,
    PinStatus,
    PinWeek,
    SeoVariant,
    Shortlist,
    ShortlistEntry,
    ShortlistReasons,
    Turn,
)
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace

EASTERN = ZoneInfo("America/New_York")
WEEK = date(2026, 12, 28)
NOW = datetime(2026, 12, 26, 14, 0, tzinfo=UTC)


def _week(week: date = WEEK) -> PinWeek:
    entry = ShortlistEntry(
        listing_name="moss",
        etsy_id=4630158848,
        title="Moss tee",
        tags=("plant",),
        section="Artistic",
        taken_as="best",
        reasons=ShortlistReasons(units_sold=3),
    )
    return PinWeek(
        id=week,
        status="building",
        thread_id="thread-1",
        created_at=NOW,
        slots=(datetime(2026, 12, 28, 20, 0, tzinfo=EASTERN),),
        shortlist=Shortlist(entries=(entry,)),
        turn=Turn(kind="build", sent_at=NOW, deadline=NOW),
    )


def _pin(n: int, listing: str, status: PinStatus, slot: datetime | None) -> Pin:
    return Pin(
        id=f"{WEEK.isoformat()}-{n}",
        week_id=WEEK,
        slot_at=slot,
        listing_name=listing,
        status=status,
        pattern="artwork",
        source=ArtworkSource(artwork="listings/moss/design.png", colour="#2f4f2f"),
        title="Moss tee",
        description="A moss-green tee.",
        board="Plant shirts",
        new_board=True,
    )


def test_a_week_and_its_pins_round_trip(workspace_root: Path) -> None:
    store = PinterestStore(Workspace.discover(root_override=workspace_root))
    week = _week()
    first = _pin(1, "moss", "pending", datetime(2026, 12, 28, 20, 0, tzinfo=EASTERN))
    removed = _pin(2, "fern", "removed", None)

    store.put_week(week)
    store.put_pin(removed)
    store.put_pin(first)

    assert store.week(WEEK) == week
    assert store.week(date(2027, 1, 4)) is None
    assert store.pins(WEEK) == [first, removed]
    assert store.pin(first.id) == first


def test_writing_a_week_or_pin_again_replaces_it(workspace_root: Path) -> None:
    store = PinterestStore(Workspace.discover(root_override=workspace_root))
    store.put_week(_week())
    pin = _pin(1, "moss", "pending", datetime(2026, 12, 28, 20, 0, tzinfo=EASTERN))
    store.put_pin(pin)

    ready = _week().model_copy(update={"status": "ready", "ready_at": NOW})
    store.put_week(ready)
    approved = pin.model_copy(update={"status": "approved"})
    store.put_pin(approved)

    assert store.week(WEEK) == ready
    assert store.pins(WEEK) == [approved]


def test_weeks_list_newest_first(workspace_root: Path) -> None:
    store = PinterestStore(Workspace.discover(root_override=workspace_root))
    store.put_week(_week(date(2026, 12, 21)))
    store.put_week(_week(date(2027, 1, 4)))
    store.put_week(_week())

    assert [w.id for w in store.weeks()] == [date(2027, 1, 4), WEEK, date(2026, 12, 21)]


def test_boards_and_seo_variants_round_trip(workspace_root: Path) -> None:
    store = PinterestStore(Workspace.discover(root_override=workspace_root))
    board = Board(name="Plant shirts", url="https://pinterest.com/x/plant-shirts/", pin_count=4)
    variant = SeoVariant(
        id="v1", title="Moss tee", description="Green.", keywords=("moss",), created_at=NOW
    )

    store.put_board(board)
    store.put_seo("moss", (variant,))

    assert store.boards() == [board]
    assert store.seo("moss") == (variant,)
    assert store.seo("fern") == ()


def test_last_pinned_counts_only_scheduled_and_posted_pins(workspace_root: Path) -> None:
    store = PinterestStore(Workspace.discover(root_override=workspace_root))
    store.put_week(_week())
    early = datetime(2026, 12, 28, 20, 0, tzinfo=EASTERN)
    late = datetime(2026, 12, 30, 20, 0, tzinfo=EASTERN)
    store.put_pin(_pin(1, "moss", "posted", early))
    store.put_pin(_pin(2, "moss", "scheduled", late))
    store.put_pin(_pin(3, "fern", "approved", late))
    store.put_pin(_pin(4, "oak", "dropped", late))
    store.put_pin(
        _pin(5, "ivy", "posted", early).model_copy(
            update={"source": MockupSource(mockup="listings/ivy/renders/a.png")}
        )
    )

    assert store.last_pinned() == {"moss": late, "ivy": early}
