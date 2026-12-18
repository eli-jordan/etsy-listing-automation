"""The checks a custom listing gets on the editor's ``customisation`` tab
(customizable designs plan, PR 1 *Validation*; interactions.md,
*Customisation tab › Inputs/Outputs* for the limits)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_validation import (
    CheckInputs,
    Issue,
    TemplateInfo,
    check_listing,
)

FLAT_LAY = TemplateInfo(kind="colour-matrix", colours=frozenset({"black"}))

PHOTO = {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
NAME = {"id": "name", "type": "text", "label": "Name", "max_length": 12, "fills": "name"}


def _custom(**overrides: Any) -> dict[str, Any]:
    return {
        "brief": "A woodcut badge of the {subject} with {name} on a ribbon.",
        "style_reference": "custom/western-badge.webp",
        "questions": [PHOTO, NAME],
        "proofs": [{"model": "nano-banana-2.1"}, {"model": "gpt-image-2"}],
        "proof_mockup": {"template": "flat-lay-01"},
        **overrides,
    }


def _listing(*, kind: str | None = "custom", custom: dict[str, Any] | None = None) -> Listing:
    document: dict[str, Any] = {
        "garment_profile": "comfort-colors-1717",
        "colors": ["black"],
        "brief": "",
        "media": [],
    }
    if kind is not None:
        document["kind"] = kind
    if custom is not None:
        document["custom"] = custom
    return Listing.model_validate(document)


@pytest.fixture
def reference(tmp_path: Path) -> Path:
    path = tmp_path / "western-badge.webp"
    path.write_bytes(b"not decoded by the check")
    return path


def _customisation(listing: Listing, *, style_reference: Path | None) -> list[Issue]:
    issues = check_listing(
        listing,
        CheckInputs(
            garment_profile=None,
            garment_profile_names=["comfort-colors-1717"],
            templates={"flat-lay-01": FLAT_LAY},
            style_reference=style_reference,
        ),
        design_paths={},
    )
    return [issue for issue in issues if issue.tab == "customisation"]


def test_a_complete_custom_listing_has_no_customisation_issues(reference: Path) -> None:
    assert _customisation(_listing(custom=_custom()), style_reference=reference) == []


def test_a_stock_listing_has_no_customisation_issues() -> None:
    assert _customisation(_listing(kind=None), style_reference=None) == []


def test_kind_custom_without_a_custom_block_is_an_issue() -> None:
    [issue] = _customisation(_listing(custom=None), style_reference=None)

    assert issue.severity == "block"
    assert "custom:" in issue.message


def test_a_custom_block_kept_on_a_stock_listing_is_not_an_issue(reference: Path) -> None:
    """Switching to One design file keeps the setup for switching back."""
    listing = _listing(kind="stock", custom=_custom(questions=[]))

    assert _customisation(listing, style_reference=reference) == []


def test_more_than_five_questions_is_an_issue(reference: Path) -> None:
    extra = [
        {"id": f"q{n}", "type": "text", "label": f"Line {n}", "fills": f"line_{n}"}
        for n in range(4)
    ]
    listing = _listing(custom=_custom(questions=[PHOTO, NAME, *extra]))

    [issue] = _customisation(listing, style_reference=reference)

    assert issue.where == "Customisation › Buyer questions"
    assert "6 questions" in issue.message


def test_a_second_photo_question_is_an_issue(reference: Path) -> None:
    second = {**PHOTO, "id": "photo_2", "fills": "second_pet"}
    listing = _listing(custom=_custom(questions=[PHOTO, NAME, second]))

    [issue] = _customisation(listing, style_reference=reference)

    assert issue.where == "Customisation › Buyer questions"
    assert "one photo" in issue.message


def test_a_question_longer_than_etsy_allows_is_an_issue(reference: Path) -> None:
    notes = {
        "id": "notes",
        "type": "text",
        "label": "Anything we should keep? Markings, eye color, a collar",
        "fills": "notes",
    }
    listing = _listing(custom=_custom(questions=[PHOTO, NAME, notes]))

    [issue] = _customisation(listing, style_reference=reference)

    assert issue.where == "Customisation › Buyer questions"
    assert "Question 3" in issue.message
    assert "54 characters" in issue.message
    assert "45" in issue.message


def test_a_question_of_exactly_45_characters_is_not_an_issue(reference: Path) -> None:
    notes = {"id": "notes", "type": "text", "label": "x" * 45, "fills": "notes"}
    listing = _listing(custom=_custom(questions=[PHOTO, NAME, notes]))

    assert _customisation(listing, style_reference=reference) == []


def test_a_brief_placeholder_no_question_fills_is_an_issue(reference: Path) -> None:
    listing = _listing(custom=_custom(brief="A badge of the {subject} under a {banner}."))

    [issue] = _customisation(listing, style_reference=reference)

    assert issue.where == "Customisation › Style brief"
    assert "{banner}" in issue.message


def test_a_missing_style_reference_file_is_an_issue(tmp_path: Path) -> None:
    [issue] = _customisation(_listing(custom=_custom()), style_reference=tmp_path / "gone.webp")

    assert issue.where == "Customisation › Style reference"
    assert "custom/western-badge.webp" in issue.message


def test_a_style_reference_that_does_not_resolve_is_an_issue() -> None:
    [issue] = _customisation(_listing(custom=_custom()), style_reference=None)

    assert issue.where == "Customisation › Style reference"


def test_a_proof_mockup_template_that_does_not_exist_is_an_issue(reference: Path) -> None:
    listing = _listing(custom=_custom(proof_mockup={"template": "studio-07"}))

    [issue] = _customisation(listing, style_reference=reference)

    assert issue.where == "Customisation › Proof mockup"
    assert "studio-07" in issue.message


def test_an_unknown_proof_model_is_an_issue(reference: Path) -> None:
    listing = _listing(custom=_custom(proofs=[{"model": "nano-banana-2.1"}, {"model": "dall-e"}]))

    [issue] = _customisation(listing, style_reference=reference)

    assert issue.where == "Customisation › Proofs per order"
    assert "dall-e" in issue.message


@pytest.mark.parametrize("count", [0, 5])
def test_proofs_outside_one_to_four_is_an_issue(reference: Path, count: int) -> None:
    listing = _listing(custom=_custom(proofs=[{"model": "gpt-image-2"}] * count))

    [issue] = _customisation(listing, style_reference=reference)

    assert issue.where == "Customisation › Proofs per order"
    assert f"{count} proofs" in issue.message
