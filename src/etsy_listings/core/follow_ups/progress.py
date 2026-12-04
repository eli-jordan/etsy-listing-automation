"""Where an order's follow-ups stand, derived from its snapshot and the settings: the message
due now, the group the Follow-ups page lists it under, and the three steps it shows (order
follow-ups spec, *Progress*). Nothing here writes."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal

from etsy_listings.core.config.follow_ups import (
    DELIVERY_WAIT,
    FOLLOW_UP_TITLES,
    REPLY_WAIT,
    FollowUpKind,
    FollowUpsSettings,
)
from etsy_listings.core.follow_ups.model import FollowUp, Reply

Group = Literal["to_send", "needs_you", "waiting", "done"]
StepState = Literal["done", "now", "skipped", "todo"]
ReplyAction = Literal["read", "confirm", "reply"]
"""What a reply needs from the seller: reading it themselves (the AI couldn't), confirming an
unclear reading, or answering a buyer who isn't happy or asked something."""

MAX_READ_ATTEMPTS: Final = 3


@dataclass(frozen=True)
class Step:
    kind: FollowUpKind
    state: StepState
    note: str
    """A few words under the step, before :attr:`at` when it has one: "Sent", "Off", "★★★★★"."""
    at: datetime | None = None


@dataclass(frozen=True)
class Progress:
    group: Group
    label: str
    """The status in a few words: "Send check-in", "On the way", "Reviewed"."""
    due: FollowUpKind | None
    due_since: datetime | None
    reply_action: ReplyAction | None
    steps: tuple[Step, Step, Step]


def due_message(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> FollowUpKind | None:
    """The one message to send now, if any. A shipped message no longer makes sense once the
    parcel is delivered, and a check-in none once the buyer has reviewed."""
    if f.cancelled_at is not None:
        return None
    if _review_due(f, settings):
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


def _review_due(f: FollowUp, settings: FollowUpsSettings) -> bool:
    return (
        settings.review_request.send
        and f.review is None
        and not f.message("review-request").settled
        and _happy(f)
    )


def _happy(f: FollowUp) -> bool:
    reply = open_reply(f)
    return reply is not None and reply.reading == "happy"


def open_reply(f: FollowUp) -> Reply | None:
    """The latest reply to the check-in, unless the seller dealt with it already or the review
    request went out after it."""
    reply = f.latest_reply
    if reply is None or f.message("delivered").sent_at is None:
        return None
    if f.handled_at is not None and f.handled_at >= reply.at:
        return None
    return reply


def progress(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> Progress:
    steps = _steps(f, settings, now)
    due = due_message(f, settings, now)
    if due is not None:
        since = _due_since(f, settings, due)
        return Progress("to_send", f"Send {FOLLOW_UP_TITLES[due].lower()}", due, since, None, steps)
    group, label, action = _standing(f, settings, now)
    return Progress(group, label, None, None, action, steps)


def _due_since(f: FollowUp, settings: FollowUpsSettings, kind: FollowUpKind) -> datetime | None:
    if kind == "shipped":
        return f.shipped_at
    if kind == "delivered":
        return check_in_at(f, settings)
    reply = open_reply(f)
    return reply.at if reply else None


def _standing(
    f: FollowUp, settings: FollowUpsSettings, now: datetime
) -> tuple[Group, str, ReplyAction | None]:
    if f.cancelled_at is not None:
        return "done", "Cancelled", None
    reply = open_reply(f)
    review_sent = f.message("review-request").sent_at is not None
    if reply is not None and not review_sent and reply.reading != "happy":
        return _reply_standing(f, reply)
    outcome = _outcome(f, reply)
    if outcome is not None:
        return "done", outcome, None
    return _parcel_standing(f, settings, now)


def _outcome(f: FollowUp, reply: Reply | None) -> str | None:
    if f.review is not None:
        return "Reviewed"
    if f.message("review-request").sent_at is not None:
        return "Review requested"
    if reply is not None:
        return "Happy"
    if f.handled_at is not None and f.latest_reply is not None:
        return "Handled"
    return None


def _reply_standing(f: FollowUp, reply: Reply) -> tuple[Group, str, ReplyAction | None]:
    name = f.buyer_first_name or "The buyer"
    if reply.reading is None:
        if reply.read_attempts < MAX_READ_ATTEMPTS:
            return "waiting", "Reading reply", None
        return "needs_you", f"Read {_possessive(name)} reply", "read"
    if reply.reading == "unclear":
        return "needs_you", f"Is {name} happy?", "confirm"
    if reply.reading == "question":
        return "needs_you", f"{name} asked something", "reply"
    return "needs_you", f"{name} isn't happy", "reply"


def _parcel_standing(
    f: FollowUp, settings: FollowUpsSettings, now: datetime
) -> tuple[Group, str, ReplyAction | None]:
    if f.shipped_at is None:
        return "waiting", "Waiting to ship", None
    if f.delivered_at is None:
        if now - f.shipped_at > DELIVERY_WAIT:
            return "done", "No delivery reported", None
        return "waiting", "On the way", None
    return _after_delivery(f, settings, now)


def _after_delivery(
    f: FollowUp, settings: FollowUpsSettings, now: datetime
) -> tuple[Group, str, ReplyAction | None]:
    check_in = f.message("delivered")
    if check_in.sent_at is not None:
        if now - check_in.sent_at > REPLY_WAIT:
            return "done", "No reply", None
        return "waiting", "Waiting for a reply", None
    if check_in.skipped is not None or not settings.delivered.send:
        return "done", "Delivered", None
    return "waiting", "Delivered", None


def _possessive(name: str) -> str:
    return f"{name}'" if name.endswith("s") else f"{name}'s"


def _steps(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> tuple[Step, Step, Step]:
    return (_shipped_step(f, settings), _check_in_step(f, settings, now), _review_step(f, settings))


def _sent_or_skipped(f: FollowUp, kind: FollowUpKind) -> Step | None:
    state = f.message(kind)
    if state.sent_at is not None:
        return Step(kind, "done", "Sent", state.sent_at)
    if state.skipped == "late":
        return Step(kind, "skipped", "Too late to send")
    if state.skipped == "seller":
        return Step(kind, "skipped", "Skipped")
    return None


def _shipped_step(f: FollowUp, settings: FollowUpsSettings) -> Step:
    settled = _sent_or_skipped(f, "shipped")
    if settled is not None:
        return settled
    if not settings.shipped.send:
        return Step("shipped", "skipped", "Off")
    if f.shipped_at is None:
        return Step("shipped", "todo", "Not shipped yet")
    if f.delivered_at is not None:
        return Step("shipped", "skipped", "Arrived first")
    return Step("shipped", "now", "Shipped", f.shipped_at)


def _check_in_step(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> Step:
    settled = _sent_or_skipped(f, "delivered")
    if settled is not None:
        return settled
    if not settings.delivered.send:
        return Step("delivered", "skipped", "Off")
    at = check_in_at(f, settings)
    if at is None or f.delivered_at is None:
        return Step("delivered", "todo", "After delivery")
    if f.review is not None:
        return Step("delivered", "skipped", "Reviewed first")
    if now < at:
        return Step("delivered", "todo", "From", at)
    return Step("delivered", "now", "Delivered", f.delivered_at)


def _review_step(f: FollowUp, settings: FollowUpsSettings) -> Step:
    if f.review is not None:
        return Step("review-request", "done", "★" * f.review.rating)
    settled = _sent_or_skipped(f, "review-request")
    if settled is not None:
        return settled
    if not settings.review_request.send:
        return Step("review-request", "skipped", "Off")
    if _happy(f):
        return Step("review-request", "now", "They're happy")
    reply = open_reply(f)
    if reply is not None and reply.reading in ("unhappy", "question"):
        return Step("review-request", "skipped", "Not while unhappy")
    return Step("review-request", "todo", "If they're happy")
