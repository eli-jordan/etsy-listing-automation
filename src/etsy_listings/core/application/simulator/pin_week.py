"""The simulator's pin weeks (plan, P5; technical design, *Simulator and tests*): a ready week
seeded from the simulator workspace's listings when it starts, so the review can be clicked
through on the simulator's port, and a T3 client that records each turn instead of starting a
thread, so the pin-week jobs run there without reaching T3 Code."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import UTC, datetime, time, timedelta
from typing import Final, override

from PIL import ImageOps

from etsy_listings.core.ai.host import LOCAL_CLI_HOST
from etsy_listings.core.application.pinterest.config import read_pinterest
from etsy_listings.core.application.pinterest.readback import run_adjust
from etsy_listings.core.application.pinterest.weeks import (
    Renders,
    coming_week,
    slide_photos,
    week_shortlist,
)
from etsy_listings.core.application.simulator.state import RecordedTurn, SimRecords, SimulatorState
from etsy_listings.core.clients.etsy.fakes import FakeEtsyMarketClient, market_listing
from etsy_listings.core.clients.t3 import Activity, T3Client, ThreadRun, ThreadStart, Wait
from etsy_listings.core.clock import utc_now
from etsy_listings.core.engine.status import remote_ids
from etsy_listings.core.pinterest.model import (
    ArtworkSource,
    Board,
    MockupSource,
    Pattern,
    Pin,
    PinMedia,
    PinSource,
    PinStats,
    PinWeek,
    Readback,
    SceneSource,
    SeoVariant,
    ShortlistEntry,
    SlidesSource,
)
from etsy_listings.core.pinterest.render import PORTRAIT_SIZE, plain_mockup
from etsy_listings.core.pinterest.signals import has_signals, refresh_signals
from etsy_listings.core.pinterest.slots import week_slots
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.pinterest.video import MIN_SLIDES, pick_slides
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

_NO_THREADS: Final = "the simulator starts no T3 threads for pin weeks"
_PROMPT: Final = (
    "Setting: a sunlit city park in autumn\nPerson: a woman in her 30s, laughing\n"
    "Props: a takeaway coffee\nMood: warm and candid"
)
"""A seeded scene's prompt, in the labelled lines the skill writes, so Edit prompt fills its
fields from it; the scene itself is the simulator's stand-in for Kittl's."""
_LEADS: Final = ("", "Gift Idea: ", "Shirt Ideas: ")
"""How each seeded variant's title opens."""
_SEEDED: Final[tuple[Pattern, ...]] = (
    "model",
    "flatlay",
    "mockup",
    "artwork",
    "mockup",
    "video",
    "model",
)
"""Slot by slot. The 5th pin proposes a new board, the 6th is a slideshow of the first listing
with 4 gallery images (an app-made pin when none has), and the 7th's scene is the square
mockup itself, which the real intake refuses, so one render fails."""
_NEW_BOARD_SLOT: Final = 5
_FAILED_SLOT: Final = 7
_COLOURS: Final = ("#1f2a44", "#f3ead8")
SEEDED_THREAD: Final = "simulator-pin-week-seeded"
"""The seeded week's thread, so its post and verify turns are recorded like a built week's."""


class RecordingT3(T3Client):
    """Records each turn in the simulator's records and answers as T3 Code would, with a
    thread of its own naming that no agent will ever act in."""

    def __init__(self, state: SimulatorState, *, clock: Callable[[], datetime] = utc_now) -> None:
        super().__init__(LOCAL_CLI_HOST)
        self._state = state
        self._clock = clock

    @override
    def start_thread(self, start: ThreadStart) -> ThreadRun:
        def record(records: SimRecords) -> str:
            thread = f"simulator-pin-week-{len(records.pinterest_turns) + 1}"
            turn = RecordedTurn(
                at=self._clock(), thread=thread, title=start.title, message=start.brief
            )
            records.pinterest_turns.append(turn)
            return thread

        return ThreadRun("started", self._state.apply(record))

    @override
    def send(self, thread_id: str, message: str) -> ThreadRun:
        turn = RecordedTurn(at=self._clock(), thread=thread_id, message=message)
        self._state.apply(lambda records: records.pinterest_turns.append(turn))
        return ThreadRun("started", thread_id)

    @override
    def start_and_wait(self, start: ThreadStart, wait: Wait) -> ThreadRun:
        return ThreadRun("failed", error=_NO_THREADS)

    @override
    def send_and_wait(self, thread_id: str, message: str, wait: Wait) -> ThreadRun:
        return ThreadRun("failed", error=_NO_THREADS)

    @override
    def activity(self, thread_id: str) -> Activity:
        return "idle"

    @override
    def link(self, thread_id: str) -> str | None:
        return None


