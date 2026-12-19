"""The listing editor's design switch through the built SPA: *One design file* / *Designed per
order* over the design section of every listing, the Customisation tab coming and going with
it, the dialog that keeps the setup when it goes off, the switch locked once the listing
deployed as its kind, and the Variants preview printing a sample's proof."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from urllib.parse import unquote

import pytest
from PIL import Image

from etsy_listings.core.engine.stages.printify_product import PRODUCT_ID_KEY

from tests.support.browser import (
    editor_tab,
    listing_yaml,
    open_listing,
    origin,
    wait_for_decoded,
    wait_for_listing,
)
from tests.support.builders import FIXTURE_LISTING, a_lock, edit_listing
from tests.support.mobile import assert_mobile_page_fits
from tests.support.orders import DESIGN_ASSETS
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser

PETS = DESIGN_ASSETS / "custom-orders"
CUSTOM: dict[str, Any] = {
    "brief": "A vintage western woodcut badge of the {subject}.",
    "style_reference": "./style-reference.png",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"},
        {"id": "name", "type": "text", "label": "Name", "max_length": 12, "fills": "name"},
    ],
    "proofs": [{"model": "nano-banana-2.1"}, {"model": "gpt-image-2"}],
}
SAMPLES = [
    ("s1", "Frenchie, no name", "french-bulldog"),
    ("s2", "Golden, BISCUIT", "golden-retriever"),
    ("s3", "Calico, SIR WAFFLES", "calico-cat-waffles"),
]
MADE_AT = "2026-12-01T10:00:00Z"


def _listing_dir(root: Path) -> Path:
    return root / "listings" / FIXTURE_LISTING


def _make_custom(root: Path) -> None:
    Image.open(PETS / "ref-western-notext.webp").save(_listing_dir(root) / "style-reference.png")
    edit_listing(root, kind="custom", custom=CUSTOM)


def _proof_art(pet: str, model: str) -> Path:
    nb = PETS / f"design-western-nb-{pet}-v2.webp"
    return (
        nb
        if model == "nano-banana-2.1" and nb.exists()
        else PETS / f"design-western-gpt-{pet}.webp"
    )


def _seed_samples(root: Path) -> None:
    """Three samples, each with a Nano Banana proof (``v1``) and a GPT Image one (``v2``)."""
    for sample, label, pet in SAMPLES:
        folder = _listing_dir(root) / "samples" / sample
        (folder / "proofs").mkdir(parents=True)
        proofs = []
        for number, model in enumerate(("nano-banana-2.1", "gpt-image-2"), start=1):
            Image.open(_proof_art(pet, model)).save(folder / "proofs" / f"v{number}.png")
            proofs.append({"id": f"v{number}", "model": model, "made_at": MADE_AT})
        record = {"id": sample, "label": label, "proofs": proofs, "saved_at": MADE_AT}
        (folder / "sample.json").write_bytes(json.dumps(record).encode())


def _switch(page):
    return page.get_by_role("radiogroup", name="Where the design comes from")


def _stage(page):
    return page.locator(".variants-preview .preview-stage img")


def _open(page) -> None:
    open_listing(page)
    _switch(page).wait_for()


def test_designed_per_order_swaps_the_picker_for_the_setup_and_adds_the_tab(
    page, workspace_root: Path
) -> None:
    _open(page)
    assert editor_tab(page, "Customisation").count() == 0
    assert page.locator(".design-select").is_visible()

    _switch(page).get_by_role("radio", name="Designed per order").click()

    written = wait_for_listing(page, workspace_root, lambda d: d.get("kind") == "custom")
    assert [p["model"] for p in written["custom"]["proofs"]] == ["nano-banana-2.1", "gpt-image-2"]
    assert page.locator(".design-select").count() == 0
    card = page.locator(".design-source__summary")
    assert "No buyer questions" in card.inner_text()
    card.get_by_role("button", name="Set up in Customisation").click()
    assert editor_tab(page, "Customisation").get_attribute("aria-selected") == "true"
    assert page.get_by_role("region", name="Buyer questions").is_visible()


def test_a_listing_deployed_as_its_kind_cannot_switch(page, workspace_root: Path) -> None:
    a_lock(remote={PRODUCT_ID_KEY: "p-1"}).write(_listing_dir(workspace_root) / "state.lock.json")
    _open(page)

    custom = _switch(page).get_by_role("radio", name="Designed per order")
    assert custom.is_disabled()
    assert "Make a new listing to design per order" in (custom.get_attribute("title") or "")


def test_the_stage_prints_the_newest_sample_proof_and_one_design_file_keeps_the_setup(
    page, workspace_root: Path
) -> None:
    _make_custom(workspace_root)
    _seed_samples(workspace_root)
    _open(page)
    stage = _stage(page)
    page.wait_for_function(
        "(document.querySelector('.variants-preview .preview-stage img')?.src ?? '')"
        ".includes('samples')"
    )

    shown = unquote(stage.get_attribute("src") or "")
    assert "listings/take-a-hike/samples/s1/proofs/v1.png" in shown
    assert "colour=black" in shown
    assert page.get_by_text("Preview with").count() == 0
    assert page.get_by_role("radiogroup", name="Sample").count() == 0
    wait_for_decoded(page, ".variants-preview .preview-stage img")

    page.get_by_role("button", name="Preview ivory").click()
    assert "colour=ivory" in (_stage(page).get_attribute("src") or "")
    assert "samples/s1/proofs/v1.png" in unquote(_stage(page).get_attribute("src") or "")
    assert "kind: custom" not in str(listing_yaml(workspace_root).get("design"))

    # Going back to one design file asks first, and keeps the setup and the samples.
    assert editor_tab(page, "Customisation").is_visible()
    page.locator(".design-source__summary", has_text="3 samples").wait_for()

    _switch(page).get_by_role("radio", name="One design file").click()
    dialog = page.get_by_role("dialog", name="Print one design file instead?")
    assert "the 2 buyer questions and the 3 samples" in dialog.inner_text()
    dialog.get_by_role("button", name="Cancel").click()
    assert dialog.count() == 0
    assert listing_yaml(workspace_root)["kind"] == "custom"

    _switch(page).get_by_role("radio", name="One design file").click()
    dialog.get_by_role("button", name="Use one design file").click()

    written = wait_for_listing(page, workspace_root, lambda d: d.get("kind") == "stock")
    assert written["custom"] == CUSTOM
    assert (_listing_dir(workspace_root) / "samples" / "s2" / "proofs" / "v2.png").is_file()
    assert editor_tab(page, "Customisation").count() == 0
    assert page.locator(".design-select").is_visible()


def test_with_no_samples_the_stage_shows_where_the_design_prints(
    page, workspace_root: Path
) -> None:
    _make_custom(workspace_root)
    open_listing(page)

    stage = _stage(page)
    stage.wait_for()
    assert "/api/mockup-preview/print-area?" in (stage.get_attribute("src") or "")
    wait_for_decoded(page, ".variants-preview .preview-stage img")
    assert page.get_by_text("Preview with").count() == 0
    assert page.get_by_role("button", name="Add sample").count() == 0


def test_a_new_listing_from_the_dashboard_can_design_per_order(page, workspace_root: Path) -> None:
    page.goto(f"{origin(page)}/")
    page.get_by_role("button", name="New listing").first.click()
    _switch(page).get_by_role("radio", name="Designed per order").click()
    assert editor_tab(page, "Customisation").is_visible()

    page.get_by_label("Listing name").fill("pet-portrait-tee")
    page.get_by_label("Listing name").press("Enter")
    page.wait_for_url("**/listings/pet-portrait-tee")
    written = read_workspace_yaml(workspace_root / "listings" / "pet-portrait-tee" / "listing.yaml")
    assert written["kind"] == "custom"
    assert len(written["custom"]["proofs"]) == 2


def test_the_switch_card_and_samples_fit_a_phone(phone_page, workspace_root: Path) -> None:
    _make_custom(workspace_root)
    _seed_samples(workspace_root)
    page = phone_page
    # On a phone the switch is the Design section's, and the stage the Variants slideshow's.
    open_listing(page, tab="Variants")
    slide = "[aria-roledescription='slide'] .preview-stage img"
    page.wait_for_function(f"(document.querySelector({slide!r})?.src ?? '').includes('samples')")
    stage = page.locator(slide)
    assert "samples/s1/proofs/v1.png" in unquote(stage.get_attribute("src") or "")
    assert_mobile_page_fits(page)

    page.goto(f"{origin(page)}/listings/{FIXTURE_LISTING}/design")
    _switch(page).wait_for()
    assert_mobile_page_fits(page)
    card = page.locator(".design-source__summary")
    assert card.get_by_role("button", name="Edit in Customisation").is_visible()

    _switch(page).get_by_role("radio", name="One design file").click()
    dialog = page.get_by_role("dialog", name="Print one design file instead?")
    dialog.get_by_role("button", name="Use one design file").click()
    wait_for_listing(page, workspace_root, lambda d: d.get("kind") == "stock")
    page.get_by_role("button", name="Back to Listing", exact=True).click()
    sections = page.get_by_role("list", name="Sections")
    sections.wait_for(state="visible")
    assert sections.get_by_text("Customisation", exact=True).count() == 0
