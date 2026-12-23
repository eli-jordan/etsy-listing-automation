"""What each push says (technical design, *Wording*): the buyer's first name and what the order
needs, never a message, a surname or a pronoun."""

from __future__ import annotations

from dataclasses import replace

import pytest

from etsy_listings.core.push.needs import Need, Reason, kind_of
from etsy_listings.core.push.sender import Push
from etsy_listings.core.push.wording import needs_you_push, summary, turned_on

ITEM = "Western Pet Portrait Tee"


def _need(reason: Reason, name: str | None = "Sarah", receipt: int = 4270000101) -> Need:
    return Need(receipt=receipt, first_name=name, item=ITEM, reason=reason, kind=kind_of(reason))


def test_the_test_push_counts_what_needs_the_seller() -> None:
    assert turned_on(4) == Push(
        title="🔔 Notifications are on",
        body="Orders that need you: 4",
        path="/orders",
        badge=4,
        tag="test",
    )
    assert turned_on(0).body == "Nothing needs you right now"


@pytest.mark.parametrize(
    ("reason", "title"),
    [
        ("question", "💬 Answer Sarah's question"),
        ("needs_photo", "📸 Ask Sarah for a new photo"),
        ("awaiting_review", "🎨 Pick the design for Sarah's proof"),
        ("proof_ready", "🎨 Pick the design for Sarah's proof"),
        ("awaiting_seller", "👉 Sarah's order is waiting on you"),
        ("extra_revision_requested", "✏️ Sarah asked for an extra revision"),
        ("on_hold_in_printify", "✅ Approve Sarah's order in Printify"),
        ("blocked", "⛔ Sarah's order is blocked"),
        ("printify_approval", "✅ Approve Sarah's order in Printify"),
        ("reply_to_read", "👀 Is Sarah happy?"),
        ("asking", "🔍 A message to Sarah needs a look"),
        ("send_failed", "❗ A message to Sarah didn't send"),
        ("shipped", "📩 Send Sarah the shipped note"),
        ("delivered", "📩 Check in with Sarah"),
        ("review-request", "📩 Ask Sarah for a review"),
    ],
)
def test_one_order_leads_with_an_emoji_and_what_to_do(reason: Reason, title: str) -> None:
    assert needs_you_push(_need(reason), badge=3) == Push(
        title=title,
        body=ITEM,
        path="/orders/4270000101",
        badge=3,
        tag="order-4270000101",
    )


def test_one_order_shows_the_card_facts_and_picture() -> None:
    need = replace(
        _need("proof_ready"),
        variant="Ivory · L",
        ship_by="27 Dec",
        image="https://i.etsystatic.com/1/il_570xN.jpg",
    )
    push = needs_you_push(need, badge=1)
    assert push.body == f"{ITEM} · Ivory · L", "the ship-by day is for a late order alone"
    assert push.image == "https://i.etsystatic.com/1/il_570xN.jpg"


@pytest.mark.parametrize(
    ("days", "detail", "first"),
    [
        (
            3,
            "Printify expects to ship it on 30 Dec",
            "⚠️ 3 days late · Printify expects to ship it on 30 Dec",
        ),
        (1, "", "⚠️ 1 day late"),
        (0, "It's still on hold in Printify", "⚠️ Ship by 27 Dec · It's still on hold in Printify"),
    ],
)
def test_a_late_order_says_how_late_and_why_then_the_item(
    days: int, detail: str, first: str
) -> None:
    need = replace(
        _need("ship_by_risk"), detail=detail, variant="Ivory · L", ship_by="27 Dec", days_late=days
    )
    assert needs_you_push(need, badge=1).body == f"{first}\n{ITEM} · Ivory · L"


def test_a_buyer_with_no_first_name_is_a_buyer() -> None:
    assert needs_you_push(_need("question", name=None), badge=1).title == (
        "💬 Answer a buyer's question"
    )
    assert needs_you_push(_need("blocked", name=None), badge=1).title == (
        "⛔ A buyer's order is blocked"
    )
    assert needs_you_push(_need("asking", name=None), badge=1).title == (
        "🔍 A message to a buyer needs a look"
    )


def test_a_name_ending_in_s_takes_an_apostrophe_alone_as_the_order_list_does() -> None:
    assert needs_you_push(_need("blocked", name="James"), badge=1).title == (
        "⛔ James' order is blocked"
    )


def test_several_orders_make_one_summary_that_opens_orders() -> None:
    needs = [
        _need("shipped", "Tom"),
        _need("proof_ready", "Priya"),
        _need("needs_photo", "Mei"),
    ]
    assert summary(needs, badge=5) == Push(
        title="📋 3 orders need you",
        body="Tom's shipped note, Priya's proof and Mei's photo",
        path="/orders",
        badge=5,
        tag="needs-you",
    )


def test_a_summary_names_four_and_counts_the_rest() -> None:
    names = ["Tom", "Priya", "Mei", "Sam", "Jo", "Noor"]
    needs = [_need("question", name) for name in names[:5]] + [_need("question", None)]
    assert summary(needs, badge=6).body == (
        "Tom's question, Priya's question, Mei's question, Sam's question and 2 more"
    )