def seed_pin_week(workspace: Workspace, renders: Renders, *, now: datetime) -> PinWeek | None:
    """The coming week, ready for review with seven pins, unless it exists already: a restart
    keeps what the tester did. Its renders are queued on ``renders``."""
    store = PinterestStore(workspace)
    week_id = coming_week(now)
    if store.week(week_id) is not None:
        return None
    if not has_signals(workspace):
        _mark_deployed_active(workspace, now)
    settings = read_pinterest(workspace).model
    shortlist = week_shortlist(workspace, store, week_id, settings, now)
    entries = [entry for entry in shortlist.entries if entry.mockups]
    if not entries:
        _log.info("no deployed listing with a mockup: the simulator seeds no pin week")
        return None
    slots = week_slots(week_id, settings.schedule)
    week = PinWeek(
        id=week_id,
        status="ready",
        thread_id=SEEDED_THREAD,
        created_at=now,
        ready_at=now,
        slots=slots,
        shortlist=shortlist,
    )
    store.put_week(week)
    link_base = settings.posting.link_base
    for n, pattern in enumerate(_SEEDED[: len(slots)], start=1):
        entry = _entry(workspace, entries, n, pattern)
        pin = _seeded_pin(workspace, week, n, pattern=pattern, entry=entry, link_base=link_base)
        if not pin.new_board:
            store.put_board(Board(name=pin.board))
        store.put_pin(_worded(store, pin, entry, now))
        renders.submit(pin.id)
    _seed_posted_weeks(workspace, store, week)
    return week


_POSTED_WEEKS: Final = 4
_CLICKS: Final[dict[Pattern, int]] = {
    "mockup": 1,
    "artwork": 1,
    "model": 2,
    "flatlay": 2,
    "video": 3,
}
"""A seeded pin's outbound clicks a week since it posted, so the types differ on Pin stats."""


def _seed_posted_weeks(workspace: Workspace, store: PinterestStore, week: PinWeek) -> None:
    """The four weeks before this one (the seeded week is next week's), their pins posted and
    read back each Monday since, then auto-adjust run as a read-back would: Pin stats, a posted
    pin's details and Settings' automatic values have something to show (plan, PR 13). Each
    repeats the seeded week's pins that render, with their images."""
    renderable = [slot for n, slot in enumerate(week.slots, start=1) if n != _FAILED_SLOT]
    pins = [p for p in store.pins(week.id) if p.slot_at in renderable]
    for back in range(_POSTED_WEEKS, 0, -1):
        # Before this week, which runs with no pins: the seeded one is next week.
        shift = timedelta(weeks=back + 1)
        past = PinWeek(
            id=week.id - shift,
            status="done",
            created_at=week.created_at - shift,
            ready_at=week.created_at - shift,
            slots=tuple(slot - shift for slot in week.slots),
            readback=_done_readback(week) if back == 1 else None,
        )
        store.put_week(past)
        for n, pin in enumerate(pins, start=1):
            store.put_pin(_posted(pin, past, n, shift, week))
    run_adjust(workspace, store, read_pinterest(workspace).model, week.created_at)


def _done_readback(week: PinWeek) -> Readback:
    """The Monday before the seeded week, read back: the seeded stats end the Sunday before it,
    so the turns job doesn't send that Monday's read-back again."""
    monday = week.id - timedelta(weeks=1)
    read = datetime.combine(monday, time(9), UTC)
    return Readback(on=monday, sent_at=read, done_at=read + timedelta(minutes=5))


