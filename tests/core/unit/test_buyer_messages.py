"""Filling buyer message templates (customizable designs design.md, *Buyer
messages*; technical design, *Buyer message templates*): the app fills the
placeholders, a line whose placeholder is empty is dropped, and no AI
rewrites the text."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.application.buyer_messages import (
    PLACEHOLDERS,
    BuyerMessageError,
    Segment,
    draft_buyer_message,
    fill_buyer_message,
    fill_segments,
    placeholders_for,
    reply_within_text,
    seed_buyer_messages,
)
from etsy_listings.core.config.custom_designs import BuyerMessageKind, CustomDesignsSettings
from etsy_listings.core.config.custom_listing import CustomListing, CustomQuestion, MessageSource
from etsy_listings.core.workspace.workspace import Workspace

ORDER = {
    "buyer_first_name": "Sam",
    "subject_name": "Maple",
    "product": "Western Badge Tee",
    "colour": "Black",
    "size": "L",
    "revisions_left": 2,
    "reply_within": "24 hours",
    "shop_name": "Naturally Inked Studio",
    "photo_problem": "half of Maple's face is in shadow",
    "extra_revision_price": "$5.50",
}

SAYS: dict[BuyerMessageKind, tuple[str, ...]] = {
    "proof": ("Western Badge Tee (Black, size L)", "within 24 hours", "2"),
    "revised-proof": ("Western Badge Tee (Black, size L)", "within 24 hours", "2"),
    "extra-revised-proof": (
        "Western Badge Tee (Black, size L)",
        "no additional cost, but further revisions will cost extra",
        "within 24 hours",
    ),
    "extra-revision-price": (
        "Another revision is $5.50.",
        "I'll send you a custom order on Etsy to pay for it",
        "as soon as it's paid",
    ),
    "photo-request": ("half of Maple's face is in shadow",),
    "reminder": ("Western Badge Tee", "as shown"),
    "printing-notice": ("Western Badge Tee", "printing"),
}
"""What design.md's table says each message says, in the shipped wording."""


def test_fills_every_placeholder() -> None:
    template = "Hi {buyer_first_name}, here is {subject_name}'s {product} in {colour}."

    assert fill_buyer_message(template, ORDER) == (
        "Hi Sam, here is Maple's Western Badge Tee in Black."
    )


@pytest.mark.parametrize("empty", ["", None])
def test_drops_a_line_whose_placeholder_is_empty(empty: str | None) -> None:
    template = "Hi {buyer_first_name},\n\nHere is the proof.\n\nThanks,\n{shop_name}"

    filled = fill_buyer_message(template, {**ORDER, "buyer_first_name": empty})

    assert filled == "Here is the proof.\n\nThanks,\nNaturally Inked Studio"


def test_drops_a_line_whose_placeholder_has_no_value() -> None:
    template = "Here is the proof.\nI hope {subject_name} likes it!\nThanks"

    filled = fill_buyer_message(template, {"shop_name": "Naturally Inked Studio"})

    assert filled == "Here is the proof.\nThanks"


def test_refuses_an_unknown_placeholder() -> None:
    with pytest.raises(BuyerMessageError, match=r"\{buyer_name\}"):
        fill_buyer_message("Hi {buyer_name},\nHere is the proof.", ORDER)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    seed_buyer_messages(workspace_root)
    return Workspace.discover(root_override=workspace_root)


@pytest.mark.parametrize("kind", list(SAYS))
def test_fills_each_message_kind_from_the_shipped_templates(
    workspace: Workspace, kind: BuyerMessageKind
) -> None:
    message = draft_buyer_message(workspace, kind, ORDER, settings=CustomDesignsSettings())

    assert message.startswith("Hi Sam,")
    assert message.endswith("Naturally Inked Studio")
    assert "{" not in message
    for words in SAYS[kind]:
        assert words in message


def test_the_extra_revision_price_message_says_a_small_fee_without_a_price(
    workspace: Workspace,
) -> None:
    values = {**ORDER, "extra_revision_price": "a small fee"}

    message = draft_buyer_message(
        workspace, "extra-revision-price", values, settings=CustomDesignsSettings()
    )

    assert "Another revision is a small fee." in message


def test_a_proof_without_a_buyer_name_never_reads_hi_comma(workspace: Workspace) -> None:
    message = draft_buyer_message(
        workspace, "proof", {**ORDER, "buyer_first_name": None}, settings=CustomDesignsSettings()
    )

    assert "Hi" not in message.splitlines()[0]


def test_the_sellers_edited_template_is_used(workspace: Workspace) -> None:
    path = workspace.root / "common-copy" / "buyer-message-reminder.md"
    path.write_text(
        "---\ntitle: Reminder\ntargets: [buyer-message]\nmessage: reminder\n---\n"
        "Hey {buyer_first_name}, any thoughts?",
        encoding="utf-8",
    )

    message = draft_buyer_message(workspace, "reminder", ORDER, settings=CustomDesignsSettings())

    assert message == "Hey Sam, any thoughts?"


