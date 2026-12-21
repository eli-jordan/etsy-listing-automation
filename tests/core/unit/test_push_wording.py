"""What each push says (technical design, *Wording*): the buyer's first name and what the order
needs, never a message, a surname or a pronoun."""

from __future__ import annotations

import pytest

from etsy_listings.core.push.needs import Need, Reason, kind_of
from etsy_listings.core.push.sender import Push
from etsy_listings.core.push.wording import needs_you_push, summary, turned_on

ITEM = "Western Pet Portrait Tee"


def _need(reason: Reason, name: str | None = "Sarah", receipt: int = 4270000101) -> Need:
    return Need(receipt=receipt, first_name=name, item=ITEM, reason=reason, kind=kind_of(reason))


def test_the_test_push_counts_what_needs_the_seller() -> None:
    assert turned_on(4) == Push(
        title="Notifications are on", body="Orders that need you: 4", path="/orders", badge=4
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
        ("reply_to_read", "Sarah replied", "Open the order to read it"),
        ("asking", "A message to Sarah needs a look", ITEM),
        ("send_failed", "A message to Sarah didn't send", ITEM),
        ("shipped", "Sarah's shipped note is ready", ITEM),
        ("delivered", "Sarah's check-in is ready", ITEM),
        ("review-request", "Sarah's review request is ready", ITEM),
    ],
)
def test_one_order_says_whose_it_is_and_what_it_needs(
    reason: Reason, title: str, body: str
) -> None:
    assert needs_you_push(_need(reason), badge=3) == Push(
        title=title, body=body, path="/orders/4270000101", badge=3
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
        body="Tom's shipped note, Priya's proof and Mei's photo",
        path="/orders",
        badge=5,
    )


def test_a_summary_names_four_and_counts_the_rest() -> None:
    names = ["Tom", "Priya", "Mei", "Sam", "Jo", "Noor"]
    needs = [_need("question", name) for name in names[:5]] + [_need("question", None)]
    assert summary(needs, badge=6).body == (
        "Tom's question, Priya's question, Mei's question, Sam's question and 2 more"
    )
