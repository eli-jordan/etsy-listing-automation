"""The listing editor's design switch through the built SPA: *One design file* / *Designed per
order* over the design section of every listing, the Customisation tab coming and going with
it, the dialog that keeps the setup when it goes off, the switch locked once the listing
deployed as its kind, and the Variants preview printing a sample's proof. The `capture`
journey only writes review screenshots at 1280x800 and on a phone, as `design-switch-*.png`
in `CUSTOM_ORDERS_SCREENSHOT_DIR`, so it is opt-in: `uv run pytest -m capture`."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any
from urllib.parse import unquote

import pytest
from PIL import Image

from etsy_listings.core.engine.stages.printify_product import PRODUCT_ID_KEY

from tests.support.builders import FIXTURE_LISTING, a_lock, edit_listing
from tests.support.mobile import PHONE_CONTEXT, assert_mobile_page_fits
from tests.support.orders import DESIGN_ASSETS, use_folded_shirt_photos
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


def _written(root: Path) -> dict[str, Any]:
    document: dict[str, Any] = read_workspace_yaml(_listing_dir(root) / "listing.yaml")
    return document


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


def _wait_for(page, root: Path, done) -> dict[str, Any]:
    """Autosave waits out its debounce, so the file, not the page, says when an edit landed."""
    document: dict[str, Any] = {}
    for _ in range(100):
        document = _written(root)
        if done(document):
            return document
        page.wait_for_timeout(100)
    raise AssertionError(f"listing.yaml never got there: {document}")


def _switch(page):
    return page.get_by_role("radiogroup", name="Where the design comes from")


def _tab(page, label: str):
    return page.locator(".tabs .seg-opt", has_text=label)


def _stage(page):
    return page.locator(".variants-preview .preview-stage img")


def _open(page, server: str) -> None:
    page.goto(f"{server}/listings/{FIXTURE_LISTING}")
    _switch(page).wait_for()


def test_designed_per_order_swaps_the_picker_for_the_setup_and_adds_the_tab(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    _open(page, calibrator_server)
    assert _tab(page, "Customisation").count() == 0
    assert page.locator(".design-select").is_visible()

    _switch(page).get_by_role("radio", name="Designed per order").click()

    written = _wait_for(page, workspace_root, lambda d: d.get("kind") == "custom")
    assert [p["model"] for p in written["custom"]["proofs"]] == ["nano-banana-2.1", "gpt-image-2"]
    assert page.locator(".design-select").count() == 0
    card = page.locator(".design-source__summary")
    assert "No buyer questions" in card.inner_text()
    card.get_by_role("button", name="Set up in Customisation").click()
    assert "seg-opt--on" in (_tab(page, "Customisation").get_attribute("class") or "")
    assert page.get_by_role("region", name="Buyer questions").is_visible()


def test_one_design_file_asks_first_and_keeps_the_setup(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    _make_custom(workspace_root)
    _seed_samples(workspace_root)
    _open(page, calibrator_server)
    assert _tab(page, "Customisation").is_visible()
    page.locator(".design-source__summary", has_text="3 samples").wait_for()

    _switch(page).get_by_role("radio", name="One design file").click()
    dialog = page.get_by_role("dialog", name="Print one design file instead?")
    assert "the 2 buyer questions and the 3 samples" in dialog.inner_text()
    dialog.get_by_role("button", name="Cancel").click()
    assert dialog.count() == 0
    assert _written(workspace_root)["kind"] == "custom"

    _switch(page).get_by_role("radio", name="One design file").click()
    dialog.get_by_role("button", name="Use one design file").click()

    written = _wait_for(page, workspace_root, lambda d: d.get("kind") == "stock")
    assert written["custom"] == CUSTOM
    assert (_listing_dir(workspace_root) / "samples" / "s2" / "proofs" / "v2.png").is_file()
    assert _tab(page, "Customisation").count() == 0
    assert page.locator(".design-select").is_visible()


def test_a_listing_deployed_as_its_kind_cannot_switch(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    a_lock(remote={PRODUCT_ID_KEY: "p-1"}).write(_listing_dir(workspace_root) / "state.lock.json")
    _open(page, calibrator_server)

    custom = _switch(page).get_by_role("radio", name="Designed per order")
    assert custom.is_disabled()
    reason = page.locator(".design-source__hint")
    assert "Make a new listing to design per order" in reason.inner_text()
    assert "Make a new listing" in (custom.get_attribute("title") or "")


def test_preview_with_picks_the_sample_and_the_proof_the_stage_prints(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    _make_custom(workspace_root)
    _seed_samples(workspace_root)
    _open(page, calibrator_server)
    samples = page.get_by_role("radiogroup", name="Sample")
    samples.get_by_role("radio").first.wait_for()

    first = unquote(_stage(page).get_attribute("src") or "")
    assert "listings/take-a-hike/samples/s1/proofs/v1.png" in first

    samples.get_by_role("radio", name="Golden, BISCUIT").click()
    page.get_by_role("radiogroup", name="Proof").get_by_role("radio", name="GPT Image 2").click()
    shown = unquote(_stage(page).get_attribute("src") or "")
    assert "samples/s2/proofs/v2.png" in shown
    assert "colour=black" in shown
    page.wait_for_function(
        "document.querySelector('.variants-preview .preview-stage img').naturalWidth > 0"
    )

    page.get_by_role("button", name="Preview ivory").click()
    assert "colour=ivory" in (_stage(page).get_attribute("src") or "")
    assert "samples/s2/proofs/v2.png" in unquote(_stage(page).get_attribute("src") or "")
    assert "kind: custom" not in str(_written(workspace_root).get("design"))


def test_with_no_samples_the_stage_shows_where_the_design_prints(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    _make_custom(workspace_root)
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")

    stage = _stage(page)
    stage.wait_for()
    assert "/api/mockup-preview/print-area?" in (stage.get_attribute("src") or "")
    page.wait_for_function(
        "document.querySelector('.variants-preview .preview-stage img').naturalWidth > 0"
    )
    assert page.get_by_role("radiogroup", name="Sample").get_by_role("radio").count() == 0

    page.get_by_role("button", name="Add sample").click()
    assert "seg-opt--on" in (_tab(page, "Customisation").get_attribute("class") or "")
    assert page.get_by_role("button", name="Save sample").is_visible()


def test_a_new_listing_from_the_dashboard_can_design_per_order(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    page.goto(f"{calibrator_server}/")
    page.get_by_role("button", name="New listing").first.click()
    _switch(page).get_by_role("radio", name="Designed per order").click()
    assert _tab(page, "Customisation").is_visible()

    page.get_by_label("Listing name").fill("pet-portrait-tee")
    page.get_by_label("Listing name").press("Enter")
    page.wait_for_url("**/listings/pet-portrait-tee")
    written = read_workspace_yaml(workspace_root / "listings" / "pet-portrait-tee" / "listing.yaml")
    assert written["kind"] == "custom"
    assert len(written["custom"]["proofs"]) == 2


def test_the_switch_card_and_samples_fit_a_phone(
    phone_page, calibrator_server: str, workspace_root: Path
) -> None:
    _make_custom(workspace_root)
    _seed_samples(workspace_root)
    page = phone_page
    _open(page, calibrator_server)

    assert_mobile_page_fits(page)
    card = page.locator(".design-source__summary")
    assert card.get_by_role("button", name="Edit in Customisation").is_visible()
    samples = page.get_by_role("radiogroup", name="Sample")
    samples.scroll_into_view_if_needed()
    samples.get_by_role("radio", name="Calico, SIR WAFFLES").click()
    assert "samples/s3/proofs/v1.png" in unquote(_stage(page).get_attribute("src") or "")
    assert_mobile_page_fits(page)

    _switch(page).get_by_role("radio", name="One design file").click()
    dialog = page.get_by_role("dialog", name="Print one design file instead?")
    dialog.get_by_role("button", name="Use one design file").click()
    _wait_for(page, workspace_root, lambda d: d.get("kind") == "stock")
    assert _tab(page, "Customisation").count() == 0


def _folded_listing(root: Path) -> None:
    """The fixture listing on the board's folded shirts, crimson first, for review shots."""
    use_folded_shirt_photos(root)
    profile = root / "garment-profiles" / "comfort-colors-1717.yaml"
    text = profile.read_text(encoding="utf-8").replace(
        "  moss: dark\n", "  moss: dark\n  crimson: dark\n  white: light\n"
    )
    profile.write_bytes(text.encode())
    edit_listing(root, colors=["crimson", "ivory", "white"], media=[])


