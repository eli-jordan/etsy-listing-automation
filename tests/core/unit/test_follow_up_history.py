"""What a follow-up alone knows happened to an order, oldest first, each entry with who and the
fact it is; the messages either way are the conversation's."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from etsy_listings.core.follow_ups import FollowUp, Item, Parcel, ReplyTurn, Review, SentOrSkipped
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
            "shipped": SentOrSkipped(sent_at=ORDERED + timedelta(days=2, hours=1)),
            "delivered": SentOrSkipped(sent_at=ORDERED + timedelta(days=7)),
            "review-request": SentOrSkipped(skipped="seller"),
        },
        replies=[ReplyTurn(message_id="m1")],
        handled_at=ORDERED + timedelta(days=8, hours=1),
        review=Review(rating=4, text="Nice", at=ORDERED + timedelta(days=9)),
    )

    shown = [(e.id, e.who, e.title, e.detail) for e in history(f)]

    assert shown == [
        ("follow-up-ordered", "buyer", "Ordered", "Ivory · L · ×2"),
        ("follow-up-shipped", "app", "Shipped with UPS", "1Z999"),
        ("follow-up-delivered", "app", "Delivered", "Printify reported it delivered"),
        ("follow-up-handled", "you", "Marked their reply handled", None),
        ("follow-up-review", "buyer", "Left a review ★★★★", "Nice"),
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
