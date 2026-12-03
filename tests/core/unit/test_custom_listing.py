"""A custom listing's ``kind`` and ``custom:`` block in ``listing.yaml``
(customizable designs technical design, *Custom listings › Model*; plan P6
for the field names)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml
from pydantic import ValidationError

from etsy_listings.core.config.custom_listing import CustomListing, MessageSource
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.workspace import Workspace

CUSTOM: dict[str, Any] = {
    "brief": "A vintage western woodcut badge of the {subject}, with {name} on a ribbon.",
    "style_reference": "custom/western-badge.webp",
    "questions": [
        {
            "id": "subject_photo",
            "type": "photo",
            "label": "Upload a clear photo of your pet's face",
            "required": True,
            "fills": "subject",
        },
        {
            "id": "name",
            "type": "text",
            "label": "Name on the shirt (optional, up to 12 letters)",
            "required": False,
            "max_length": 12,
            "fills": "name",
        },
        {
            "id": "ribbon",
            "type": "choice",
            "label": "Ribbon colour",
            "required": True,
            "options": ["Red", "Gold"],
            "fills": "ribbon",
        },
    ],
    "proofs": [{"model": "nano-banana-2.1"}, {"model": "gpt-image-2"}],
    "proof_mockup": {
        "template": "flat-lay-01",
        "position": {
            "bounding_box": [
                {"x": 150.0, "y": 130.0},
                {"x": 350.0, "y": 120.0},
                {"x": 360.0, "y": 395.0},
                {"x": 140.0, "y": 405.0},
            ]
        },
    },
}


def _custom_document(workspace_root: Path) -> dict[str, Any]:
    path = workspace_root / "listings" / "take-a-hike" / "listing.yaml"
    document: dict[str, Any] = yaml.safe_load(path.read_text(encoding="utf-8"))
    return {**document, "kind": "custom", "custom": CUSTOM}


def test_a_custom_listing_round_trips_through_save_and_load(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    ListingDocuments(workspace).write("pet-badge", _custom_document(workspace_root))

    listing = Listing.load(workspace.listing_file("pet-badge"), currency="NOK")

    assert listing.kind == "custom"
    assert listing.custom is not None
    assert [(q.id, q.type, q.fills) for q in listing.custom.questions] == [
        ("subject_photo", "photo", "subject"),
        ("name", "text", "name"),
        ("ribbon", "choice", "ribbon"),
    ]
    assert listing.custom.questions[1].max_length == 12
    assert listing.custom.questions[2].options == ["Red", "Gold"]
    assert listing.custom.style_reference == "custom/western-badge.webp"
    assert listing.custom.proof_mockup is not None
    assert listing.custom.proof_mockup.template == "flat-lay-01"
    again = Listing.model_validate(listing.model_dump(mode="json"), context={"currency": "NOK"})
    assert again == listing


def test_a_stock_listing_loads_unchanged(workspace_root: Path) -> None:
    listing = Listing.load(
        workspace_root / "listings" / "take-a-hike" / "listing.yaml", currency="NOK"
    )

    assert listing.kind == "stock"
    assert listing.custom is None


def test_proofs_default_to_one_nano_banana_and_one_gpt_image() -> None:
    """design.md, *Custom listing*: "default one Nano Banana 2.1 and one GPT Image 2"."""
    listing = Listing.model_validate(
        {
            "garment_profile": "comfort-colors-1717",
            "colors": ["black"],
            "brief": "",
            "media": [],
            "kind": "custom",
            "custom": {"brief": "A badge of the {subject}."},
        }
    )

    assert listing.custom is not None
    assert [proof.model for proof in listing.custom.proofs] == ["nano-banana-2.1", "gpt-image-2"]


@pytest.mark.parametrize(
    ("question", "complaint"),
    [
        ({"id": "q", "type": "video", "label": "Q", "fills": "x"}, "'photo', 'text' or 'choice'"),
        ({"id": "q", "type": "text", "label": "Q", "fills": "x", "colour": "red"}, "colour"),
        ({"id": "q", "type": "photo", "label": "Q", "fills": "x", "max_length": 3}, "max_length"),
        ({"id": "q", "type": "text", "label": "Q", "fills": "x", "options": ["a"]}, "options"),
        ({"id": "q", "type": "choice", "label": "Q", "fills": "x"}, "options"),
        ({"id": "q", "type": "text", "label": "Q", "fills": "not a variable"}, "fills"),
    ],
)
def test_a_malformed_question_is_refused(question: dict[str, Any], complaint: str) -> None:
    document = {
        "garment_profile": "comfort-colors-1717",
        "colors": ["black"],
        "brief": "",
        "media": [],
        "kind": "custom",
        "custom": {"questions": [question]},
    }
    with pytest.raises(ValidationError, match=complaint):
        Listing.model_validate(document)


def test_two_questions_with_one_id_are_refused() -> None:
    question = {"id": "q", "type": "text", "label": "Q", "fills": "name"}
    document = {
        "garment_profile": "comfort-colors-1717",
        "colors": ["black"],
        "brief": "",
        "media": [],
        "kind": "custom",
        "custom": {"questions": [question, {**question, "fills": "other"}]},
    }
    with pytest.raises(ValidationError, match="'q'"):
        Listing.model_validate(document)


def test_a_listing_names_no_buyer_messages_by_default() -> None:
    assert CustomListing().messages == {}


def test_a_buyer_message_takes_a_file_or_its_own_text() -> None:
    custom = CustomListing.model_validate(
        {
            "messages": {
                "proof": {"text": "Hi {name}"},
                "reminder": {"ref": "common-copy/buyer-message-reminder-friendly.md"},
            }
        }
    )

    assert custom.messages["proof"] == MessageSource(text="Hi {name}")
    assert custom.messages["reminder"].ref == "common-copy/buyer-message-reminder-friendly.md"


@pytest.mark.parametrize(
    ("messages", "complaint"),
    [
        ({"proof": {}}, "either a common-copy ref or its own text"),
        ({"proof": {"ref": "common-copy/a.md", "text": "Hi"}}, "either"),
        ({"proof": {"ref": "listings/a.md"}}, "under common-copy/"),
        ({"thank-you": {"text": "Hi"}}, "thank-you"),
    ],
)
def test_a_malformed_buyer_message_is_refused(messages: dict[str, Any], complaint: str) -> None:
    with pytest.raises(ValidationError, match=complaint):
        CustomListing.model_validate({"messages": messages})
