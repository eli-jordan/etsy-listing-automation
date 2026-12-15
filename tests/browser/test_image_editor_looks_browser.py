"""How the image editor looks where only a browser shows it: what fits, lines up and stays whole."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from tests.support.browser import listing_yaml, origin
from tests.support.builders import FIXTURE_LISTING, edit_listing, offline_context, write_sample
from tests.support.layer_editor import LABEL, add_layers, image_tile, open_images

pytestmark = [pytest.mark.browser, pytest.mark.usefixtures("editor_fonts")]

BADGE = {"name": "Round badge", "size": [160, 160], "variables": {}, "elements": []}
PICTURE = {"id": "photo", "type": "image", "src": "common-media/tall.png", "x": 240, "y": 400,
           "width": 100, "height": 100}  # fmt: skip
TEXT = {"id": "el_text", "type": "text", "text": "Hello", "x": 240, "y": 150, "width": 300,
        "fontSize": 48}  # fmt: skip
FIELDS = {
    "plain": {"label": "Plain", "kind": "text", "value": "Dog people"},
    "chipped": {"label": "Chipped", "kind": "text", "value": "For {listing.field.plain} only"},
}
LEAD = "A first paragraph that runs on well past the edge of any list it is shown in."
ETSY = {"title": "Custom dog shirt", "description": {"lead": LEAD}, "tags": []}


@pytest.fixture
def app_options() -> dict[str, Any]:
    return {"context_factory": offline_context}


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    add_layers(workspace_root, BADGE, [PICTURE, TEXT], fields=FIELDS, etsy=ETSY)
    common = workspace_root / "common-media"
    common.mkdir()
    Image.new("RGB", (60, 200), "#2f8577").save(common / "tall.png")
    return workspace_root


def _editor(page, width: int = 1440) -> Any:
    page.set_viewport_size({"width": width, "height": 900})
    open_images(page)
    tile = image_tile(page)
    tile.hover()
    tile.get_by_role("button", name=f"Edit {LABEL}").click()
    dialog = page.get_by_role("dialog", name="Image editor")
    dialog.locator(".layer-canvas[data-ready='true']").wait_for(state="attached")
    dialog.evaluate("el => Promise.all(el.getAnimations().map(a => a.finished))")
    return dialog


def _height(target) -> float:
    height: float = target.bounding_box()["height"]
    return height


def test_the_new_field_menu_floats_over_the_cards_and_escape_closes_it_alone(page) -> None:
    dialog = _editor(page)
    card = dialog.get_by_role("group", name="Plain")
    before = card.bounding_box()
    dialog.get_by_role("button", name="+ Add", exact=True).click()
    menu = page.get_by_role("menu", name="New field")
    menu.wait_for()

    assert card.bounding_box() == before
    page.keyboard.press("Escape")
    menu.wait_for(state="hidden")
    assert dialog.is_visible()


def test_on_a_phone_the_new_variable_menu_is_a_sheet_that_fits(phone_page) -> None:
    page = phone_page
    page.goto(f"{origin(page)}/graphic-components/round-badge")
    editor = page.get_by_role("dialog", name="Component editor")
    editor.get_by_role("button", name="+ Add", exact=True).tap()
    sheet = page.get_by_role("dialog", name="New variable")
    sheet.locator(".phone-sheet__box").evaluate(
        "el => Promise.all(el.getAnimations().map(a => a.finished))"
    )

    boxes = [item.bounding_box() for item in sheet.get_by_role("menuitem").all()]
    assert len(boxes) == 6
    assert all(box["height"] >= 44 for box in boxes)
    assert boxes[0]["x"] >= 0
    assert boxes[0]["x"] + boxes[0]["width"] <= page.viewport_size["width"]
    assert boxes[-1]["y"] + boxes[-1]["height"] <= page.viewport_size["height"]
    sheet.get_by_role("menuitem", name="Colour").tap()
    sheet.wait_for(state="hidden")
    editor.get_by_role("group", name="Colour 1").wait_for(state="attached")


def test_the_picture_picker_shows_whole_pictures(page) -> None:
    dialog = _editor(page)
    dialog.get_by_role("button", name="tall", exact=True).click()
    dialog.get_by_role("button", name="Picture: tall.png").click()
    picker = page.get_by_role("dialog", name="Choose picture")
    picker.get_by_role("button", name="tall.png", exact=True).wait_for()
    picker.locator(".editor-stickers img").first.wait_for()

    fits = picker.locator("img").evaluate_all(
        "images => [...new Set(images.map(image => getComputedStyle(image).objectFit))]"
    )

    assert fits == ["contain"]


def test_a_reference_chip_sits_on_its_text_without_growing_the_box(page) -> None:
    dialog = _editor(page)
    plain = dialog.get_by_role("textbox", name="Plain value")
    chipped = dialog.get_by_role("textbox", name="Chipped value")
    chip = chipped.locator("[data-ref]")

    assert _height(chipped) == _height(plain)
    off_centre = chip.evaluate(
        """chip => {
            const text = document.createRange();
            text.selectNodeContents(chip.previousSibling);
            const [a, b] = [text.getBoundingClientRect(), chip.getBoundingClientRect()];
            return Math.abs(a.top + a.height / 2 - b.top - b.height / 2);
        }"""
    )
    assert off_centre <= 1


def test_a_long_value_is_shortened_beside_its_references_label(page) -> None:
    dialog = _editor(page)
    dialog.get_by_role("button", name="Use a reference for Plain value").click()
    option = page.get_by_role("option", name="Description lead")
    option.wait_for()

    label = option.get_by_text("Description lead", exact=True)
    value = option.get_by_text(LEAD)

    whole = label.evaluate("el => el.scrollWidth <= el.clientWidth")
    assert whole
    assert value.evaluate("el => el.scrollWidth > el.clientWidth")
    edge = label.bounding_box()
    assert edge["x"] + edge["width"] <= value.bounding_box()["x"]


@pytest.mark.parametrize("width", [1440, 1024])
def test_a_failed_save_keeps_the_title_bar_one_line_high(
    page, workspace_root: Path, width: int
) -> None:
    _make_custom(workspace_root)
    dialog = _editor(page, width)
    bar = dialog.get_by_role("heading", name="Custom dog shirt").first.locator("..")
    before = _height(bar)
    page.route(
        "**/api/listings/*/layers/*",
        lambda route: (
            route.fulfill(status=500, json={"detail": "The disk is full"})
            if route.request.method == "PUT"
            else route.fallback()
        ),
    )
    dialog.get_by_role("button", name="Hello", exact=True).click()
    dialog.get_by_role("button", name="Delete selection").click()
    error = bar.get_by_role("alert")
    error.filter(has_text="The disk is full").wait_for()
    assert _height(bar) == before
    page.go_back()
    error.filter(has_text="Leave again to discard them.").wait_for()

    assert _height(bar) == before
    assert error.evaluate("el => el.scrollWidth <= el.clientWidth")
    name = bar.get_by_title(f"{FIXTURE_LISTING} · flat-lay-01 · ivory")
    assert name.bounding_box()["width"] >= 40
    assert _side_by_side(bar)


def _make_custom(root: Path) -> None:
    """Custom listings have the fullest title bar: it holds the sample too."""
    write_sample(
        root, "s1", label="Frenchie", proofs={"v1": ("2026-12-01T10:00:00Z", (200, 40, 40))}
    )
    media = listing_yaml(root)["media"]
    for entry in media:
        entry["sample"] = {"id": "s1", "proof": "v1"}
    questions = [{"id": "name", "type": "text", "label": "Pet name", "fills": "name"}]
    custom = {
        "brief": "A badge of {name}.",
        "questions": questions,
        "proofs": [{"model": "gpt-image-2"}],
    }
    edit_listing(root, kind="custom", custom=custom, media=media)


def _side_by_side(bar) -> bool:
    """Nothing in the bar lies over its neighbour or runs out of it."""
    fits: bool = bar.evaluate(
        """bar => {
            const parts = [...bar.querySelectorAll("h2, [role=alert], button, select, [title]")]
                .map(part => part.getBoundingClientRect())
                .sort((a, b) => a.left - b.left);
            const edge = bar.getBoundingClientRect().right;
            return parts.every((part, i) => part.right <= (parts[i + 1]?.left ?? edge) + 0.5);
        }"""
    )
    return fits