def test_a_file_written_for_another_kind_serves_this_one(workspace: Workspace) -> None:
    settings = CustomDesignsSettings(
        messages={"reminder": "common-copy/buyer-message-printing-notice.md"}
    )

    message = draft_buyer_message(workspace, "reminder", ORDER, settings=settings)

    assert "printing" in message


def _custom(**messages: MessageSource) -> CustomListing:
    return CustomListing(
        questions=[
            CustomQuestion(id="photo", type="photo", label="Photo", fills="subject"),
            CustomQuestion(id="name", type="text", label="Name on the shirt", fills="name"),
            CustomQuestion(
                id="badge", type="choice", label="Badge colour", options=["gold"], fills="badge"
            ),
        ],
        messages=messages,
    )


def test_a_listing_without_its_own_messages_drafts_the_shop_default(workspace: Workspace) -> None:
    message = draft_buyer_message(
        workspace, "proof", ORDER, settings=CustomDesignsSettings(), custom=_custom()
    )

    assert "Western Badge Tee (Black, size L)" in message


def test_a_listings_own_text_fills_its_question_placeholders(workspace: Workspace) -> None:
    custom = _custom(proof=MessageSource(text="Hi {buyer_first_name}\nThe banner reads {name}."))
    values = {**ORDER, "name": "BISCUIT"}

    message = draft_buyer_message(
        workspace, "proof", values, settings=CustomDesignsSettings(), custom=custom
    )

    assert message == "Hi Sam\nThe banner reads BISCUIT."


def test_a_question_placeholder_without_an_answer_drops_its_line(workspace: Workspace) -> None:
    custom = _custom(proof=MessageSource(text="Hi {buyer_first_name}\nThe banner reads {name}."))

    message = draft_buyer_message(
        workspace, "proof", ORDER, settings=CustomDesignsSettings(), custom=custom
    )

    assert message == "Hi Sam"


def test_a_listing_can_name_any_buyer_message_file(workspace: Workspace) -> None:
    custom = _custom(reminder=MessageSource(ref="common-copy/buyer-message-printing-notice.md"))

    message = draft_buyer_message(
        workspace, "reminder", ORDER, settings=CustomDesignsSettings(), custom=custom
    )

    assert "printing" in message


def test_a_placeholder_this_listing_lacks_is_refused(workspace: Workspace) -> None:
    custom = _custom(proof=MessageSource(text="Your {pet_colour} badge"))

    with pytest.raises(BuyerMessageError, match="pet_colour"):
        draft_buyer_message(
            workspace, "proof", ORDER, settings=CustomDesignsSettings(), custom=custom
        )


def test_a_photo_question_is_no_placeholder() -> None:
    assert placeholders_for(_custom()) == PLACEHOLDERS | {"name", "badge"}


def test_fill_segments_say_which_text_a_placeholder_filled() -> None:
    filled = fill_segments("Hi {buyer_first_name}!\n{subject_name} is ready.", ORDER)

    assert filled.lines[0] == (Segment("Hi "), Segment("Sam", "buyer_first_name"), Segment("!"))
    assert filled.dropped == 0


def test_fill_segments_count_the_lines_left_out() -> None:
    template = "Hi {buyer_first_name}\n\nFor {subject_name}.\n\nBye"

    filled = fill_segments(template, {"buyer_first_name": "Sam"})

    assert filled.text == "Hi Sam\n\nBye"
    assert filled.dropped == 1


def test_seeding_keeps_a_template_the_seller_edited(workspace_root: Path) -> None:
    path = workspace_root / "common-copy" / "buyer-message-proof.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"mine")

    seeded = seed_buyer_messages(workspace_root)

    assert path.read_bytes() == b"mine"
    assert "common-copy/buyer-message-proof.md" not in seeded
    assert len(seeded) == 6
    assert seed_buyer_messages(workspace_root) == ()


def test_a_workspace_without_the_templates_drafts_from_the_shipped_ones(
    workspace_root: Path,
) -> None:
    """A workspace set up before custom designs has no buyer-message files
    until `setup` runs again; the shop's defaults still apply."""
    workspace = Workspace.discover(root_override=workspace_root)

    message = draft_buyer_message(workspace, "proof", ORDER, settings=CustomDesignsSettings())

    assert message.startswith("Hi Sam,")


@pytest.mark.parametrize(("hours", "text"), [(24, "24 hours"), (1, "1 hour")])
def test_states_the_reply_time_in_hours(hours: int, text: str) -> None:
    assert reply_within_text(hours) == text
