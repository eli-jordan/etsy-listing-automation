"""The Customisation tab through the built SPA: **+ New listing**, then **Designed per
order** in the design switch, makes a custom listing, and its questions and proofs land in
`listing.yaml`."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser


def _custom_block(workspace_root: Path, name: str) -> dict[str, Any]:
    path = workspace_root / "listings" / name / "listing.yaml"
    if not path.is_file():
        return {}
    block: dict[str, Any] = read_workspace_yaml(path).get("custom") or {}
    return block


def _wait_for_custom(page, workspace_root: Path, name: str, done) -> dict[str, Any]:
    """Poll `listing.yaml` until its `custom:` block passes ``done``: autosave waits out its
    debounce before it writes, so the file, not the page, says when an edit landed."""
    block: dict[str, Any] = {}
    for _ in range(100):
        block = _custom_block(workspace_root, name)
        if done(block):
            return block
        page.wait_for_timeout(100)
    raise AssertionError(f"{name}/listing.yaml never got there: {block}")


def test_a_custom_listing_from_the_switch_saves_its_questions_and_proofs(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    page.goto(f"{calibrator_server}/listings")
    page.get_by_role("button", name="+ New listing").click()

    page.get_by_label("Listing name").fill("pet-portrait-tee")
    page.get_by_label("Listing name").press("Enter")
    page.wait_for_url("**/listings/pet-portrait-tee")
    switch = page.get_by_role("radiogroup", name="Where the design comes from")
    switch.get_by_role("radio", name="Designed per order").click()
    _wait_for_custom(
        page, workspace_root, "pet-portrait-tee", lambda block: bool(block.get("proofs"))
    )
    listing = workspace_root / "listings" / "pet-portrait-tee" / "listing.yaml"
    assert read_workspace_yaml(listing)["kind"] == "custom"

    page.locator(".tabs .line-tab", has_text="Customisation").click()
    page.get_by_role("button", name="Add question").click()
    page.get_by_label("Question the buyer sees").fill("Upload a clear photo of your pet")
    page.get_by_label("Fills").fill("subject")
    page.get_by_role("button", name="Save question").click()
    page.get_by_role("button", name="Add proof").click()

    custom = _wait_for_custom(
        page,
        workspace_root,
        "pet-portrait-tee",
        lambda block: len(block.get("questions", [])) == 1 and len(block.get("proofs", [])) == 3,
    )
    assert custom["questions"][0]["type"] == "photo"
    assert custom["questions"][0]["fills"] == "subject"
    assert [proof["model"] for proof in custom["proofs"]] == [
        "nano-banana-2.1",
        "gpt-image-2",
        "nano-banana-2.1",
    ]
