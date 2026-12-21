"""Pin stats over a range of whole weeks (technical design, *Read-back and stats*; interactions,
*Pin stats*), from the read-backs' snapshots. A snapshot holds a pin's counts up to its
``range_end``, so what a pin earned in a week is its gain over its snapshot before; a count that
fell (an older pin's 4-week window moving on) adds nothing. Weekly only until the API arrives:
read-backs come once a week."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Final

from etsy_listings.core.pinterest.adjust import TYPE_OF
from etsy_listings.core.pinterest.model import Pin, PinStats
from etsy_listings.core.pinterest.slots import EASTERN

TOP: Final = 5


@dataclass
class WeekClicks:
    start: date
    """The week's Monday."""
    clicks: dict[str, int] = field(
        default_factory=lambda: {"app_made": 0, "scenes": 0, "videos": 0}
    )


@dataclass
class Stats:
    read: bool
    """A read-back has recorded a snapshot of some pin, ever."""
    pins: int = 0
    impressions: int = 0
    outbound_clicks: int = 0
    saves: int = 0
    weeks: list[WeekClicks] = field(default_factory=list)
    top: list[tuple[Pin, int]] = field(default_factory=list)
    """The pins with the most outbound clicks in the range, most first."""


def monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def pin_stats(pins: Sequence[Pin], start: date, end: date) -> Stats:
    """``pins`` over the weeks from ``start``'s to ``end``'s; a snapshot counts in the week its
    ``range_end`` falls in."""
    first, last = monday(start), monday(end)
    weeks = [WeekClicks(first + timedelta(weeks=n)) for n in range((last - first).days // 7 + 1)]
    found = Stats(read=any(pin.stats for pin in pins), weeks=weeks)
    clicks_by_pin = {pin.id: _count(found, pin) for pin in pins}
    held = {pin.id: pin for pin in pins}
    ranked = sorted(clicks_by_pin.items(), key=lambda item: (-item[1], item[0]))
    found.top = [(held[pin_id], clicks) for pin_id, clicks in ranked[:TOP] if clicks > 0]
    return found


def _count(found: Stats, pin: Pin) -> int:
    """Adds ``pin`` to ``found``'s weeks and totals; answers its outbound clicks in them."""
    first, last = found.weeks[0].start, found.weeks[-1].start
    if pin.status == "posted" and pin.slot_at is not None:
        found.pins += first <= pin.slot_at.astimezone(EASTERN).date() <= last + timedelta(days=6)
    clicks = 0
    for snapshot, gain in _gains(pin.stats):
        week = monday(snapshot.range_end)
        if not first <= week <= last:
            continue
        found.impressions += gain.impressions
        found.saves += gain.saves
        found.outbound_clicks += gain.outbound_clicks
        found.weeks[(week - first).days // 7].clicks[TYPE_OF[pin.pattern]] += gain.outbound_clicks
        clicks += gain.outbound_clicks
    return clicks


def _gains(stats: Sequence[PinStats]) -> list[tuple[PinStats, PinStats]]:
    """Each snapshot with what it adds to the one before."""
    gains = []
    before: PinStats | None = None
    for snapshot in sorted(stats, key=lambda s: s.range_end):
        gains.append((snapshot, _gain(snapshot, before)))
        before = snapshot
    return gains


def _gain(now: PinStats, before: PinStats | None) -> PinStats:
    if before is None:
        return now
    return now.model_copy(
        update={
            "impressions": max(0, now.impressions - before.impressions),
            "saves": max(0, now.saves - before.saves),
            "outbound_clicks": max(0, now.outbound_clicks - before.outbound_clicks),
        }
    )
