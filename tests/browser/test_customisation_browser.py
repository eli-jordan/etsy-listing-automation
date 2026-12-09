"""The Customisation tab through the built SPA: **+ New listing**, then **Designed per
order** in the design switch, makes a custom listing, and its questions and proofs land in
`listing.yaml`. The `capture` journey only writes review screenshots at 1280x800
(`CUSTOM_ORDERS_SCREENSHOT_DIR`), so it is opt-in: `uv run pytest -m capture` runs it."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.orders import (
    BOARD,
    DESIGN_ASSETS,
    TEMPLATE,
    seed_custom_orders,
    use_folded_shirt_photos,
)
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


BRIEF = (
    "A vintage western woodcut badge of the {subject}, head and shoulders, wearing a tan "
    "cowboy hat and a red paisley bandana. Oval frame with a turquoise rope border and a "
    "horseshoe at the top, orange sunburst behind, desert mesas and saguaro cactus along "
    "the base. Bold dark linework with fine engraved hatching.\n\nIf {name} is given, it "
    "goes on a cream ribbon banner across the bottom in bold slab-serif capitals."
)


def _board_listing(workspace_root: Path) -> None:
    """The board's Western Pet Portrait Tee on the fixture listing: its questions, reference,
    brief and proof mockup, with the seeded orders behind its orders link."""
    use_folded_shirt_photos(workspace_root)
    seed_custom_orders(workspace_root, BOARD)
    folder = workspace_root / "listings" / FIXTURE_LISTING
    Image.open(DESIGN_ASSETS / "custom-orders" / "ref-western-notext.webp").save(
        folder / "style-reference.png"
    )
    edit_listing(
        workspace_root,
        custom={
            "brief": BRIEF,
            "style_reference": "./style-reference.png",
            "questions": [
                {
                    "id": "photo",
                    "type": "photo",
                    "label": "Upload a clear photo of your pet's face",
                    "required": True,
                    "fills": "subject",
                },
                {
                    "id": "name",
                    "type": "text",
                    "label": "Name on the shirt (optional, up to 12 letters)",
                    "max_length": 12,
                    "fills": "name",
                },
            ],
            "proofs": [{"model": "nano-banana-2.1"}, {"model": "gpt-image-2"}],
            "proof_mockup": {"template": TEMPLATE},
        },
    )


@pytest.mark.capture
def test_capture_customisation_tab_and_listings(
    browser_type, calibrator_server: str, workspace_root: Path, tmp_path: Path
) -> None:
    _board_listing(workspace_root)
    destination = Path(os.environ.get("CUSTOM_ORDERS_SCREENSHOT_DIR", str(tmp_path / "shots")))
    destination.mkdir(parents=True, exist_ok=True)
    context = browser_type.new_context(viewport={"width": 1280, "height": 800})
    page = context.new_page()

    page.goto(f"{calibrator_server}/listings")
    page.locator(".cls-orders").wait_for()
    page.wait_for_function("[...document.images].every((image) => image.complete)")
    page.screenshot(path=str(destination / "listings.png"))

    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.locator(".tabs .line-tab", has_text="Customisation").click()
    page.get_by_label("Style", exact=True).get_by_role("img", name="Style reference").wait_for()
    page.wait_for_function("[...document.images].every((image) => image.complete)")
    page.screenshot(path=str(destination / "customisation-tab.png"))
    # Outputs sit below the fold at 1280x800: proofs per order and the proof mockup's row.
    page.locator(".lse-mock-sum__img").wait_for()
    page.wait_for_function("[...document.images].every((image) => image.complete)")
    page.screenshot(path=str(destination / "customisation-tab-full.png"), full_page=True)
    context.close()
