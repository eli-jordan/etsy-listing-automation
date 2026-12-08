"""A custom listing's buyer messages (customizable designs design.md, *Buyer messages*): each
order's drafts come from its listing's text, how many listings use each file, the preview from
the listing's samples, and the buyer family's own file policy (``message_files`` tests what both
families share)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from etsy_listings.core.application import listing_messages
from etsy_listings.core.application.buyer_messages import BUYER_MESSAGES, BuyerMessageError
from etsy_listings.core.application.listing_messages import PreviewRequest, listing_family
from etsy_listings.core.application.message_files import (
    MessageFamily,
    MessageFileError,
    create_file,
    read_file,
    save_file,
    write_missing_defaults,
)
from etsy_listings.core.application.orders.messages import draft, message_values
from etsy_listings.core.config.custom_designs import BuyerMessageKind, CustomDesignsSettings
from etsy_listings.core.orders import CustomPart, Order, OrderStore, Variant
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing

SETTINGS = CustomDesignsSettings()
PROOF = "common-copy/buyer_messages/default-proof.md"
QUESTIONS = [
    {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"},
    {"id": "name", "type": "text", "label": "Name on the shirt", "fills": "name"},
    {
        "id": "badge",
        "type": "choice",
        "label": "Badge colour",
        "options": ["gold", "copper"],
        "fills": "badge_colour",
    },
]
OWN_PROOF = "Hi {buyer_first_name}\nThe banner reads {name}.\nA {badge_colour} badge."


def _custom_listing(root: Path, name: str = FIXTURE_LISTING, **messages: object) -> None:
    custom = {"brief": "A woodcut of the {subject}.", "questions": QUESTIONS}
    if messages:
        custom["messages"] = messages
    if name != FIXTURE_LISTING:
        source = root / "listings" / FIXTURE_LISTING
        (root / "listings" / name).mkdir()
        (root / "listings" / name / "listing.yaml").write_bytes(
            (source / "listing.yaml").read_bytes()
        )
    edit_listing(root, name, kind="custom", custom=custom)


def _workspace(root: Path) -> Workspace:
    """With order 1 taken in from Sam's receipt: the buyer's name is the order's."""
    write_missing_defaults(BUYER_MESSAGES, root)
    workspace = Workspace.discover(root_override=root)
    ordered_at = datetime(2026, 12, 1, tzinfo=UTC)
    OrderStore(workspace).save_order(
        Order(receipt=1, ordered_at=ordered_at, buyer_first_name="Sam")
    )
    return workspace


def _order(**answers: str) -> CustomPart:
    return CustomPart(
        receipt=1,
        listing=FIXTURE_LISTING,
        variant=Variant(colour="Black", size="L"),
        answers={"photo": "photo/1.jpg", **answers},
    )


def _sample(root: Path, number: int, label: str, **answers: str) -> None:
    folder = root / "listings" / FIXTURE_LISTING / "samples" / f"s{number}"
    folder.mkdir(parents=True)
    sample = {
        "id": f"s{number}",
        "label": label,
        "answers": answers,
        "saved_at": "2026-12-01T00:00:00Z",
    }
    (folder / "sample.json").write_bytes(json.dumps(sample).encode())


class TestDraftingFromTheOrdersListing:
    def test_the_listings_own_text_fills_the_buyers_answers(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root, proof={"text": OWN_PROOF})
        workspace = _workspace(workspace_root)

        text = draft(workspace, _order(name="BISCUIT", badge="gold"), "proof", SETTINGS)

        assert text == "Hi Sam\nThe banner reads BISCUIT.\nA gold badge."

    def test_an_unanswered_question_drops_its_line(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root, proof={"text": OWN_PROOF})
        workspace = _workspace(workspace_root)

        text = draft(workspace, _order(badge="copper"), "proof", SETTINGS)

        assert text == "Hi Sam\nA copper badge."

    def test_a_kind_the_listing_doesnt_name_uses_the_shop_default(
        self, workspace_root: Path
    ) -> None:
        _custom_listing(workspace_root, proof={"text": OWN_PROOF})
        workspace = _workspace(workspace_root)

        text = draft(workspace, _order(name="Maple"), "reminder", SETTINGS)

        assert text is not None
        assert text.startswith("Hi Sam,")
        assert "checking in about the proof" in text

    def test_a_listing_names_a_file_for_a_message(self, workspace_root: Path) -> None:
        _custom_listing(
            workspace_root, reminder={"ref": "common-copy/buyer_messages/default-proof.md"}
        )
        workspace = _workspace(workspace_root)

        text = draft(workspace, _order(name="Maple"), "reminder", SETTINGS)

        assert text is not None
        assert "Here is the proof" in text

    def test_an_unknown_placeholder_drafts_nothing(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root, proof={"text": "Hi {pet_colour}"})
        workspace = _workspace(workspace_root)

        assert draft(workspace, _order(), "proof", SETTINGS) is None

    def test_the_photo_answer_is_no_placeholder_value(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)

        values = message_values(workspace, _order(name="Maple"), "proof", SETTINGS)

        assert values["name"] == "Maple"
        assert values["subject_name"] == "Maple"
        assert "subject" not in values


