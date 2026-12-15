"""How the image editor looks where only a browser shows it: what fits, lines up and stays whole."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from tests.support.builders import offline_context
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
