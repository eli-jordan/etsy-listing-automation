"""A custom listing's buyer messages (customizable designs design.md, *Buyer messages*): each
order's drafts come from its listing's text, the files a message may use and how many listings
use each, the preview from the listing's samples, and the common-copy edits the tab makes."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from etsy_listings.core.application import listing_messages
from etsy_listings.core.application.buyer_messages import (
    BuyerMessageError,
    copy_default_buyer_messages,
    placeholders_for,
)
from etsy_listings.core.application.listing_messages import (
    MessageFileStaleError,
    PreviewRequest,
)
from etsy_listings.core.application.orders.messages import draft, message_values
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.orders import Order, Variant
from etsy_listings.core.workspace.revisions import ABSENT_REVISION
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
    copy_default_buyer_messages(root)
    return Workspace.discover(root_override=root)


def _order(**answers: str) -> Order:
    return Order(
        receipt=1,
        listing=FIXTURE_LISTING,
        ordered_at=datetime(2026, 12, 1, tzinfo=UTC),
        buyer_first_name="Sam",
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


class TestFiles:
    def test_lists_message_files_snippets_and_absent_defaults(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = Workspace.discover(root_override=workspace_root)
        snippet = workspace_root / "common-copy" / "care.md"
        snippet.parent.mkdir()
        snippet.write_bytes(b"---\ntitle: Care\ntargets: [description]\n---\nWash cold.\n")

        files = {
            f.ref: f for f in listing_messages.message_files(workspace, listing=FIXTURE_LISTING)
        }

        assert files["common-copy/care.md"].document.targets == ("description",)
        assert files["common-copy/care.md"].default_body is None
        assert files[PROOF].revision == ABSENT_REVISION
        assert files[PROOF].default_body == files[PROOF].document.body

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
    def test_saving_a_file_keeps_its_front_matter(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)
        file = _file(workspace, PROOF)

        saved = listing_messages.save_message_file(
            workspace,
            PROOF,
            body="Hi {buyer_first_name}, {name} is ready.",
            expected_revision=file.revision,
            known=_known(workspace),
        )

        text = (workspace_root / PROOF).read_text(encoding="utf-8")
        assert text.startswith("---\ntitle: Proof\n")
        assert saved.document.body == "Hi {buyer_first_name}, {name} is ready."

    def test_a_stale_save_overwrites_nothing(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)
        before = (workspace_root / PROOF).read_bytes()

        with pytest.raises(MessageFileStaleError, match="nothing overwritten"):
            listing_messages.save_message_file(
                workspace, PROOF, body="Hi", expected_revision="old", known=_known(workspace)
            )

        assert (workspace_root / PROOF).read_bytes() == before

    def test_an_unknown_placeholder_is_refused(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)

        with pytest.raises(BuyerMessageError, match="pet_colour"):
            listing_messages.save_message_file(
                workspace,
                PROOF,
                body="{pet_colour}",
                expected_revision=_file(workspace, PROOF).revision,
                known=_known(workspace),
            )

    def test_an_absent_default_is_written_whole(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = Workspace.discover(root_override=workspace_root)

        listing_messages.save_message_file(
            workspace,
            PROOF,
            body="Hello",
            expected_revision=ABSENT_REVISION,
            known=_known(workspace),
        )

        assert (workspace_root / PROOF).read_text(encoding="utf-8").endswith("---\nHello\n")

    def test_a_snippet_must_be_a_message_before_it_is_edited_as_one(
        self, workspace_root: Path
    ) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)
        _snippet(workspace_root)

        with pytest.raises(BuyerMessageError, match="not a buyer message"):
            listing_messages.save_message_file(
                workspace,
                "common-copy/care.md",
                body="Hi",
                expected_revision=_file(workspace, "common-copy/care.md").revision,
                known=_known(workspace),
            )

    def test_adding_the_target_makes_a_snippet_a_message(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)
        _snippet(workspace_root)
        ref = "common-copy/care.md"

        saved = listing_messages.add_message_target(
            workspace, ref, expected_revision=_file(workspace, ref).revision
        )

        assert saved.document.targets == ("description", "buyer-message")
        assert saved.document.body == "Wash cold."
        assert workspace.load_common_copy(ref).summary == "How to wash it"

    def test_creating_a_file_takes_the_next_free_number(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)

        first = listing_messages.create_message_file(
            workspace, "proof", body="Hi {name}", known=_known(workspace)
        )
        second = listing_messages.create_message_file(
            workspace, "proof", body="Hello", known=_known(workspace)
        )

        assert first.ref == "common-copy/buyer_messages/proof-2.md"
        assert first.document.title == "Proof 2"
        assert first.document.message == "proof"
        assert first.document.body == "Hi {name}"
        assert second.ref == "common-copy/buyer_messages/proof-3.md"

    def test_reset_restores_the_packaged_text(self, workspace_root: Path) -> None:
        _custom_listing(workspace_root)
        workspace = _workspace(workspace_root)
        packaged = (workspace_root / PROOF).read_bytes()
        edited = listing_messages.save_message_file(
            workspace,
            PROOF,
            body="Mine",
            expected_revision=_file(workspace, PROOF).revision,
            known=_known(workspace),
        )

        listing_messages.reset_message_file(workspace, PROOF, expected_revision=edited.revision)

        assert (workspace_root / PROOF).read_bytes() == packaged

    def test_only_a_default_file_resets(self, workspace_root: Path) -> None:
        workspace = _workspace(workspace_root)
        _snippet(workspace_root)

        with pytest.raises(BuyerMessageError, match="default messages"):
            listing_messages.reset_message_file(
                workspace, "common-copy/care.md", expected_revision="x"
            )

    def test_a_ref_outside_common_copy_is_refused(self, workspace_root: Path) -> None:
        workspace = _workspace(workspace_root)

        with pytest.raises(BuyerMessageError, match="common-copy"):
            listing_messages.add_message_target(
                workspace, "common-copy/../shop.yaml", expected_revision="x"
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


def _file(workspace: Workspace, ref: str) -> listing_messages.MessageFile:
    files = listing_messages.message_files(workspace, listing=FIXTURE_LISTING)
    return next(f for f in files if f.ref == ref)


def _known(workspace: Workspace) -> frozenset[str]:
    return placeholders_for(workspace.load_listing(FIXTURE_LISTING).custom)


def _snippet(root: Path) -> None:
    path = root / "common-copy" / "care.md"
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(
        b"---\ntitle: Care\ntargets: [description]\nsummary: How to wash it\n---\nWash cold.\n"
    )
