"""One made-up push of each kind, for the simulator's sample buttons in Admin → Notifications:
the seller sees how each looks on a device without waiting for an order to need them. The
wording is the real one; the buyers, items and dates are invented."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
from datetime import date, datetime, timedelta
from typing import Final, Literal, get_args

from etsy_listings.core.push.alerts import Alert
from etsy_listings.core.push.needs import Need, Reason, kind_of
from etsy_listings.core.push.sender import Push
from etsy_listings.core.push.wording import (
    alert_push,
    needs_you_push,
    rollup,
    summary,
    turned_on,
)

SampleKind = Literal["order", "late", "reply", "follow_up", "summary", "rollup", "alert", "test"]
SAMPLE_KINDS: Final[tuple[SampleKind, ...]] = get_args(SampleKind)
_RECEIPT: Final = 4270000901
"""Made-up receipts from here, each sample its own, so no sample replaces another."""


def sample_push(kind: SampleKind, *, image: str | None, now: datetime) -> Push:
    """``image`` is a listing picture for the order samples; ``None`` leaves the app icon."""
    return _SAMPLES[kind](image, now)


def _need(offset: int, name: str, reason: Reason, image: str | None) -> Need:
    """Take a Hike Tee in Sand · XL, to ship by 27 Dec; ``replace`` changes the rest."""
    return Need(
        receipt=_RECEIPT + offset,
        first_name=name,
        item="Take a Hike Tee",
        reason=reason,
        kind=kind_of(reason),
        variant="Sand · XL",
        ship_by="27 Dec",
        image=image,
    )


def _order(image: str | None, _now: datetime) -> Push:
    return needs_you_push(_need(0, "Sarah", "proof_ready", image), badge=3)


def _late(image: str | None, _now: datetime) -> Push:
    detail = "It's still on hold in Printify. Ship by 23 Dec."
    return needs_you_push(replace(_need(1, "Priya", "ship_by_risk", image), detail=detail), badge=3)


def _reply(image: str | None, _now: datetime) -> Push:
    return needs_you_push(_need(2, "Tom", "reply_to_read", image), badge=3)


def _follow_up(image: str | None, _now: datetime) -> Push:
    return needs_you_push(replace(_need(3, "Mei", "review-request", image), ship_by=""), badge=3)


def _summary(image: str | None, _now: datetime) -> Push:
    needs = [
        replace(_need(4, "Noor", "question", image), item="Western Pet Portrait Tee"),
        replace(_need(5, "James", "needs_photo", image), item="Metal Pet Portrait Tee"),
        replace(_need(6, "Sam", "shipped", image), item="Hiking Club Tee"),
        _need(7, "Jo", "awaiting_review", image),
        _need(8, "Alex", "blocked", image),
    ]
    return summary(needs, badge=5)


def _rollup(image: str | None, now: datetime) -> Push:
    backup = Alert("backup", "Backups need attention", "Open Backup in Admin.", "/admin")
    oldest = (_need(9, "Sarah", "question", image), now - timedelta(days=2))
    return rollup(oldest, 4, [backup], today=now.astimezone().date(), badge=4)


def _alert(_image: str | None, now: datetime) -> Push:
    ends = now.astimezone().date() + timedelta(days=12)
    alert = Alert(
        "etsy_sign_in",
        "Etsy sign-in ends in 12 days",
        f"Sign in again before {_month_day(ends)}, or orders stop syncing.",
        "/admin?section=connected",
    )
    return alert_push(alert, badge=0)


def _test(_image: str | None, _now: datetime) -> Push:
    return turned_on(3)


def _month_day(day: date) -> str:
    return f"{day:%B} {day.day}"


_SAMPLES: Final[dict[SampleKind, Callable[[str | None, datetime], Push]]] = {
    "order": _order,
    "late": _late,
    "reply": _reply,
    "follow_up": _follow_up,
    "summary": _summary,
    "rollup": _rollup,
    "alert": _alert,
    "test": _test,
}
