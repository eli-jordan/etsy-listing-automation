"""The follow-up messages filled for an order: the packaged defaults, the seller's own text,
and the lines left out when a placeholder has nothing to fill it."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

from etsy_listings.core.application.follow_ups.messages import (
    REVIEW_URL,
    draft,
    product_name,
    short_title,
)
from etsy_listings.core.config.follow_ups import FollowUpMessage, FollowUpsSettings
from etsy_listings.core.follow_ups import FollowUp, Item, Parcel
from etsy_listings.core.follow_ups.tracking import carrier_tracking_url
from etsy_listings.core.workspace.workspace import Workspace

ORDERED = datetime(2026, 11, 20, tzinfo=UTC)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


def _order(**fields: object) -> FollowUp:
    return FollowUp(receipt=4270000001, ordered_at=ORDERED, **fields)


def test_the_shipped_message_carries_the_tracking(workspace: Workspace) -> None:
    order = _order(
        buyer_first_name="Sam",
        parcels=[
            Parcel(number="1Z999", carrier="UPS", url="https://www.ups.com/track?tracknum=1Z999")
        ],
    )
    settings = FollowUpsSettings(signature="Eli")

    text = draft(workspace, order, "shipped", settings)

    assert text.startswith("Hi Sam,\n\nThanks for your order!")
    assert "Track it here: https://www.ups.com/track?tracknum=1Z999" in text
    assert "Tracking number: 1Z999" in text
    assert text.endswith("Have a wonderful day,\nEli\nTakeAHikeTees")


def test_lines_with_nothing_to_fill_are_left_out(workspace: Workspace) -> None:
    """No name, no tracking and no signature: the message still reads."""
    text = draft(workspace, _order(), "shipped", FollowUpsSettings())

    assert text.startswith("Thanks for your order!")
    assert "Track it here" not in text
    assert "Tracking number" not in text
    assert "{" not in text
    assert text.endswith("Have a wonderful day,\nTakeAHikeTees")


def test_the_review_request_links_to_the_buyers_purchases(workspace: Workspace) -> None:
    text = draft(workspace, _order(), "review-request", FollowUpsSettings())

    assert REVIEW_URL in text


def test_the_sellers_own_text_wins(workspace: Workspace) -> None:
    settings = FollowUpsSettings(
        delivered={"text": "Hey {buyer_first_name}! How's the {product}?"},
    )
    order = _order(
        buyer_first_name="Ana",
        items=[Item(transaction_id=1, title="Rubber Duck Debugging Tee, Programmer Gift")],
    )

    assert (
        draft(workspace, order, "delivered", settings)
        == "Hey Ana! How's the Rubber Duck Debugging Tee?"
    )


def test_blank_text_falls_back_to_the_default(workspace: Workspace) -> None:
    settings = FollowUpsSettings(delivered={"text": "  \n"})

    assert "How do you like it?" in draft(workspace, _order(), "delivered", settings)


def test_a_placeholder_no_follow_up_fills_is_refused() -> None:
    with pytest.raises(ValidationError, match=r"no follow-up fills \{pet_name\}"):
        FollowUpMessage(text="Hi {pet_name}")


@pytest.mark.parametrize(
    ("title", "short"),
    [
        ("Funny Developer Shirt, Programmer Gift, Coding Tee", "Funny Developer Shirt"),
        ("Hiking Tee | Mountain Shirt", "Hiking Tee"),
        ("Cat Mom Shirt - Gift for Her", "Cat Mom Shirt"),
        ("T-Shirt With No Keywords", "T-Shirt With No Keywords"),
    ],
)
def test_a_title_reads_as_its_lead_phrase(title: str, short: str) -> None:
    assert short_title(title) == short


def test_more_items_are_counted() -> None:
    items = [
        Item(transaction_id=1, title="Duck Tee, Gift"),
        Item(transaction_id=2, title="Cat Tee"),
    ]

    assert product_name(_order(items=items)) == "Duck Tee and 1 more"
    assert product_name(_order()) is None


@pytest.mark.parametrize(
    ("carrier", "url"),
    [
        ("USPS", "https://tools.usps.com/go/TrackConfirmAction?tLabels=AB%2012"),
        ("dhl express", "https://www.dhl.com/global-en/home/tracking.html?tracking-id=AB%2012"),
        ("Royal Mail", "https://www.royalmail.com/track-your-item#/tracking-results/AB%2012"),
        ("other", None),
        ("UPSX", None),
    ],
)
def test_a_carriers_own_tracking_page(carrier: str, url: str | None) -> None:
    assert carrier_tracking_url(carrier, "AB 12") == url