@pytest.mark.capture
def test_capture_custom_design_switch(
    browser_type, calibrator_server: str, workspace_root: Path, tmp_path: Path
) -> None:
    destination = Path(os.environ.get("CUSTOM_ORDERS_SCREENSHOT_DIR", str(tmp_path / "shots")))
    destination.mkdir(parents=True, exist_ok=True)
    loaded = "[...document.images].every((image) => image.complete && image.naturalWidth > 0)"
    _folded_listing(workspace_root)

    context = browser_type.new_context(viewport={"width": 1280, "height": 800})
    page = context.new_page()
    page.goto(f"{calibrator_server}/listings/new")
    page.locator(".tabs").wait_for()
    page.wait_for_timeout(500)
    page.screenshot(path=str(destination / "design-switch-new-listing.png"))

    _make_custom(workspace_root)
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.locator(".tabs").wait_for()
    page.wait_for_function(loaded)
    page.screenshot(path=str(destination / "design-switch-custom-no-samples.png"))
    page.locator(".variants-preview").screenshot(
        path=str(destination / "design-switch-no-samples-stage.png")
    )

    _seed_samples(workspace_root)
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.get_by_role("radio", name="Golden, BISCUIT").click()
    page.get_by_role("radio", name="GPT Image 2").click()
    page.wait_for_function(loaded)
    page.screenshot(
        path=str(destination / "design-switch-custom-sample-preview.png"), full_page=True
    )

    page.get_by_role("radio", name="One design file").click()
    page.get_by_role("dialog").wait_for()
    page.screenshot(path=str(destination / "design-switch-turn-off-dialog.png"))
    page.get_by_role("button", name="Cancel").click()

    a_lock(remote={PRODUCT_ID_KEY: "p-1"}).write(_listing_dir(workspace_root) / "state.lock.json")
    edit_listing(workspace_root, kind="stock")
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.locator(".design-source").screenshot(path=str(destination / "design-switch-locked.png"))
    context.close()

    (_listing_dir(workspace_root) / "state.lock.json").unlink()
    edit_listing(workspace_root, kind="custom")
    phone = browser_type.new_context(**PHONE_CONTEXT)
    page = phone.new_page()
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.locator(".tabs").wait_for()
    page.wait_for_function(loaded)
    page.screenshot(path=str(destination / "design-switch-phone-switch-and-card.png"))
    page.locator(".preview-with").evaluate("(e) => e.scrollIntoView({ block: 'end' })")
    page.wait_for_function(loaded)
    page.screenshot(path=str(destination / "design-switch-phone-preview-with.png"))
    phone.close()