def _posted(pin: Pin, past: PinWeek, n: int, shift: timedelta, week: PinWeek) -> Pin:
    assert pin.slot_at is not None
    slot = pin.slot_at - shift
    # The seeded week's own image, once its render is done.
    folder = f".state/pinterest/{week.id.isoformat()}/media/{pin.id}"
    video = pin.pattern == "video"
    media = PinMedia(
        file=f"{folder}.mp4" if video else f"{folder}.jpg",
        cover=f"{folder}-cover.jpg" if video else None,
        render="done",
    )
    # Read back each Monday up to this one: last Sunday ends the latest snapshot.
    sundays = [week.id - timedelta(days=8 + 7 * k) for k in range(_POSTED_WEEKS)]
    stats = tuple(
        PinStats(
            read_at=datetime.combine(sunday + timedelta(days=1), time(9), UTC),
            range_end=sunday,
            impressions=150 * weeks,
            saves=2 * weeks,
            outbound_clicks=(_CLICKS[pin.pattern] + n % 2) * weeks,
        )
        for sunday in sorted(sundays)
        if (weeks := (sunday - slot.date()).days // 7 + 1) > 0
    )
    return pin.model_copy(
        update={
            "id": f"{past.id.isoformat()}-{n}",
            "week_id": past.id,
            "slot_at": slot,
            "status": "posted",
            "media": media,
            "url": f"https://www.pinterest.com/pin/{past.id:%m%d}{n}/",
            "stats": stats,
            "new_board": False,
            "remaking": None,
        }
    )


def _worded(store: PinterestStore, pin: Pin, entry: ShortlistEntry, now: datetime) -> Pin:
    """``pin`` with its listing's next seeded SEO variant: three per listing, written as the
    ``pinterest-seo`` skill would from the Etsy title and tags (plan, PR 12)."""
    variants = store.seo(entry.listing_name)
    if not variants:
        tags = ", ".join(entry.tags)
        variants = tuple(
            SeoVariant(
                id=f"sim-{n}",
                title=_phrases(lead, entry.title, 100),
                description=f"{entry.title}. {tags}"[:500],
                keywords=entry.tags[:5],
                created_at=now,
            )
            for n, lead in enumerate(_LEADS, start=1)
        )
        store.put_seo(entry.listing_name, variants)
    held = {p.variant_id for p in store.pins(pin.week_id) if p.listing_name == pin.listing_name}
    variant = next((v for v in variants if v.id not in held), variants[0])
    update = {"variant_id": variant.id, "title": variant.title, "description": variant.description}
    return pin.model_copy(update=update)


def _phrases(lead: str, title: str, longest: int) -> str:
    """``lead`` and as many of the Etsy title's comma-separated phrases as fit, so a seeded
    title never stops mid-word."""
    phrases = title.split(", ")
    text = lead + phrases[0]
    for phrase in phrases[1:]:
        if len(f"{text}, {phrase}") > longest:
            break
        text = f"{text}, {phrase}"
    return text[:longest]


def _entry(
    workspace: Workspace, entries: list[ShortlistEntry], n: int, pattern: Pattern
) -> ShortlistEntry:
    """Each slot's listing in turn; a slideshow's, the first with enough gallery images."""
    entry = entries[(n - 1) % len(entries)]
    if pattern == "video":
        return next((e for e in entries if len(slide_photos(workspace, e)) >= MIN_SLIDES), entry)
    return entry


def _mark_deployed_active(workspace: Workspace, now: datetime) -> None:
    """The simulator reaches no Etsy, so every deployed listing counts as active and created a
    month ago: each is new, so the shortlist has listings to seed from."""
    shop_id = workspace.defaults.etsy.shop_id or 1
    market = FakeEtsyMarketClient()
    created = int((now - timedelta(days=30)).timestamp())
    for name in workspace.listing_names():
        etsy_id, _product = remote_ids(workspace, name)
        if etsy_id is not None:
            listing = market_listing(etsy_id, shop_id=shop_id, original_creation_timestamp=created)
            market.seed_listing(listing)
    refresh_signals(workspace, market, shop_id, now=now)


def _seeded_pin(  # noqa: PLR0913 -- the week, the slot and what the pin is made from
    workspace: Workspace,
    week: PinWeek,
    n: int,
    *,
    pattern: Pattern,
    entry: ShortlistEntry,
    link_base: str,
) -> Pin:
    pin_id = f"{week.id.isoformat()}-{n}"
    tags = ", ".join(entry.tags)
    board = entry.section or "Graphic Tees"
    if n == _NEW_BOARD_SLOT:
        board = f"{board} Gift Ideas"
    return Pin(
        id=pin_id,
        week_id=week.id,
        slot_at=week.slots[n - 1],
        listing_name=entry.listing_name,
        status="pending",
        pattern=_pattern(workspace, pattern, entry),
        source=_source(workspace, week, n, pattern, entry),
        reasons=entry.reasons,
        title=entry.title[:100],
        description=f"{entry.title}. {tags}"[:500],
        board=board,
        new_board=n == _NEW_BOARD_SLOT,
        link=f"{link_base}{entry.etsy_id}",
    )


def _pattern(workspace: Workspace, pattern: Pattern, entry: ShortlistEntry) -> Pattern:
    """``pattern``, or a plain mockup when the listing can't make it."""
    if pattern == "artwork" and not entry.design:
        return "mockup"
    if pattern == "video" and len(slide_photos(workspace, entry)) < MIN_SLIDES:
        return "mockup"
    return pattern


def _source(
    workspace: Workspace, week: PinWeek, n: int, pattern: Pattern, entry: ShortlistEntry
) -> PinSource:
    mockup = entry.mockups[(n - 1) % len(entry.mockups)]
    if _pattern(workspace, pattern, entry) == "video":
        return SlidesSource(slides=pick_slides(slide_photos(workspace, entry)))
    if pattern == "artwork" and entry.design:
        return ArtworkSource(artwork=entry.design, colour=_COLOURS[n % len(_COLOURS)])
    if pattern in {"model", "flatlay"}:
        scene = mockup if n == _FAILED_SLOT else _scene(workspace, week, n, mockup)
        return SceneSource(scene=scene, prompt=_PROMPT)
    return MockupSource(mockup=mockup)


def _scene(workspace: Workspace, week: PinWeek, n: int, mockup: str) -> str:
    """The mockup as a plain-mockup pin crops it, above its colour name, cut to 2:3 to stand in
    for the scene Kittl would make."""
    out = workspace.pinterest_dir() / week.id.isoformat() / "run" / f"scene-{n}.jpg"
    out.parent.mkdir(parents=True, exist_ok=True)
    square = plain_mockup(workspace.resolve(mockup, workspace.root), None)
    ImageOps.fit(square, PORTRAIT_SIZE).save(out, "JPEG", quality=90)
    return out.relative_to(workspace.root).as_posix()
