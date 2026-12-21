"""Monday's read-back (technical design, *Read-back and stats*, *Auto-adjust*; plan, PR 13): the
``pinterest_turns`` job sends a readback turn into the latest week's thread at 9 am each Monday,
once, and the agent answers with ``week readback``: what it found on Pinterest in Chrome. The
app matches the found pins to its own by title, board and date, adds a stats snapshot to each,
replaces the known boards with the account's, and runs auto-adjust.

Read from Chrome until the API arrives, rewritten then rather than abstracted now (the seller's
call, 2026-12-21)."""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.application.pinterest.config import read_pinterest
from etsy_listings.core.application.pinterest.posting import settle_new_boards, turn_head
from etsy_listings.core.application.pinterest.weeks import (
    WEEK_LOCK,
    FieldError,
    PinterestPushes,
    existing_week,
    host_words,
    run_folder,
)
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.config.pinterest import PinterestSettings
from etsy_listings.core.pinterest.adjust import adjust, mix_shares, read_auto, write_auto
from etsy_listings.core.pinterest.model import (
    Board,
    Pin,
    PinStats,
    PinWeek,
    Readback,
    same_words,
)
from etsy_listings.core.pinterest.store import PINNED, PinterestStore
from etsy_listings.core.workspace.workspace import Workspace

READ_BACK: Final = timedelta(weeks=4)
"""How far back the read-back looks: the pins of the last 4 weeks (technical design)."""
DUE: Final = time(9)
"""9 am on the PC's clock each Monday."""
NEEDS_YOU: Final = "Pinterest stats need you"


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class FoundPin(_Model):
    """One pin as the agent found it on Pinterest."""

    title: str
    board: str
    date: date
    """Its publish date as Pinterest shows it, in the account's time zone."""
    url: str | None = None
    pinterest_id: str | None = None
    impressions: int = Field(0, ge=0)
    saves: int = Field(0, ge=0)
    outbound_clicks: int = Field(0, ge=0)
    """Over the last 4 weeks, which for a pin that young is its whole life so far."""


class FoundBoard(_Model):
    name: str
    url: str | None = None
    pin_count: int | None = None


class ReadBack(_Model):
    """What ``week readback --file`` sends."""

    pins: tuple[FoundPin, ...] = ()
    boards: tuple[FoundBoard, ...] = ()
    """The account's boards. Left empty, the known boards stay: a read-back that saw no board
    didn't see the profile."""
    range_end: date | None = None
    """The stats' last day; the Sunday before the read-back's Monday when left out."""


class ReadbackAnswer(_Model):
    ok: bool
    matched: tuple[str, ...] = ()
    """This app's pins that were found, in the order found."""
    not_found: tuple[str, ...] = ()
    """This app's pins of the last 4 weeks nothing matched: their link waits a week."""
    unmatched: tuple[str, ...] = ()
    """Titles found that match none of this app's pins."""
    errors: tuple[FieldError, ...] = ()


# ---------------------------------------------------------------------------
# The turn


def monday_of(now: datetime) -> date:
    today = now.astimezone().date()
    return today - timedelta(days=today.weekday())


def send_readback(
    workspace: Workspace, t3: T3Client, pushes: PinterestPushes, *, now: datetime
) -> None:
    """This Monday's read-back, from 9 am, once, into the newest week with a thread: the week
    starting today, or last week's while the new one has none. Nothing to read, no turn."""
    monday = monday_of(now)
    if now < datetime.combine(monday, DUE).astimezone():
        return
    store = PinterestStore(workspace)
    weeks = store.weeks()
    if any(w.readback is not None and w.readback.on == monday for w in weeks):
        return
    week = next((w for w in weeks if w.thread_id is not None), None)
    pins = readable(store, now)
    if week is None or week.thread_id is None or not pins:
        return
    settings = read_pinterest(workspace).model
    sent = t3.send(week.thread_id, _brief(workspace, week, monday, pins, settings) + host_words())
    error = None
    if sent.outcome != "started":
        error = f"T3 Code didn't take the readback turn: {sent.error or 'no answer'}"
    with WEEK_LOCK:
        held = Readback(on=monday, sent_at=now, error=error)
        store.put_week(existing_week(store, week.id).model_copy(update={"readback": held}))
    if error is not None:
        pushes.send(workspace, NEEDS_YOU, error, now=now)


def readable(store: PinterestStore, now: datetime) -> list[Pin]:
    """This app's scheduled and posted pins with a slot in the 4 weeks before ``now``."""
    return [
        pin
        for pin in store.pins_with(PINNED)
        if pin.slot_at is not None and now - READ_BACK <= pin.slot_at <= now
    ]


def _publish_date(pin: Pin, settings: PinterestSettings) -> date:
    assert pin.slot_at is not None
    return pin.slot_at.astimezone(ZoneInfo(settings.posting.account_time_zone)).date()


