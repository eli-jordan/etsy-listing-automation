"""Where an order's follow-ups stand, derived from its snapshot, its replies and the settings:
the message due now, the standing with the group and tone the Orders page lists it under, and
the three steps it shows (order follow-ups spec, *Progress*). Nothing here writes."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal

from etsy_listings.core.config.follow_ups import (
    DELIVERY_WAIT,
    REPLY_WAIT,
    FollowUpKind,
    FollowUpsSettings,
)
from etsy_listings.core.follow_ups.model import FollowUp, Reading
from etsy_listings.core.follow_ups.replies import Reply
from etsy_listings.core.orders.model import MAX_READ_ATTEMPTS
from etsy_listings.core.orders.presentation import NextAction, Tone

Group = Literal["needs_you", "waiting", "done"]
StepState = Literal["done", "now", "skipped", "todo"]
StepSkip = Literal["seller", "late", "off", "arrived_first", "reviewed_first", "not_happy"]
ReplyAction = Literal["read"]
"""What a reply needs from the seller: reading it themselves, when the AI couldn't. Once read, a
happy reply queues the review request and any other closes the order."""
Standing = Literal[
    "due",
    "reply_to_read",
    "printify_approval",
    "waiting_to_ship",
    "on_the_way",
    "check_in_scheduled",
    "waiting_for_reply",
    "reading",
    "reviewed",
    "review_requested",
    "happy",
    "handled",
    "delivered",
    "cancelled",
    "closed",
    "no_reply",
    "no_delivery",
]
"""Where an order's follow-ups stand. ``closed`` is a reply that doesn't read as happy;
``delivered`` a delivery with no check-in to send."""

_PLACES: Final[dict[Standing, tuple[Group, Tone]]] = {
    "due": ("needs_you", "accent"),
    "reply_to_read": ("needs_you", "accent"),
    "printify_approval": ("needs_you", "accent"),
    "waiting_to_ship": ("waiting", "neutral"),
    "on_the_way": ("waiting", "neutral"),
    "check_in_scheduled": ("waiting", "neutral"),
    "waiting_for_reply": ("waiting", "neutral"),
    "reading": ("waiting", "busy"),
    "reviewed": ("done", "ok"),
    "review_requested": ("done", "ok"),
    "happy": ("done", "ok"),
    "handled": ("done", "ok"),
    "delivered": ("done", "ok"),
    "cancelled": ("done", "neutral"),
    "closed": ("done", "neutral"),
    "no_reply": ("done", "neutral"),
    "no_delivery": ("done", "neutral"),
}

SEND_LABELS: Final[dict[FollowUpKind, str]] = {
    "ship-by-extended": "Send new ship-by date",
    "shipped": "Send shipped note",
    "delivered": "Send check-in",
    "review-request": "Ask for a review",
}
_QUOTE_LENGTH: Final = 90
_NOT_HAPPY: Final[dict[Reading, str]] = {
    "unhappy": "isn't happy",
    "question": "asks something",
    "unclear": "doesn't read as happy",
}
_SKIP_NOTES: Final[dict[StepSkip, str]] = {
    "seller": "Skipped",
    "late": "Too late to send",
    "off": "Off",
    "arrived_first": "Arrived first",
    "reviewed_first": "Reviewed first",
    "not_happy": "Not happy",
}


@dataclass(frozen=True)
class Step:
    kind: FollowUpKind
    state: StepState
    note: str
    """A few words under the step, before :attr:`at` when it has one: "Sent", "Off", "★★★★★"."""
    at: datetime | None = None
    skipped: StepSkip | None = None


@dataclass(frozen=True)
class Progress:
    standing: Standing
    label: str
    """How :attr:`standing` reads, in a few words: "Send check-in", "On the way", "Reviewed"."""
    next: str
    """What happens next, or what happened, in a sentence: the Orders page's Next column."""
    due: FollowUpKind | None
    due_since: datetime | None
    steps: tuple[Step, Step, Step]
    can_prepare_review_request: bool = False
    action: NextAction | None = None

    @property
    def group(self) -> Group:
        return _PLACES[self.standing][0]

    @property
    def tone(self) -> Tone:
        return _PLACES[self.standing][1]

    @property
    def reply_action(self) -> ReplyAction | None:
        return "read" if self.standing == "reply_to_read" else None


def due_message(
    f: FollowUp, replies: Sequence[Reply], settings: FollowUpsSettings, now: datetime
) -> FollowUpKind | None:
    """The one message to send now, if any. A shipped message no longer makes sense once the
    parcel is delivered, and a check-in none once the buyer has reviewed."""
    if f.cancelled_at is not None:
        return None
    if _review_due(f, replies, settings):
        return "review-request"
    if _check_in_due(f, settings, now):
        return "delivered"
    if _shipped_due(f, settings):
        return "shipped"
    return None


def _shipped_due(f: FollowUp, settings: FollowUpsSettings) -> bool:
    return (
        settings.shipped.send
        and f.shipped_at is not None
        and f.delivered_at is None
        and not f.message("shipped").settled
    )


