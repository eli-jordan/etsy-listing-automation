"""One made-up push of each kind, for the simulator's sample buttons in Admin → Notifications:
the seller sees how each looks on a device without waiting for an order to need them. The
wording is the real one; the buyers, items and dates are invented."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, replace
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

SampleKind = Literal[
    "order", "printify", "late", "reply", "follow_up", "summary", "rollup", "alert", "test"
]
SAMPLE_KINDS: Final[tuple[SampleKind, ...]] = get_args(SampleKind)
_RECEIPT: Final = 4270000901
"""Made-up receipts from here, each sample its own, so no sample replaces another."""


_PRINTIFY_ORDERS: Final = "https://printify.com/app/orders"


def sample_push(kind: SampleKind, *, image: str | None, now: datetime, etsy_url: str) -> Push:
    """``image`` is a listing picture for the order samples; ``None`` leaves the app icon.
    ``etsy_url`` is where the follow-up sample's **Send on Etsy** opens: the simulator's own."""
    return _SAMPLES[kind](_Made(image, now, etsy_url))


@dataclass(frozen=True)
class _Made:
    """What a sample is made with: the picture, the time and the simulator's Etsy address."""

    image: str | None
    now: datetime
    etsy_url: str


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
        status="Pick a proof",
    )


def _order(made: _Made) -> Push:
    return needs_you_push(_need(0, "Sarah", "proof_ready", made.image), badge=3)


def _printify(made: _Made) -> Push:
    need = _need(10, "Alex", "printify_approval", made.image)
    need = replace(need, status="Approve in Printify", tone="warn", printify_url=_PRINTIFY_ORDERS)
    return needs_you_push(need, badge=3)


def _late(made: _Made) -> Push:
    detail = "It's still on hold in Printify. Ship by 23 Dec."
    need = _need(1, "Priya", "ship_by_risk", made.image)
    need = replace(need, detail=detail, status="Ship-by date at risk", tone="warn")
    return needs_you_push(need, badge=3)


def _reply(made: _Made) -> Push:
    need = replace(
        _need(2, "Tom", "reply_to_read", made.image), ship_by="", status="Read the reply"
    )
    return needs_you_push(need, badge=3)


def _follow_up(made: _Made) -> Push:
    need = replace(_need(3, "Mei", "review-request", made.image), ship_by="")
    send = f"/your/orders/sold?order_id={need.receipt}#studio-assist=review-request"
    need = replace(need, status="Ask for a review", etsy_send=send)
    return needs_you_push(need, badge=3, etsy_url=made.etsy_url)


def _summary(made: _Made) -> Push:
    needs = [
        replace(_need(4, "Noor", "question", made.image), item="Western Pet Portrait Tee"),
        replace(_need(5, "James", "needs_photo", made.image), item="Metal Pet Portrait Tee"),
        replace(_need(6, "Sam", "shipped", made.image), item="Hiking Club Tee"),
        _need(7, "Jo", "awaiting_review", made.image),
        _need(8, "Alex", "blocked", made.image),
    ]
    return summary(needs, badge=5)


def _rollup(made: _Made) -> Push:
    backup = Alert("backup", "Backups need attention", "Open Backup in Admin.", "/admin")
    oldest = (_need(9, "Sarah", "question", made.image), made.now - timedelta(days=2))
    return rollup(oldest, 4, [backup], today=made.now.astimezone().date(), badge=4)


def _alert(made: _Made) -> Push:
    ends = made.now.astimezone().date() + timedelta(days=12)
    alert = Alert(
        "etsy_sign_in",
        "Etsy sign-in ends in 12 days",
        f"Sign in again before {_month_day(ends)}, or orders stop syncing.",
        "/admin?section=connected",
    )
    return alert_push(alert, badge=0)


def _test(_made: _Made) -> Push:
    return turned_on(3)


def _month_day(day: date) -> str:
    return f"{day:%B} {day.day}"


_SAMPLES: Final[dict[SampleKind, Callable[[_Made], Push]]] = {
    "order": _order,
    "printify": _printify,
    "late": _late,
    "reply": _reply,
    "follow_up": _follow_up,
    "summary": _summary,
    "rollup": _rollup,
    "alert": _alert,
    "test": _test,
}