def _brief(
    workspace: Workspace,
    week: PinWeek,
    monday: date,
    pins: Sequence[Pin],
    settings: PinterestSettings,
) -> str:
    """Writes ``readback-<monday>.json``, the pins to look for, and returns the brief."""
    run = run_folder(workspace, week.id)
    run.mkdir(parents=True, exist_ok=True)
    look_for = {
        "monday": monday.isoformat(),
        "pins": [
            {
                "id": pin.id,
                "title": pin.title,
                "board": pin.board,
                "date": _publish_date(pin, settings).isoformat(),
                "url": pin.url,
            }
            for pin in pins
        ],
    }
    name = f"readback-{monday.isoformat()}"
    (run / f"{name}.json").write_bytes(json.dumps(look_for, indent=2).encode("utf-8"))
    report = run / f"{name}-found.json"
    day = week.id.isoformat()
    return (
        turn_head("readback", week.id, run)
        + f"Look for: {name}.json, this app's pins of the last 4 weeks.\n"
        f"Write what you find to {report}, then end this turn with `etsy-listings pinterest "
        f"week readback --week {day} --file {report}`, or with `etsy-listings pinterest turn "
        f'failed --week {day} --reason "..."` if you can\'t.\n'
    )


# ---------------------------------------------------------------------------
# The agent's answer


def week_readback(
    workspace: Workspace, week_id: date, found: ReadBack, *, now: datetime
) -> ReadbackAnswer:
    """Ends a readback turn: links and stats on the pins found, the boards replaced, and
    auto-adjust run over the last 8 weeks."""
    store = PinterestStore(workspace)
    settings = read_pinterest(workspace).model
    with WEEK_LOCK:
        week = existing_week(store, week_id)
        readback = week.readback
        if readback is None or not readback.waiting:
            refusal = FieldError(field="week", message="no read-back is waiting in this thread")
            return ReadbackAnswer(ok=False, errors=(refusal,))
        answer = _record_pins(store, settings, readback, found, now)
        if found.boards:
            store.replace_boards(
                [Board(**board.model_dump(), seen_at=now) for board in found.boards]
            )
        for each in store.weeks():
            settle_new_boards(store, each.id)
        run_adjust(workspace, store, settings, readback.sent_at)
        done = readback.model_copy(update={"done_at": now})
        store.put_week(week.model_copy(update={"readback": done}))
    return answer


def _record_pins(
    store: PinterestStore,
    settings: PinterestSettings,
    readback: Readback,
    found: ReadBack,
    now: datetime,
) -> ReadbackAnswer:
    """Each found pin matched to one of this app's, at most once, and given its link and a
    stats snapshot."""
    range_end = found.range_end or readback.on - timedelta(days=1)
    left = readable(store, readback.sent_at)
    matched: list[str] = []
    unmatched: list[str] = []
    for seen in found.pins:
        pin = next((p for p in left if _matches(p, seen, settings)), None)
        if pin is None:
            unmatched.append(seen.title)
            continue
        left.remove(pin)
        snapshot = PinStats(read_at=now, range_end=range_end, **_counts(seen))
        store.put_pin(_read(pin, seen, snapshot))
        matched.append(pin.id)
    return ReadbackAnswer(
        ok=True,
        matched=tuple(matched),
        not_found=tuple(pin.id for pin in left),
        unmatched=tuple(unmatched),
    )


def _matches(pin: Pin, seen: FoundPin, settings: PinterestSettings) -> bool:
    return (
        same_words(pin.title, seen.title)
        and same_words(pin.board, seen.board)
        and _publish_date(pin, settings) == seen.date
    )


def _counts(seen: FoundPin) -> dict[str, int]:
    return {
        "impressions": seen.impressions,
        "saves": seen.saves,
        "outbound_clicks": seen.outbound_clicks,
    }


def _read(pin: Pin, seen: FoundPin, snapshot: PinStats) -> Pin:
    return pin.model_copy(
        update={
            "url": seen.url or pin.url,
            "pinterest_id": seen.pinterest_id or pin.pinterest_id,
            "stats": (*pin.stats, snapshot),
        }
    )


def run_adjust(
    workspace: Workspace, store: PinterestStore, settings: PinterestSettings, now: datetime
) -> None:
    """Auto-adjust from where each value stands: the last automatic one while auto is on,
    else the hand-set one."""
    auto = read_auto(workspace)
    per_week = settings.schedule.pins_per_week
    scenes = min(settings.mix.scenes_per_week, per_week)
    hand_mix = mix_shares(
        scenes=scenes,
        videos=min(settings.mix.videos_per_week, per_week - scenes),
        per_week=per_week,
    )
    shares = auto.shares if auto and settings.balance.auto else settings.balance.shares
    mix = auto.mix if auto and settings.mix.auto else hand_mix
    write_auto(workspace, adjust(store.pins_with(("posted",)), shares, mix, now=now))