def check_in_at(f: FollowUp, settings: FollowUpsSettings) -> datetime | None:
    if f.delivered_at is None:
        return None
    return f.delivered_at + timedelta(days=settings.delivered.after_days)


def _check_in_due(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> bool:
    at = check_in_at(f, settings)
    return (
        settings.delivered.send
        and at is not None
        and now >= at
        and f.review is None
        and not f.message("delivered").settled
    )


def _review_due(f: FollowUp, replies: Sequence[Reply], settings: FollowUpsSettings) -> bool:
    return _review_available(f, settings) and (_happy(f, replies) or _review_queued(f, replies))


def _review_available(f: FollowUp, settings: FollowUpsSettings) -> bool:
    return (
        settings.review_request.send
        and f.review is None
        and not f.message("review-request").settled
    )


def _review_queued(f: FollowUp, replies: Sequence[Reply]) -> bool:
    return f.review_request_queued_at is not None and not replies


def _happy(f: FollowUp, replies: Sequence[Reply]) -> bool:
    reply = open_reply(f, replies)
    return reply is not None and reply.reading == "happy"


def open_reply(f: FollowUp, replies: Sequence[Reply]) -> Reply | None:
    """The latest reply to the check-in, unless the seller dealt with it already or the review
    request went out after it."""
    reply = replies[-1] if replies else None
    if reply is None or f.message("delivered").sent_at is None:
        return None
    if f.handled_at is not None and f.handled_at >= reply.at:
        return None
    return reply


def progress(
    f: FollowUp, replies: Sequence[Reply], settings: FollowUpsSettings, now: datetime
) -> Progress:
    steps = _steps(f, replies, settings, now)
    due = due_message(f, replies, settings, now)
    if due is not None:
        since = _due_since(f, replies, settings, due)
        return Progress("due", SEND_LABELS[due], _due_next(f, replies, due), due, since, steps)
    shown = _standing(f, replies, settings, now)
    prepare = shown.standing == "waiting_for_reply" and _review_available(f, settings)
    return Progress(
        shown.standing,
        shown.label,
        shown.next,
        None,
        None,
        steps,
        can_prepare_review_request=prepare,
        action=shown.action,
    )


@dataclass(frozen=True)
class _Shown:
    standing: Standing
    label: str
    next: str
    action: NextAction | None = None


def _due_since(
    f: FollowUp, replies: Sequence[Reply], settings: FollowUpsSettings, kind: FollowUpKind
) -> datetime | None:
    if kind == "shipped":
        return f.shipped_at
    if kind == "delivered":
        return check_in_at(f, settings)
    reply = open_reply(f, replies)
    return reply.at if reply else f.review_request_queued_at


def _due_next(f: FollowUp, replies: Sequence[Reply], kind: FollowUpKind) -> str:
    if kind == "shipped":
        return _shipped_line(f)
    if kind == "delivered":
        return f"Delivered {_day(f.delivered_at)}"
    if _review_queued(f, replies):
        return f"Check-in sent {_day(f.message('delivered').sent_at)}"
    return f"{f.buyer_first_name or 'The buyer'} is happy and hasn't reviewed yet"


def _shipped_line(f: FollowUp) -> str:
    carrier = f.parcels[-1].carrier if f.parcels else ""
    shipped = f"Shipped {_day(f.shipped_at)}"
    return f"{shipped} with {carrier}" if carrier else shipped


def _standing(
    f: FollowUp, replies: Sequence[Reply], settings: FollowUpsSettings, now: datetime
) -> _Shown:
    if f.cancelled_at is not None:
        return _Shown("cancelled", "Cancelled", "Cancelled on Etsy")
    reply = open_reply(f, replies)
    review_sent = f.message("review-request").sent_at
    if reply is not None and review_sent is None and reply.reading != "happy":
        return _reply_standing(f, reply)
    outcome = _outcome(f, reply, replied=bool(replies))
    if outcome is not None:
        return outcome
    return _parcel_standing(f, settings, now)


def _outcome(f: FollowUp, reply: Reply | None, *, replied: bool) -> _Shown | None:
    name = f.buyer_first_name or "The buyer"
    if f.review is not None:
        stars = "star" if f.review.rating == 1 else "stars"
        return _Shown(
            "reviewed", "Reviewed", f"Left {f.review.rating} {stars} on {_day(f.review.at)}"
        )
    if (asked := f.message("review-request").sent_at) is not None:
        return _Shown("review_requested", "Review requested", f"Review request sent {_day(asked)}")
    if reply is not None:
        return _Shown("happy", "Happy", f"{name} is happy")
    if f.handled_at is not None and replied:
        return _Shown("handled", "Handled", f"You answered {_possessive(name)} reply")
    return None


def _reply_standing(f: FollowUp, reply: Reply) -> _Shown:
    """A reply that doesn't read as happy closes the order: no review request goes out. The
    seller answers the buyer on Etsy as with any message."""
    name = f.buyer_first_name or "The buyer"
    whose = f"{_possessive(name)} reply"
    if reply.reading is None:
        if reply.read_attempts < MAX_READ_ATTEMPTS:
            return _Shown("reading", "Reading reply", f"Reading {whose}")
        return _Shown("reply_to_read", f"Read {whose}", _quote(reply.text))
    return _Shown("closed", "Closed", f"{whose} {_NOT_HAPPY[reply.reading]}")


def _parcel_standing(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> _Shown:
    if f.shipped_at is None:
        return _before_shipping(f)
    if f.delivered_at is None:
        if now - f.shipped_at > DELIVERY_WAIT:
            return _Shown(
                "no_delivery",
                "No delivery reported",
                f"No delivery reported in {DELIVERY_WAIT.days} days",
            )
        return _Shown("on_the_way", "On the way", _shipped_line(f))
    return _after_delivery(f, settings, now)


def _before_shipping(f: FollowUp) -> _Shown:
    if f.printify_approval_url is not None:
        label = "Approve in Printify"
        return _Shown(
            "printify_approval",
            label,
            "Approve this order to start production.",
            NextAction(label=label, does="printify", url=f.printify_approval_url),
        )
    ship_by = f" by {_day(f.due_to_ship)}" if f.due_to_ship else ""
    return _Shown("waiting_to_ship", "Waiting to ship", f"Printify ships it{ship_by}")


def _after_delivery(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> _Shown:
    check_in = f.message("delivered")
    if check_in.sent_at is not None:
        if now - check_in.sent_at > REPLY_WAIT:
            return _Shown("no_reply", "No reply", "No reply to the check-in")
        return _Shown(
            "waiting_for_reply", "Waiting for a reply", f"Check-in sent {_day(check_in.sent_at)}"
        )
    delivered = f"Delivered {_day(f.delivered_at)}"
    if check_in.skipped is not None or not settings.delivered.send:
        return _Shown("delivered", "Delivered", delivered)
    return _Shown(
        "check_in_scheduled", "Delivered", f"Check-in goes out {_day(check_in_at(f, settings))}"
    )


def _quote(text: str) -> str:
    flat = " ".join(text.split())
    short = flat if len(flat) <= _QUOTE_LENGTH else flat[: _QUOTE_LENGTH - 1].rstrip() + "…"
    return f"“{short}”"


def _day(at: datetime | None) -> str:
    return f"{at.day} {at:%b}" if at else ""


def _possessive(name: str) -> str:
    return f"{name}'" if name.endswith("s") else f"{name}'s"


def _steps(
    f: FollowUp, replies: Sequence[Reply], settings: FollowUpsSettings, now: datetime
) -> tuple[Step, Step, Step]:
    return (
        _shipped_step(f, settings),
        _check_in_step(f, settings, now),
        _review_step(f, replies, settings),
    )


def _sent_or_skipped(f: FollowUp, kind: FollowUpKind) -> Step | None:
    state = f.message(kind)
    if state.sent_at is not None:
        return Step(kind, "done", "Sent", state.sent_at)
    if state.skipped is not None:
        return _skipped(kind, state.skipped)
    return None


def _skipped(kind: FollowUpKind, why: StepSkip) -> Step:
    return Step(kind, "skipped", _SKIP_NOTES[why], skipped=why)


def _shipped_step(f: FollowUp, settings: FollowUpsSettings) -> Step:
    settled = _sent_or_skipped(f, "shipped")
    if settled is not None:
        return settled
    if not settings.shipped.send:
        return _skipped("shipped", "off")
    if f.shipped_at is None:
        return Step("shipped", "todo", "Not shipped yet")
    if f.delivered_at is not None:
        return _skipped("shipped", "arrived_first")
    return Step("shipped", "now", "Shipped", f.shipped_at)


def _check_in_step(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> Step:
    settled = _sent_or_skipped(f, "delivered")
    if settled is not None:
        return settled
    if not settings.delivered.send:
        return _skipped("delivered", "off")
    at = check_in_at(f, settings)
    if at is None or f.delivered_at is None:
        return Step("delivered", "todo", "After delivery")
    if f.review is not None:
        return _skipped("delivered", "reviewed_first")
    if now < at:
        return Step("delivered", "todo", "From", at)
    return Step("delivered", "now", "Delivered", f.delivered_at)


def _review_step(f: FollowUp, replies: Sequence[Reply], settings: FollowUpsSettings) -> Step:
    if f.review is not None:
        return Step("review-request", "done", "★" * f.review.rating)
    settled = _sent_or_skipped(f, "review-request")
    if settled is not None:
        return settled
    if not settings.review_request.send:
        return _skipped("review-request", "off")
    if _review_due(f, replies, settings):
        note = "Prepared by you" if _review_queued(f, replies) else "They're happy"
        return Step("review-request", "now", note)
    reply = open_reply(f, replies)
    if reply is not None and reply.reading is not None:
        return _skipped("review-request", "not_happy")
    return Step("review-request", "todo", "If they're happy")
