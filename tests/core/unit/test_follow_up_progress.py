"""Where an order's follow-ups stand: the message due, the standing with its group and tone, and
the three steps, from the snapshot, its replies and the settings alone."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from etsy_listings.core.config.follow_ups import (
    DELIVERY_WAIT,
    REPLY_WAIT,
    DeliveredMessage,
    FollowUpMessage,
    FollowUpsSettings,
)
from etsy_listings.core.follow_ups import (
    FollowUp,
    Progress,
    Reply,
    ReplyTurn,
    Review,
    SentOrSkipped,
    progress,
)
from etsy_listings.core.follow_ups.progress import MAX_READ_ATTEMPTS, due_message

ORDERED = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)
SHIPPED = ORDERED + timedelta(days=3)
DELIVERED = SHIPPED + timedelta(days=4)
CHECKED_IN = DELIVERED + timedelta(days=1, hours=2)
REPLIED = CHECKED_IN + timedelta(hours=5)
SETTINGS = FollowUpsSettings()


def _order(**fields: object) -> FollowUp:
    return FollowUp(receipt=4270000001, ordered_at=ORDERED, buyer_first_name="Sam", **fields)


def _sent(at: datetime) -> SentOrSkipped:
    return SentOrSkipped(sent_at=at)


@dataclass(frozen=True)
class _Case:
    """A follow-up and its replies as the conversation holds them."""

    follow_up: FollowUp
    replies: list[Reply] = field(default_factory=list)

    def but(self, *replies: Reply, **fields: object) -> _Case:
        said = [*self.replies, *replies]
        turns = [ReplyTurn(message_id=r.message_id) for r in said]
        f = self.follow_up.model_copy(update={"replies": turns, **fields})
        return _Case(f, said)


def _checked_in(*replies: Reply, **fields: object) -> _Case:
    f = _order(
        shipped_at=SHIPPED,
        delivered_at=DELIVERED,
        messages={"shipped": _sent(SHIPPED), "delivered": _sent(CHECKED_IN)},
        **fields,
    )
    return _Case(f).but(*replies)


def _reply(text: str = "Love it!", **fields: Any) -> Reply:
    said = Reply(
        message_id="m1",
        text=text,
        at=REPLIED,
        reading=None,
        read_by=None,
        note=None,
        read_attempts=0,
        read_error=None,
        sent_at=None,
    )
    return replace(said, **fields)


def _progress(case: _Case | FollowUp, settings: FollowUpsSettings, now: datetime) -> Progress:
    found = case if isinstance(case, _Case) else _Case(case)
    return progress(found.follow_up, found.replies, settings, now)


def test_an_order_not_shipped_waits() -> None:
    shown = _progress(_order(), SETTINGS, SHIPPED)

    assert (shown.group, shown.standing, shown.due) == ("waiting", "waiting_to_ship", None)
    assert [s.state for s in shown.steps] == ["todo", "todo", "todo"]


def test_a_shipped_order_has_its_shipped_message_due() -> None:
    shown = _progress(_order(shipped_at=SHIPPED), SETTINGS, SHIPPED + timedelta(hours=1))

    assert (shown.group, shown.due, shown.due_since) == ("needs_you", "shipped", SHIPPED)
    assert shown.standing == "due"
    assert shown.steps[0].state == "now"


def test_once_sent_it_waits_on_the_way() -> None:
    order = _order(shipped_at=SHIPPED, messages={"shipped": _sent(SHIPPED)})

    shown = _progress(order, SETTINGS, SHIPPED + timedelta(days=1))

    assert (shown.group, shown.standing) == ("waiting", "on_the_way")
    assert (shown.steps[0].state, shown.steps[0].note, shown.steps[0].at) == (
        "done",
        "Sent",
        SHIPPED,
    )


def test_a_parcel_that_arrives_before_the_shipped_message_skips_it() -> None:
    order = _order(shipped_at=SHIPPED, delivered_at=DELIVERED)

    shown = _progress(order, SETTINGS, DELIVERED + timedelta(hours=1))

    assert shown.due is None
    assert (shown.steps[0].state, shown.steps[0].skipped) == ("skipped", "arrived_first")


def test_the_check_in_waits_the_set_days_after_delivery() -> None:
    order = _order(shipped_at=SHIPPED, delivered_at=DELIVERED, messages={"shipped": _sent(SHIPPED)})

    before = _progress(order, SETTINGS, DELIVERED + timedelta(hours=23))
    after = _progress(order, SETTINGS, DELIVERED + timedelta(days=1))

    assert (before.group, before.standing, before.due) == ("waiting", "check_in_scheduled", None)
    assert (before.steps[1].note, before.steps[1].at) == ("From", DELIVERED + timedelta(days=1))
    assert (after.due, after.due_since) == ("delivered", DELIVERED + timedelta(days=1))


def test_a_check_in_set_to_send_at_once_is_due_on_delivery() -> None:
    settings = FollowUpsSettings(delivered=DeliveredMessage(after_days=0))
    order = _order(shipped_at=SHIPPED, delivered_at=DELIVERED)

    assert due_message(order, [], settings, DELIVERED) == "delivered"


def test_after_the_check_in_it_waits_for_a_reply_then_gives_up() -> None:
    order = _checked_in()

    waiting = _progress(order, SETTINGS, CHECKED_IN + timedelta(days=2))
    silent = _progress(order, SETTINGS, CHECKED_IN + REPLY_WAIT + timedelta(minutes=1))

    assert (waiting.group, waiting.standing) == ("waiting", "waiting_for_reply")
    assert (silent.group, silent.standing) == ("done", "no_reply")


def test_a_reply_being_read_waits() -> None:
    shown = _progress(_checked_in(_reply()), SETTINGS, REPLIED)

    assert (shown.group, shown.standing, shown.reply_action) == ("waiting", "reading", None)


def test_a_reply_the_reader_couldnt_read_needs_the_seller() -> None:
    reply = _reply(read_attempts=MAX_READ_ATTEMPTS, read_error="no provider")

    shown = _progress(_checked_in(reply), SETTINGS, REPLIED)

    assert (shown.group, shown.standing, shown.reply_action) == (
        "needs_you",
        "reply_to_read",
        "read",
    )


def test_a_happy_reply_has_the_review_request_due() -> None:
    shown = _progress(_checked_in(_reply(reading="happy")), SETTINGS, REPLIED)

    assert (shown.group, shown.due, shown.due_since) == ("needs_you", "review-request", REPLIED)
    assert (shown.steps[2].state, shown.steps[2].note) == ("now", "They're happy")


def test_a_review_request_prepared_early_leaves_the_next_line_on_the_check_in() -> None:
    order = _checked_in(review_request_queued_at=CHECKED_IN + timedelta(days=1))

    shown = _progress(order, SETTINGS, CHECKED_IN + timedelta(days=1))

    assert (shown.due, shown.next) == (
        "review-request",
        f"Check-in sent {CHECKED_IN.day} {CHECKED_IN:%b}",
    )


@pytest.mark.parametrize(
    ("reading", "next_line"),
    [
        ("unhappy", "Sam's reply isn't happy"),
        ("question", "Sam's reply asks something"),
        ("unclear", "Sam's reply doesn't read as happy"),
    ],
)
def test_a_reply_that_isnt_happy_closes_the_order(reading: str, next_line: str) -> None:
    shown = _progress(_checked_in(_reply(reading=reading)), SETTINGS, REPLIED)

    assert (shown.group, shown.standing, shown.next, shown.reply_action, shown.due) == (
        "done",
        "closed",
        next_line,
        None,
        None,
    )
    assert (shown.steps[2].state, shown.steps[2].skipped) == ("skipped", "not_happy")


def test_a_closed_order_whose_buyer_writes_happily_again_asks_for_a_review() -> None:
    closed = _checked_in(_reply(reading="unhappy"))
    later = REPLIED + timedelta(hours=2)
    again = closed.but(_reply("Sorted, love it", message_id="m2", at=later, reading="happy"))

    assert _progress(again, SETTINGS, REPLIED + timedelta(hours=2)).due == "review-request"


def test_a_handled_reply_is_done_until_the_buyer_writes_again() -> None:
    handled = _checked_in(_reply(reading="unhappy"), handled_at=REPLIED + timedelta(hours=1))
    again = handled.but(_reply("Still wrong", message_id="m2", at=REPLIED + timedelta(hours=2)))

    assert _progress(handled, SETTINGS, REPLIED + timedelta(hours=1)).standing == "handled"
    assert _progress(again, SETTINGS, REPLIED + timedelta(hours=2)).group == "waiting"


def test_after_the_review_request_it_is_done() -> None:
    happy = _checked_in(_reply(reading="happy"))
    order = happy.but(messages={**happy.follow_up.messages, "review-request": _sent(REPLIED)})

    shown = _progress(order, SETTINGS, REPLIED)

    assert (shown.group, shown.standing, shown.due) == ("done", "review_requested", None)


def test_a_buyer_who_already_reviewed_is_never_asked() -> None:
    review = Review(rating=5, text="Great tee", at=REPLIED)
    order = _checked_in(_reply(reading="happy"), review=review)

    shown = _progress(order, SETTINGS, REPLIED)

    assert (shown.group, shown.standing, shown.due) == ("done", "reviewed", None)
    assert shown.steps[2].note == "★★★★★"


def test_a_review_before_the_check_in_skips_it() -> None:
    review = Review(rating=4, at=DELIVERED)
    order = _order(shipped_at=SHIPPED, delivered_at=DELIVERED, review=review)

    shown = _progress(order, SETTINGS, DELIVERED + timedelta(days=2))

    assert shown.due is None
    assert (shown.steps[1].state, shown.steps[1].skipped) == ("skipped", "reviewed_first")


def test_a_message_turned_off_is_never_due() -> None:
    settings = FollowUpsSettings(shipped=FollowUpMessage(send=False))

    shown = _progress(_order(shipped_at=SHIPPED), settings, SHIPPED)

    assert shown.due is None
    assert (shown.steps[0].state, shown.steps[0].skipped) == ("skipped", "off")


def test_a_review_request_turned_off_ends_at_a_happy_reply() -> None:
    settings = FollowUpsSettings(review_request=FollowUpMessage(send=False))

    shown = _progress(_checked_in(_reply(reading="happy")), settings, REPLIED)

    assert (shown.group, shown.standing) == ("done", "happy")


def test_a_message_skipped_late_says_so() -> None:
    order = _order(shipped_at=SHIPPED, messages={"shipped": SentOrSkipped(skipped="late")})

    shown = _progress(order, SETTINGS, SHIPPED + timedelta(days=5))

    assert (shown.due, shown.steps[0].skipped, shown.steps[0].note) == (
        None,
        "late",
        "Too late to send",
    )


def test_a_message_the_seller_skipped_says_so() -> None:
    order = _order(shipped_at=SHIPPED, messages={"shipped": SentOrSkipped(skipped="seller")})

    shown = _progress(order, SETTINGS, SHIPPED + timedelta(hours=1))

    assert (shown.due, shown.steps[0].skipped, shown.steps[0].note) == (None, "seller", "Skipped")


def test_a_parcel_never_reported_delivered_stops_waiting() -> None:
    order = _order(shipped_at=SHIPPED, messages={"shipped": _sent(SHIPPED)})

    shown = _progress(order, SETTINGS, SHIPPED + DELIVERY_WAIT + timedelta(days=1))

    assert (shown.group, shown.standing) == ("done", "no_delivery")


def test_a_cancelled_order_is_done_and_due_nothing() -> None:
    order = _order(shipped_at=SHIPPED, cancelled_at=SHIPPED)

    shown = _progress(order, SETTINGS, SHIPPED)

    assert (shown.group, shown.standing, shown.due) == ("done", "cancelled", None)


def test_a_buyer_named_with_an_s_gets_a_plain_apostrophe() -> None:
    order = _checked_in(_reply(read_attempts=MAX_READ_ATTEMPTS)).but(buyer_first_name="James")

    assert _progress(order, SETTINGS, REPLIED).label == "Read James' reply"


@pytest.mark.parametrize(
    ("follow_up", "now", "label", "next_line"),
    [
        (_order(ship_by=SHIPPED), ORDERED, "Waiting to ship", "Printify ships it by 23 Nov"),
        (_order(shipped_at=SHIPPED), SHIPPED, "Send shipped note", "Shipped 23 Nov"),
        (
            _order(shipped_at=SHIPPED, messages={"shipped": _sent(SHIPPED)}),
            SHIPPED,
            "On the way",
            "Shipped 23 Nov",
        ),
        (
            _order(
                shipped_at=SHIPPED, delivered_at=DELIVERED, messages={"shipped": _sent(SHIPPED)}
            ),
            DELIVERED,
            "Delivered",
            "Check-in goes out 28 Nov",
        ),
        (
            _order(shipped_at=SHIPPED, delivered_at=DELIVERED),
            CHECKED_IN,
            "Send check-in",
            "Delivered 27 Nov",
        ),
        (_checked_in(), REPLIED, "Waiting for a reply", "Check-in sent 28 Nov"),
        (_checked_in(), CHECKED_IN + REPLY_WAIT * 2, "No reply", "No reply to the check-in"),
        (
            _checked_in(_reply(reading="happy")),
            REPLIED,
            "Ask for a review",
            "Sam is happy and hasn't reviewed yet",
        ),
        (
            _checked_in(_reply("x " * 80, read_attempts=MAX_READ_ATTEMPTS)),
            REPLIED,
            "Read Sam's reply",
            "“" + ("x " * 45).strip()[:89].rstrip() + "…”",
        ),
        (
            _checked_in(review=Review(rating=5, at=REPLIED)),
            REPLIED,
            "Reviewed",
            "Left 5 stars on 28 Nov",
        ),
        (_order(cancelled_at=SHIPPED), SHIPPED, "Cancelled", "Cancelled on Etsy"),
    ],
)
def test_each_standing_says_what_comes_next(
    follow_up: _Case | FollowUp, now: datetime, label: str, next_line: str
) -> None:
    shown = _progress(follow_up, SETTINGS, now)

    assert (shown.label, shown.next) == (label, next_line)


@pytest.mark.parametrize(
    ("follow_up", "now", "standing", "tone"),
    [
        (_order(shipped_at=SHIPPED), SHIPPED, "due", "accent"),
        (_checked_in(_reply(read_attempts=MAX_READ_ATTEMPTS)), REPLIED, "reply_to_read", "accent"),
        (_checked_in(_reply()), REPLIED, "reading", "busy"),
        (_order(), ORDERED, "waiting_to_ship", "neutral"),
        (_checked_in(review=Review(rating=5, at=REPLIED)), REPLIED, "reviewed", "ok"),
        (_checked_in(_reply(reading="unhappy")), REPLIED, "closed", "neutral"),
        (_checked_in(), CHECKED_IN + REPLY_WAIT * 2, "no_reply", "neutral"),
        (_order(cancelled_at=SHIPPED), SHIPPED, "cancelled", "neutral"),
    ],
)
def test_each_standing_has_its_tag_colour(
    follow_up: _Case | FollowUp, now: datetime, standing: str, tone: str
) -> None:
    shown = _progress(follow_up, SETTINGS, now)

    assert (shown.standing, shown.tone) == (standing, tone)
