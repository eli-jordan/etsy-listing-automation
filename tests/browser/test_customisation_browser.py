"""The Customisation tab through the built SPA: **+ New listing**, then **Designed per
order** in the design switch, makes a custom listing, and its questions and proofs land in
`listing.yaml`."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from tests.support.browser import editor_tab, origin, wait_for_listing

pytestmark = pytest.mark.browser

LISTING = "pet-portrait-tee"


def _wait_for_custom(page, workspace_root: Path, done) -> dict[str, Any]:
    """`listing.yaml`'s `custom:` block once it passes ``done``."""
    listing = wait_for_listing(
        page, workspace_root, lambda listing: done(listing.get("custom") or {}), LISTING
    )
    custom: dict[str, Any] = listing["custom"]
    return custom


def test_a_custom_listing_from_the_switch_saves_its_questions_and_proofs(
    page, workspace_root: Path
) -> None:
    page.goto(f"{origin(page)}/listings")
    page.get_by_role("button", name="+ New listing").click()

    page.get_by_label("Listing name").fill("pet-portrait-tee")
    page.get_by_label("Listing name").press("Enter")
    page.wait_for_url("**/listings/pet-portrait-tee")
    switch = page.get_by_role("radiogroup", name="Where the design comes from")
    switch.get_by_role("radio", name="Designed per order").click()
    listing = wait_for_listing(
        page,
        workspace_root,
        lambda listing: bool((listing.get("custom") or {}).get("proofs")),
        LISTING,
    )
    assert listing["kind"] == "custom"

    editor_tab(page, "Customisation").click()
    page.get_by_role("button", name="Add question").click()
    page.get_by_label("Question the buyer sees").fill("Upload a clear photo of your pet")
    page.get_by_label("Fills").fill("subject")
    page.get_by_role("button", name="Save question").click()
    page.get_by_role("button", name="Add proof").click()

    custom = _wait_for_custom(
        page,
        workspace_root,
        lambda block: len(block.get("questions", [])) == 1 and len(block.get("proofs", [])) == 3,
    )
    assert custom["questions"][0]["type"] == "photo"
    assert custom["questions"][0]["fills"] == "subject"
    assert [proof["model"] for proof in custom["proofs"]] == [
        "nano-banana-2.1",
        "gpt-image-2",
        "nano-banana-2.1",
    ]