class TestUsage:
    def test_counts_the_other_custom_listings_that_use_a_file(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root, proof={"text": OWN_PROOF})
        _custom_listing(workspace_root, "second", reminder={"ref": PROOF})
        _custom_listing(workspace_root, "third", proof={"text": "Hi"})
        workspace = _workspace(workspace_root)

        usage = listing_messages.file_usage(workspace, excluding=FIXTURE_LISTING)

        assert usage[PROOF] == 1
        assert usage["common-copy/buyer_messages/default-reminder.md"] == 1
        assert usage["common-copy/buyer_messages/default-printing-notice.md"] == 2

    def test_a_stock_listing_uses_no_message(self, workspace_root: Path) -> None:
        workspace = _workspace(workspace_root)

        assert listing_messages.file_usage(workspace) == {}


class TestEdits:
    def test_a_listings_question_placeholders_are_allowed_in_its_files(
        self, workspace_root: Path
    ) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)
        file = create_file(_family(workspace), workspace, "proof", body="Hi")

        saved = save_file(
            _family(workspace),
            workspace,
            file.ref,
            body="Hi {buyer_first_name}, {name} is ready.",
            expected_revision=file.revision,
        )

        assert saved.document.body == "Hi {buyer_first_name}, {name} is ready."
        with pytest.raises(MessageFileError, match=r"unknown placeholder \{name\}; use one of"):
            create_file(BUYER_MESSAGES, workspace, "proof", body="{name}")

    def test_a_shop_default_is_never_saved(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)
        before = (workspace_root / PROOF).read_bytes()
        shop_default = read_file(BUYER_MESSAGES, workspace, PROOF)
        assert shop_default is not None

        with pytest.raises(MessageFileError, match="shop default"):
            save_file(
                _family(workspace),
                workspace,
                PROOF,
                body="Hello",
                expected_revision=shop_default.revision,
            )

        assert (workspace_root / PROOF).read_bytes() == before

    def test_a_created_file_has_no_summary(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)

        made = create_file(_family(workspace), workspace, "reminder", body="Nudge")

        assert (made.ref, made.document.summary) == (
            "common-copy/buyer_messages/reminder-2.md",
            None,
        )


class TestPreview:
    def test_fills_from_a_sample(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        _sample(workspace_root, 1, "Golden · BISCUIT", name="BISCUIT", badge="gold")
        workspace = _workspace(workspace_root)

        filled = listing_messages.preview(
            workspace, FIXTURE_LISTING, PreviewRequest("proof", OWN_PROOF, "s1"), settings=SETTINGS
        )

        assert filled.text == "Hi Sarah\nThe banner reads BISCUIT.\nA gold badge."
        assert filled.dropped == 0

    def test_counts_a_line_a_sample_leaves_out(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        _sample(workspace_root, 2, "Frenchie · no name", badge="copper")
        workspace = _workspace(workspace_root)

        filled = listing_messages.preview(
            workspace, FIXTURE_LISTING, PreviewRequest("proof", OWN_PROOF, "s2"), settings=SETTINGS
        )

        assert filled.dropped == 1
        assert "banner" not in filled.text

    def test_without_samples_names_each_placeholder(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)

        filled = listing_messages.preview(
            workspace, FIXTURE_LISTING, PreviewRequest("proof", OWN_PROOF, None), settings=SETTINGS
        )

        assert filled.text.splitlines()[1] == "The banner reads [Name on the shirt]."

    def test_refuses_a_placeholder_this_listing_lacks(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)

        with pytest.raises(BuyerMessageError, match="pet_colour"):
            listing_messages.preview(
                workspace,
                FIXTURE_LISTING,
                PreviewRequest("proof", "{pet_colour}", None),
                settings=SETTINGS,
            )


def _family(workspace: Workspace) -> MessageFamily[BuyerMessageKind]:
    return listing_family(workspace.load_listing(FIXTURE_LISTING).custom)
