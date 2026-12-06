"""The follow-up messages filled for an order: the packaged defaults, the seller's own text,
the lines left out when a placeholder has nothing to fill it, and the follow-up family's own
file policy (``message_files`` tests what both families share)."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

from etsy_listings.core.application.follow_ups.messages import (
    REVIEW_URL,
    draft,
    preview,
    product_name,
    short_title,
)
from etsy_listings.core.application.follow_ups.templates import FOLLOW_UP_MESSAGES
from etsy_listings.core.application.message_files import (
    MessageFileError,
    MessageFileStaleError,
    create_file,
    save_file,
)
from etsy_listings.core.config.follow_ups import FollowUpsSettings
from etsy_listings.core.errors import RefusedError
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


def test_a_workspace_without_the_files_drafts_from_the_packaged_defaults(
    workspace: Workspace,
) -> None:
    assert "How do you like it?" in draft(workspace, _order(), "delivered", FollowUpsSettings())


def test_the_shop_default_file_is_the_text_and_a_save_writes_it_from_the_packaged_copy(
    workspace: Workspace,
) -> None:
    save_file(
        FOLLOW_UP_MESSAGES,
        workspace,
        FOLLOW_UP_MESSAGES.default_refs["delivered"],
        body="Hey {buyer_first_name}! How's the {product}?",
        expected_revision="absent",
    )
    order = _order(
        buyer_first_name="Ana",
        items=[Item(transaction_id=1, title="Rubber Duck Debugging Tee, Programmer Gift")],
    )

    file = workspace.root / "common-copy" / "follow_up_messages" / "delivered.md"
    assert file.read_text(encoding="utf-8").startswith("---\ntitle: Delivered check-in\n")
    assert (
        draft(workspace, order, "delivered", FollowUpsSettings())
        == "Hey Ana! How's the Rubber Duck Debugging Tee?"
    )
    with pytest.raises(MessageFileStaleError):
        save_file(
            FOLLOW_UP_MESSAGES,
            workspace,
            FOLLOW_UP_MESSAGES.default_refs["delivered"],
            body="Hi",
            expected_revision="absent",
        )


def test_a_new_file_serves_its_message_once_settings_choose_it(workspace: Workspace) -> None:
    made = create_file(FOLLOW_UP_MESSAGES, workspace, "shipped", body="Your parcel is on its way!")
    (workspace.root / "settings.yaml").write_text(
        f"follow_ups:\n  shipped:\n    ref: {made.ref}\n", encoding="utf-8"
    )
    order = _order(parcels=[Parcel(number="1Z9", carrier="UPS")], shipped_at=ORDERED)

    assert (made.ref, made.document.summary) == (
        "common-copy/follow_up_messages/shipped-2.md",
        "The shop's own shipped message.",
    )
    assert draft(workspace, order, "shipped", FollowUpsSettings()).startswith("Your parcel is on")


def test_a_chosen_file_that_cant_be_read_drafts_from_the_default(workspace: Workspace) -> None:
    (workspace.root / "settings.yaml").write_text(
        "follow_ups:\n  delivered:\n    ref: common-copy/follow_up_messages/gone.md\n",
        encoding="utf-8",
    )

    assert "How do you like it?" in draft(workspace, _order(), "delivered", FollowUpsSettings())


def test_a_ref_outside_common_copy_is_refused() -> None:
    with pytest.raises(ValidationError, match="common-copy/"):
        FollowUpsSettings.model_validate({"shipped": {"ref": "../secrets.md"}})


def test_a_placeholder_no_follow_up_fills_is_refused(workspace: Workspace) -> None:
    with pytest.raises(MessageFileError, match=r"no follow-up fills \{pet_name\}"):
        create_file(FOLLOW_UP_MESSAGES, workspace, "shipped", body="Hi {pet_name}")


def test_the_preview_fills_the_sample_order_signed_as_settings_say(workspace: Workspace) -> None:
    (workspace.root / "settings.yaml").write_text(
        "follow_ups:\n  signature: Eli\n", encoding="utf-8"
    )

    filled = preview(
        workspace, "Hi {buyer_first_name},\nNo {tracking_url}\n{signature}, {shop_name}"
    )

    assert (
        filled.text
        == "Hi Sam,\nNo https://www.ups.com/track?tracknum=1Z999AA10123456784\nEli, TakeAHikeTees"
    )
    assert filled.lines[0][1].placeholder == "buyer_first_name"


def test_the_preview_refuses_a_placeholder_no_follow_up_fills(workspace: Workspace) -> None:
    with pytest.raises(RefusedError, match=r"\{oops\}"):
        preview(workspace, "Hi {oops}")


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
