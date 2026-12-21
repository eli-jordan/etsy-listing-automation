"""What each push says (technical design, *Wording*): the buyer's first name and what the order
needs, never a message, a surname or a pronoun."""

from __future__ import annotations

import pytest

from etsy_listings.core.push.needs import Need, Reason, kind_of
from etsy_listings.core.push.sender import Push
from etsy_listings.core.push.wording import (
    OPEN_ORDER,
    OPEN_ORDERS,
    needs_you_push,
    summary,
    turned_on,
)

ITEM = "Western Pet Portrait Tee"


def _need(reason: Reason, name: str | None = "Sarah", receipt: int = 4270000101) -> Need:
    return Need(receipt=receipt, first_name=name, item=ITEM, reason=reason, kind=kind_of(reason))


def test_the_test_push_counts_what_needs_the_seller() -> None:
    assert turned_on(4) == Push(
        title="Notifications are on",
        body="Orders that need you: 4",
        path="/orders",
        badge=4,
        tag="test",
        action=OPEN_ORDERS,
    )
    assert turned_on(0).body == "Nothing needs you right now"


@pytest.mark.parametrize(
    ("reason", "title", "body"),
    [
        ("question", "Sarah has a question", f"About the {ITEM}"),
        ("needs_photo", "Sarah's order needs a photo", ITEM),
        ("awaiting_review", "Sarah's designs are ready to review", ITEM),
        ("proof_ready", "Sarah's proof is ready to send", ITEM),
        ("awaiting_seller", "Sarah's order is waiting on you", ITEM),
        ("extra_revision_requested", "Sarah asked for another change", ITEM),
        ("on_hold_in_printify", "Sarah's order is on hold in Printify", ITEM),
        ("blocked", "Sarah's order is blocked", ITEM),
        ("printify_approval", "Sarah's order needs Printify approval", ITEM),
        ("reply_to_read", "Sarah replied", ITEM),
        ("asking", "A message to Sarah needs a look", ITEM),
        ("shipped", "Sarah's shipped note is ready", ITEM),
        ("delivered", "Sarah's check-in is ready", ITEM),
        ("review-request", "Sarah's review request is ready", ITEM),
    ],
)
def test_one_order_says_whose_it_is_and_what_it_needs(
    reason: Reason, title: str, body: str
) -> None:
    assert needs_you_push(_need(reason), badge=3) == Push(
        title=title,
        body=body,
        path="/orders/4270000101",
        badge=3,
        tag="order-4270000101",
        action=OPEN_ORDER,
    )


def test_one_order_adds_the_order_card_line_and_picture() -> None:
    need = Need(
        receipt=4270000101,
        first_name="Sarah",
        item=ITEM,
        reason="proof_ready",
        kind="orders",
        variant="Ivory · L",
        ship_by="27 Dec",
        image="https://i.etsystatic.com/1/il_570xN.jpg",
    )
    push = needs_you_push(need, badge=1)
    assert push.body == f"{ITEM}\nIvory · L · Ship by 27 Dec"
    assert push.image == "https://i.etsystatic.com/1/il_570xN.jpg"


def test_a_line_that_doesnt_name_the_item_puts_it_on_the_card_line() -> None:
    need = Need(
        receipt=4270000101,
        first_name="Sarah",
        item=ITEM,
        reason="ship_by_risk",
        kind="orders",
        detail="It's still on hold in Printify. Ship by 27 Dec.",
        variant="Ivory · L",
        ship_by="27 Dec",
    )
    assert needs_you_push(need, badge=1).body == (
        f"It's still on hold in Printify. Ship by 27 Dec.\n{ITEM} · Ivory · L"
    )


def test_a_buyer_with_no_first_name_is_a_buyer() -> None:
    assert needs_you_push(_need("question", name=None), badge=1).title == "A buyer has a question"
    assert needs_you_push(_need("proof_ready", name=None), badge=1).title == (
        "A buyer's proof is ready to send"
    )
    assert needs_you_push(_need("asking", name=None), badge=1).title == (
        "A message to a buyer needs a look"
    )


def test_a_name_ending_in_s_takes_an_apostrophe_alone_as_the_order_list_does() -> None:
    assert needs_you_push(_need("blocked", name="James"), badge=1).title == (
        "James' order is blocked"
    )


def test_several_orders_make_one_summary_that_opens_orders() -> None:
    needs = [
        _need("shipped", "Tom"),
        _need("proof_ready", "Priya"),
        _need("needs_photo", "Mei"),
    ]
    assert summary(needs, badge=5) == Push(
        title="3 orders need you",
        body=f"Tom's shipped note · {ITEM}\nPriya's proof · {ITEM}\nMei's photo · {ITEM}",
        path="/orders",
        badge=5,
        tag="needs-you",
        action=OPEN_ORDERS,
    )


def test_a_summary_names_four_and_counts_the_rest() -> None:
    names = ["Tom", "Priya", "Mei", "Sam", "Jo", "Noor"]
    needs = [_need("question", name) for name in names[:5]] + [_need("question", None)]
    assert summary(needs, badge=6).body.splitlines() == [
        f"Tom's question · {ITEM}",
        f"Priya's question · {ITEM}",
        f"Mei's question · {ITEM}",
        f"Sam's question · {ITEM}",
        "and 2 more",
    ]
