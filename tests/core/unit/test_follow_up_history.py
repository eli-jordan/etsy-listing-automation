"""An order's follow-up timeline, from its follow-up alone: oldest first, each entry with who,
the messages with their words and the replies with how they read."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from etsy_listings.core.follow_ups import FollowUp, Item, Parcel, Reply, Review, SentOrSkipped
from etsy_listings.core.follow_ups.history import history

ORDERED = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)


def test_the_timeline_tells_the_order_from_purchase_to_review() -> None:
    f = FollowUp(
        receipt=4270000001,
        ordered_at=ORDERED,
        buyer_first_name="Sam",
        items=[Item(transaction_id=1, title="Duck Tee", variant="Ivory · L", quantity=2)],
        shipped_at=ORDERED + timedelta(days=2),
        parcels=[Parcel(number="1Z999", carrier="UPS")],
        delivered_at=ORDERED + timedelta(days=6),
        messages={
            "shipped": SentOrSkipped(
                sent_at=ORDERED + timedelta(days=2, hours=1), text="On its way"
            ),
            "delivered": SentOrSkipped(sent_at=ORDERED + timedelta(days=7)),
            "review-request": SentOrSkipped(skipped="seller"),
        },
        replies=[
            Reply(
                message_id="m1",
                text="Love it",
                at=ORDERED + timedelta(days=8),
                reading="happy",
                note="says so",
            )
        ],
        handled_at=ORDERED + timedelta(days=8, hours=1),
        review=Review(rating=4, text="Nice", at=ORDERED + timedelta(days=9)),
    )

    shown = [(e.who, e.title, e.detail, e.message, e.reading) for e in history(f)]

    assert shown == [
        ("buyer", "Ordered", "Ivory · L · ×2", None, None),
        ("app", "Shipped with UPS", "1Z999", None, None),
        ("you", None, None, "On its way", None),
        ("app", "Delivered", "Printify reported it delivered", None, None),
        ("you", "Delivered check-in message sent", None, None, None),
        ("buyer", None, "says so", "Love it", "happy"),
        ("you", "Marked their reply handled", None, None, None),
        ("buyer", "Left a review ★★★★", "Nice", None, None),
    ]


def test_a_cancelled_order_without_details_says_so() -> None:
    f = FollowUp(
        receipt=4270000001,
        ordered_at=ORDERED,
        shipped_at=ORDERED + timedelta(days=1),
        cancelled_at=ORDERED + timedelta(days=2),
    )

    assert [(e.title, e.detail) for e in history(f)] == [
        ("Ordered", None),
        ("Shipped", None),
        ("Cancelled on Etsy", None),
    ]
