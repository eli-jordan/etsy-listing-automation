"""The image editor's canvas, selection panels and saved layers through the built SPA."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
import yaml
from PIL import Image

from tests.support.browser import LINE_END, eventually, listing_yaml
from tests.support.builders import (
    FIXTURE_LISTING,
    edit_listing,
    offline_context,
    write_design,
    write_sample,
)
from tests.support.layer_doubles import FILLED, answer
from tests.support.layer_editor import (
    ENTRY,
    LABEL,
    add_layers,
    image_tile,
    layer_file,
    open_images,
    saved_layers,
    write_layers,
)
from tests.support.workspace_files import read_workspace_yaml

pytestmark = [pytest.mark.browser, pytest.mark.usefixtures("editor_fonts")]

OLDER, NEWER = "2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z"
BADGE = {
    "name": "Round badge",
    "size": [160, 160],
    "variables": {"top": {"label": "Top line", "kind": "text", "default": "Made for"}},
    "elements": [
        {"id": "disc", "type": "shape", "shape": "ellipse", "x": 80, "y": 80,
         "width": 160, "height": 160, "fill": "#6d4ad8"},
        {"id": "top", "type": "text", "text": "{var.top}", "x": 80, "y": 80, "width": 140,
         "fontSize": 20, "fill": "#ffffff"},
    ],
}  # fmt: skip
COPY = {"id": "inst_1", "type": "component", "component": "round-badge", "x": 240, "y": 400}
TEXT = {"id": "el_text", "type": "text", "text": "Hello", "x": 240, "y": 150, "width": 300,
        "fontSize": 48, "fill": "#1d1a16"}  # fmt: skip


@pytest.fixture
def app_options() -> dict[str, Any]:
    return {"context_factory": offline_context}


@pytest.fixture
def page(page):
    page.set_viewport_size({"width": 1440, "height": 900})
    return page


def _by_id(root: Path, layer_id: str) -> dict[str, Any] | None:
    return next((layer for layer in saved_layers(root) if layer["id"] == layer_id), None)


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """The fixture listing whose ivory mockup holds a Round badge copy and a text."""
    add_layers(workspace_root, BADGE, [COPY, TEXT])
    return workspace_root


def _sample(root: Path, index: int) -> Any:
    return listing_yaml(root)["media"][index].get("sample")


def _base(dialog) -> str:
    """The scene the canvas draws its layers over."""
    return dialog.locator(".layer-canvas").get_attribute("data-base") or ""


def _tile_src(page, label: str = LABEL) -> str:
    return image_tile(page, label).get_by_role("img", name=label).get_attribute("src") or ""


def _edit_from_tile(page, label: str = LABEL):
    tile = image_tile(page, label)
    tile.hover()
    tile.get_by_role("button", name=f"Edit {label}").click()
    return _editor(page)


def _editor(page):
    dialog = page.get_by_role("dialog", name="Image editor")
    dialog.wait_for(state="visible")
    dialog.locator(".layer-canvas[data-ready='true']").wait_for(state="attached")
    dialog.evaluate("el => Promise.all(el.getAnimations().map(animation => animation.finished))")
    return dialog


def _switch(page, dialog, label: str) -> None:
    """To another image on the strip. The address changes before the image does."""
    frame = dialog.get_by_role("navigation", name="Images").get_by_role("button", name=label)
    frame.click()
    frame.and_(dialog.locator("[aria-current='page']")).wait_for()
    _editor(page)


def _screen(dialog, x: float, y: float) -> tuple[float, float]:
    """Where the scene's pixel (x, y) is on the page."""
    canvas = dialog.locator(".layer-canvas")
    view = canvas.evaluate(
        "el => ({scale: +el.dataset.scale, x: +el.dataset.x, y: +el.dataset.y, "
        "left: el.getBoundingClientRect().left, top: el.getBoundingClientRect().top})"
    )
    return view["left"] + view["x"] + x * view["scale"], view["top"] + view["y"] + y * view["scale"]


def _drag(page, start: tuple[float, float], end: tuple[float, float]) -> None:
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move((start[0] + end[0]) / 2, (start[1] + end[1]) / 2, steps=4)
    page.mouse.move(*end, steps=4)
    page.mouse.up()


def _handle(page, name: str) -> tuple[float, float]:
    """Where one of the selection's handles is on the page."""
    at = page.evaluate(
        """name => {
          const stage = window.Konva.stages.at(-1);
          const handle = stage.findOne("Transformer").findOne("." + name);
          const box = stage.container().getBoundingClientRect();
          const { x, y } = handle.getAbsolutePosition();
          return [box.left + x, box.top + y];
        }""",
        name,
    )
    return at[0], at[1]


def _rotate_handle(page) -> tuple[float, float]:
    return _handle(page, "rotater")


def test_the_tile_shows_its_layers_and_opens_the_editor(page, workspace_root: Path) -> None:
    open_images(page)
    tile = image_tile(page)
    assert "layers=1" in _tile_src(page)
    assert tile.get_by_title("2 layers").inner_text().strip() == "2"
    assert image_tile(page, "flat-lay-01 · black").get_by_title("2 layers").count() == 0

    dialog = _edit_from_tile(page)

    assert page.url.endswith(f"/listings/{FIXTURE_LISTING}/images/{ENTRY}")
    dialog.get_by_text(f"{FIXTURE_LISTING} · flat-lay-01 · ivory").wait_for()
    dialog.get_by_text("Prints the listing design").wait_for()
    dialog.get_by_role("button", name="Close").click()
    dialog.wait_for(state="hidden")
    assert page.url.endswith(f"/listings/{FIXTURE_LISTING}")
    page.locator(".reel").wait_for(state="visible")


@pytest.mark.layers_node
def test_listing_fields_are_saved_and_renamed_on_every_image(
    page, workspace_root: Path, real_layers
) -> None:
    second = _second_field_use(workspace_root)
    open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="+ Add", exact=True).click()
    panel.get_by_role("menuitem", name="Text", exact=True).click()
    panel.get_by_role("textbox", name="Text 1 value").fill("Dog people")
    eventually(
        page,
        lambda: (
            listing_yaml(workspace_root).get("fields", {}).get("field_1", {}).get("value")
            == "Dog people"
        ),
        "the field value",
    )
    panel.get_by_role("button", name="Hello", exact=True).click()
    panel.get_by_role("textbox", name="Content").fill("{listing.field.field_1}")
    eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("text") == "{listing.field.field_1}",
        "the field reference",
    )
    panel.get_by_role("button", name="Deselect layer").click()
    panel.get_by_role("textbox", name="Name of Text 1").fill("Gift line")
    panel.get_by_role("textbox", name="Name of Text 1").press("Enter")
    eventually(
        page,
        lambda: "gift_line" in listing_yaml(workspace_root).get("fields", {}),
        "the field rename",
    )
    assert (_by_id(workspace_root, "el_text") or {})["text"] == "{listing.field.gift_line}"
    assert "{listing.field.field_1}" not in str(saved_layers(workspace_root))
    assert "{listing.field.gift_line}" in str(read_workspace_yaml(second))
    dialog.get_by_text("Saved", exact=True).wait_for()
    dialog.locator(".layer-canvas[data-ready='true']").wait_for()
    panel.get_by_role("button", name="Gift line", exact=True).click()
    panel.get_by_text("Shows", exact=False).filter(has_text="Dog people").wait_for()
    panel.get_by_role("button", name="Deselect layer").click()
    _change_field_value(page, dialog, panel, workspace_root)
    panel.get_by_role("button", name="Remove Gift line").click()
    eventually(page, lambda: not listing_yaml(workspace_root).get("fields"), "the field removal")
    panel.get_by_label("Issues in gift line").wait_for()
    panel.get_by_role("button", name="gift line", exact=True).click()
    panel.get_by_role("alert").filter(has_text="gift line has no value").wait_for()
    panel.get_by_text("Shows nothing on this image").wait_for()
    dialog.get_by_text("Saved", exact=True).wait_for()
    dialog.locator(".layer-canvas[data-ready='true']").wait_for()
    dialog.get_by_role("button", name="Close").click()
    page.get_by_text("Image 3: gift line has no value", exact=False).wait_for()
    page.get_by_role("button", name="Deploy changes →", exact=True).click()
    review = page.get_by_role("dialog", name=FIXTURE_LISTING, exact=True)
    review.get_by_text("gift line has no value", exact=False).first.wait_for()
    page.get_by_role("heading", name="Deploy", exact=True).wait_for()
    apply = review.get_by_role("button", name="Apply 0 listings", exact=True)
    assert apply.is_disabled()
    assert page.get_by_text("Everything is up to date.", exact=True).count() == 0
    assert "Resolve the blocked listings, then plan again." in review.inner_text()
    apply.scroll_into_view_if_needed()


def _change_field_value(page, dialog, panel, root: Path) -> None:
    strip = dialog.get_by_role("navigation", name="Images")
    picture = strip.get_by_role("button", name=LABEL, exact=True).locator("img")
    before = picture.get_attribute("src")
    panel.get_by_role("textbox", name="Gift line value").fill("Cat people")
    eventually(
        page,
        lambda: listing_yaml(root)["fields"]["gift_line"]["value"] == "Cat people",
        "field-only edit",
    )
    eventually(page, lambda: picture.get_attribute("src") != before, "the field's new picture")


def _second_field_use(root: Path) -> Path:
    media = listing_yaml(root)["media"]
    entry = media[0]
    entry["layers"] = f"./layers/{entry['id']}.yaml"
    edit_listing(root, media=media)
    path = layer_file(root).with_name(f"{entry['id']}.yaml")
    layer = {**COPY, "values": {"top": "{listing.field.field_1}"}}
    path.write_bytes(yaml.safe_dump({"layers": [layer]}).encode())
    return path


@pytest.mark.layers_node
def test_a_text_reads_the_chosen_samples_answer(page, workspace_root: Path, real_layers) -> None:
    _name_sample(workspace_root)
    open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="Hello", exact=True).click()
    content = panel.get_by_role("textbox", name="Content")
    before = dialog.locator(".layer-canvas canvas").first.screenshot()
    content.fill("Hi ")
    content.press(LINE_END)
    content.press_sequentially("{Pet name")
    page.get_by_role(
        "option", name="Pet name listing.sample.answer.name Rocky", exact=True
    ).wait_for()
    labels = page.get_by_role("option").locator("> span")
    assert len({labels.nth(i).bounding_box()["x"] for i in range(labels.count())}) == 1
    content.press("Enter")
    eventually(
        page,
        lambda: (
            (_by_id(workspace_root, "el_text") or {}).get("text")
            == "Hi {listing.sample.answer.name}"
        ),
        "the sample binding",
    )
    panel.get_by_text("Shows", exact=False).filter(has_text="Hi Rocky").wait_for()
    assert dialog.locator(".layer-canvas canvas").first.screenshot() != before
    content.get_by_text("Pet name", exact=True).hover()
    page.get_by_role("tooltip").filter(has_text="Rocky").wait_for()
    assert "{" not in panel.locator("header").inner_text()
    panel.get_by_role("button", name="Deselect layer").click()
    assert "{" not in panel.get_by_role("list", name="Layers").inner_text()
    panel.get_by_role("button", name="Hi Pet name", exact=True).click()
    assert (content.text_content() or "").replace("\u200b", "").strip() == "Hi Pet name"
    content.fill("{listing.unknown}")
    panel.get_by_role("alert").filter(has_text="Unknown reference").wait_for()


def _name_sample(root: Path) -> None:
    folder = write_sample(root, "s1", label="Pug", proofs={"v1": (OLDER, (200, 40, 40))})
    record = json.loads((folder / "sample.json").read_text("utf-8"))
    record["answers"] = {"name": "Rocky"}
    (folder / "sample.json").write_bytes(json.dumps(record).encode())
    media = listing_yaml(root)["media"]
    media[2]["sample"] = {"id": "s1", "proof": "v1"}
    edit_listing(
        root,
        kind="custom",
        media=media,
        custom={
            "brief": "A portrait of {name}.",
            "questions": [{"id": "name", "type": "text", "label": "Pet name", "fills": "name"}],
            "proofs": [{"model": "gpt-image-2"}],
        },
    )


def test_the_preview_pane_opens_the_editor_and_the_strip_switches_image(
    page, workspace_root: Path
) -> None:
    open_images(page)
    image_tile(page).locator(".rtile__face").click()
    page.get_by_role("button", name="Edit image").click()
    dialog = _editor(page)

    dialog.get_by_role("button", name="flat-lay-01 · moss").click()

    eventually(page, lambda: page.url.endswith("/images/flat-lay-01-moss"), "the moss image")
    page.go_back()
    eventually(page, lambda: not page.url.endswith("/images/flat-lay-01-moss"), "back")
    assert "/images/" not in page.url


def test_move_resize_delete_and_undo_save_the_layer_file_and_change_the_tile(
    page, workspace_root: Path
) -> None:
    open_images(page)
    before = _tile_src(page)
    dialog = _edit_from_tile(page)

    # Move the text by dragging it.
    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 300, 200))
    eventually(page, lambda: (_by_id(workspace_root, "el_text") or {}).get("x", 240) > 280, "move")
    moved = _by_id(workspace_root, "el_text") or {}
    assert abs(moved["x"] - 300) <= 3
    assert abs(moved["y"] - 200) <= 3

    # Resize the copy by its bottom-right handle.
    page.mouse.click(*_screen(dialog, 240, 400))
    _drag(page, _screen(dialog, 320, 480), _screen(dialog, 360, 520))
    eventually(page, lambda: (_by_id(workspace_root, "inst_1") or {}).get("scale", 1) > 1.2, "size")

    # Delete the text, then undo.
    page.mouse.click(*_screen(dialog, 300, 200))
    page.keyboard.press("Delete")
    eventually(page, lambda: _by_id(workspace_root, "el_text") is None, "the delete")
    page.keyboard.press("Control+z")
    eventually(page, lambda: _by_id(workspace_root, "el_text") is not None, "the undo")
    dialog.get_by_text("Saved").wait_for()

    dialog.get_by_role("button", name="Close").click()
    dialog.wait_for(state="hidden")
    eventually(page, lambda: _tile_src(page) != before, "the tile's new picture")
    assert [layer["id"] for layer in saved_layers(workspace_root)] == ["inst_1", "el_text"]
    assert listing_yaml(workspace_root)["media"][2]["layers"] == f"./layers/{ENTRY}.yaml"


def test_a_save_over_a_changed_file_shows_the_conflict_and_loses_nothing(
    page, workspace_root: Path
) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    elsewhere = [COPY, {**TEXT, "text": "Changed elsewhere"}]
    write_layers(workspace_root, elsewhere)

    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 300, 200))

    dialog.get_by_text("changed somewhere else").wait_for()
    theirs = dialog.get_by_role("button", name="Use theirs").bounding_box()
    panel = dialog.get_by_role("complementary", name="Layer settings").bounding_box()
    assert theirs["x"] + theirs["width"] < panel["x"]
    assert saved_layers(workspace_root) == elsewhere
    dialog.get_by_role("button", name="Keep mine").click()
    eventually(page, lambda: (_by_id(workspace_root, "el_text") or {}).get("x") != 240, "mine")
    assert (_by_id(workspace_root, "el_text") or {})["text"] == "Hello"


def test_back_is_held_once_while_edits_cannot_be_saved(page, workspace_root: Path) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    before = saved_layers(workspace_root)
    page.route(
        "**/api/listings/*/layers/*",
        lambda route: (
            route.fulfill(status=500, json={"detail": "The disk is full"})
            if route.request.method == "PUT"
            else route.fallback()
        ),
    )
    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 300, 200))
    page.go_back()

    dialog.get_by_role("alert").filter(has_text="Leave again to discard them").wait_for()
    assert page.url.endswith(f"/images/{ENTRY}")

    page.go_back()
    dialog.wait_for(state="hidden")
    assert "/images/" not in page.url
    assert saved_layers(workspace_root) == before


def test_the_sample_select_changes_the_entrys_sample_and_the_picture(
    page, workspace_root: Path
) -> None:
    write_sample(workspace_root, "s1", label="Frenchie", proofs={"v1": (OLDER, (200, 40, 40))})
    write_sample(workspace_root, "s2", label="Golden", proofs={"v1": (NEWER, (40, 40, 200))})
    media = listing_yaml(workspace_root)["media"]
    for entry in media:
        entry["sample"] = {"id": "s1", "proof": "v1"}
    edit_listing(
        workspace_root,
        kind="custom",
        custom={
            "brief": "A woodcut badge of the {subject}.",
            "questions": [{"id": "photo", "type": "photo", "label": "Photo", "fills": "subject"}],
            "proofs": [{"model": "gpt-image-2"}],
        },
        media=media,
    )
    open_images(page)
    dialog = _edit_from_tile(page)
    base = _base(dialog)

    dialog.get_by_role("combobox", name="Sample").select_option("s2/v1")

    eventually(page, lambda: _sample(workspace_root, 2) == {"id": "s2", "proof": "v1"}, "sample")
    assert _sample(workspace_root, 1) == {"id": "s1", "proof": "v1"}
    eventually(page, lambda: _base(dialog) != base, "the picture")
    new_base = _base(dialog)
    assert parse_qs(urlparse(new_base).query)["entry"] == [ENTRY]
    assert saved_layers(workspace_root) == [COPY, TEXT]


def test_panel_values_and_text_settings_save_and_change_the_tile(
    page, workspace_root: Path
) -> None:
    open_images(page)
    before = _tile_src(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.wait_for(timeout=10_000)
    assert panel.bounding_box()["width"] == 352
    panel.get_by_role("button", name="Round badge", exact=True).click()
    panel.get_by_role("textbox", name="Top line").fill("Royal pet")
    eventually(
        page,
        lambda: (
            (_by_id(workspace_root, "inst_1") or {}).get("values", {}).get("top") == "Royal pet"
        ),
        "the component value",
    )
    panel.get_by_role("button", name="Reset Top line to default").click()
    eventually(
        page,
        lambda: "top" not in (_by_id(workspace_root, "inst_1") or {}).get("values", {}),
        "the default",
    )
    panel.get_by_role("textbox", name="Top line").fill("Royal pet")
    panel.get_by_role("button", name="Deselect layer").click()
    panel.get_by_role("button", name="Hello", exact=True).click()
    panel.get_by_role("textbox", name="Content").fill("Hello dogs")
    panel.get_by_role("textbox", name="Size", exact=True).fill("64")
    eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("fontSize") == 64,
        "the text settings",
    )
    dialog.get_by_role("button", name="Close", exact=True).click()
    dialog.wait_for(state="hidden")
    eventually(page, lambda: _tile_src(page) != before, "the tile picture")
    assert (_by_id(workspace_root, "el_text") or {})["text"] == "Hello dogs"


def test_layer_visibility_and_delete_menu_save_and_undo(page, workspace_root: Path) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.wait_for(timeout=10_000)
    panel.get_by_role("button", name="Hide Hello", exact=True).click()
    eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("visible") is False,
        "hidden text",
    )
    panel.get_by_role("button", name="More for Hello").click()
    page.keyboard.press("Escape")
    assert dialog.is_visible()
    assert panel.get_by_role("menu").count() == 0
    panel.get_by_role("button", name="More for Hello").click()
    panel.get_by_role("menuitem", name="Delete").click()
    eventually(page, lambda: _by_id(workspace_root, "el_text") is None, "deleted text")
    dialog.get_by_role("button", name="Undo (Ctrl Z)", exact=True).click()
    eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("visible") is False,
        "restored hidden text",
    )
    panel.get_by_role("button", name="Show Hello", exact=True).click()
    eventually(
        page, lambda: "visible" not in (_by_id(workspace_root, "el_text") or {}), "shown text"
    )


def test_add_text_font_picker_and_double_click_inline_edit(page, workspace_root: Path) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    dialog.get_by_role("button", name="Text (T)").click()
    inline = dialog.get_by_role("textbox", name="Canvas text")
    inline.wait_for(timeout=2000)
    inline.fill("New caption")
    inline.press("Control+Enter")
    eventually(
        page,
        lambda: any(layer.get("text") == "New caption" for layer in saved_layers(workspace_root)),
        "new text",
    )
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="Font: Montserrat").click()
    fonts = dialog.get_by_role("dialog", name="Choose font")
    fonts.get_by_role("searchbox", name="Search fonts").fill("Caveat")
    fonts.get_by_role("searchbox").press("ArrowDown")
    fonts.get_by_role("button", name="Caveat", exact=True).press("Enter")
    eventually(
        page,
        lambda: any(layer.get("fontFamily") == "Caveat" for layer in saved_layers(workspace_root)),
        "picked font",
    )
    page.mouse.dblclick(*_screen(dialog, 240, 150))
    inline.wait_for(timeout=2000)
    inline.fill("Edited in place")
    inline.press("Escape")
    assert dialog.is_visible()
    eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("text") == "Edited in place",
        "inline text",
    )


def test_image_flyout_upload_names_collisions_and_affected_uses(page, workspace_root: Path) -> None:
    common = workspace_root / "common-media"
    common.mkdir(exist_ok=True)
    Image.new("RGB", (32, 32), "red").save(common / "pet.png")
    write_layers(
        workspace_root,
        [
            {
                "id": "picture",
                "type": "image",
                "src": "common-media/pet.png",
                "x": 240,
                "y": 240,
                "width": 120,
                "height": 120,
            }
        ],
    )
    component = {
        **BADGE,
        "variables": {
            "photo": {"label": "Photo", "kind": "image", "default": "common-media/pet.png"}
        },
    }
    (workspace_root / "graphic-components" / "round-badge.yaml").write_bytes(
        yaml.safe_dump(component).encode()
    )
    upload = workspace_root / "replacement.png"
    Image.new("RGB", (48, 24), "blue").save(upload)
    open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="pet", exact=True).click()
    panel.get_by_role("button", name="Picture: pet.png").click()
    flyout = dialog.get_by_role("dialog", name="Choose picture")
    flyout.get_by_role("button", name="Listing design").wait_for()
    flyout.get_by_role("button", name="Crown", exact=True).wait_for()
    flyout.get_by_label("Upload picture").set_input_files(
        {"name": "pet.png", "mimeType": "image/png", "buffer": upload.read_bytes()}
    )
    collision = flyout.get_by_role("group", name="Picture name taken")
    collision.get_by_text(f"Used by listings: {FIXTURE_LISTING}.").wait_for()
    collision.get_by_text("Used by graphic components: round-badge.", exact=False).wait_for()
    collision.get_by_role("button", name="Use pet-2.png").click()
    eventually(
        page,
        lambda: (_by_id(workspace_root, "picture") or {}).get("src") == "common-media/pet-2.png",
        "uploaded picture",
    )
    assert Image.open(common / "pet.png").getpixel((0, 0)) == (255, 0, 0)
    assert Image.open(common / "pet-2.png").size == (48, 24)
    _replace_common_picture(page, panel, upload, common)


_SVG = 'xmlns="http://www.w3.org/2000/svg"'
_BAR = "M10 50H290"
_STYLED = "<style>.a{fill:none;stroke:#f0f;stroke-width:60}</style>"


@pytest.mark.parametrize(
    "svg",
    [
        f'<svg {_SVG} viewBox="0 0 300 100">{_STYLED}<path class="a" d="{_BAR}"/></svg>',
        f'<svg {_SVG} width="300" height="100">{_STYLED}<path class="a" d="{_BAR}"/></svg>',
        '<!DOCTYPE svg [<!ENTITY ns "http://www.w3.org/2000/svg">]><svg xmlns="&ns;" width="75mm"'
        f' height="25mm" viewBox="0 0 300 100">{_STYLED}<path class="a" d="{_BAR}"/></svg>',
    ],
    ids=["viewbox", "size-only", "illustrator"],
)
def test_an_uploaded_svg_becomes_a_sticker_drawn_as_the_browser_shows_it(
    page, workspace_root: Path, svg: str
) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    dialog.get_by_role("button", name="Sticker (S)").click()
    upload = dialog.get_by_label("Upload sticker")
    broken = {"name": "bar.svg", "mimeType": "image/svg+xml", "buffer": svg[:-9].encode()}
    upload.set_input_files(broken)
    dialog.get_by_text("bar.svg is not a readable SVG").wait_for()

    upload.set_input_files({**broken, "buffer": svg.encode()})

    def added() -> dict[str, Any]:
        return saved_layers(workspace_root)[-1]

    eventually(page, lambda: added().get("src") == "stickers/bar.png", "the sticker's layer")
    assert (added()["type"], added()["width"], added()["height"]) == ("art", 360, 120)
    with Image.open(workspace_root / "stickers" / "bar.png") as saved:
        assert saved.size == (2048, 683)
        assert saved.getpixel((1024, 341 - 190)) == (255, 0, 255, 255)
        assert saved.getpixel((1024, 5)) == (0, 0, 0, 0)
    canvas = dialog.locator(".layer-canvas canvas")
    eventually(page, lambda: canvas.evaluate_all(_SHOWS_MAGENTA), "the sticker on the canvas")


def test_a_sticker_too_light_for_its_tile_gets_a_dark_one(page, workspace_root: Path) -> None:
    (workspace_root / "stickers").mkdir()
    for name, colour in {"white": (255, 255, 255, 255), "red": (200, 20, 20, 255)}.items():
        sticker = Image.new("RGBA", (200, 100))
        sticker.paste(colour, (20, 40, 180, 60))
        sticker.save(workspace_root / "stickers" / f"{name}.png")
    open_images(page)
    dialog = _edit_from_tile(page)
    dialog.get_by_role("button", name="Sticker (S)").click()

    def background(name: str) -> str:
        picture = dialog.get_by_role("button", name=name, exact=True).locator("img")
        return picture.evaluate("image => getComputedStyle(image).backgroundColor")

    eventually(page, lambda: background("white") == "rgb(93, 90, 84)", "the white one's dark tile")
    eventually(
        page,
        lambda: (
            dialog.get_by_role("button", name="red", exact=True)
            .locator("img")
            .evaluate("image => image.complete && image.naturalWidth > 0")
        ),
        "the red one's picture",
    )
    assert background("red") == "rgba(0, 0, 0, 0)"


_SHOWS_MAGENTA = """canvases => canvases.some(canvas => {
  const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < data.length; i += 4)
    if (data[i] > 240 && data[i + 1] < 15 && data[i + 2] > 240 && data[i + 3] > 240) return true;
  return false;
})"""


def test_a_design_the_listing_stopped_printing_still_shows_on_the_canvas(
    page, workspace_root: Path
) -> None:
    Image.new("RGBA", (64, 64), "magenta").save(workspace_root / "designs" / "take-a-hike.png")
    Image.new("RGBA", (64, 64), "blue").save(workspace_root / "designs" / "other.png")
    edit_listing(workspace_root, design={"default": "designs/other.png"})
    old = {"id": "old", "type": "image", "src": "designs/take-a-hike.png", "x": 240, "y": 240,
           "width": 160, "height": 160}  # fmt: skip
    write_layers(workspace_root, [old])
    open_images(page)
    dialog = _edit_from_tile(page)

    canvas = dialog.locator(".layer-canvas canvas")
    eventually(page, lambda: canvas.evaluate_all(_SHOWS_MAGENTA), "the old design on the canvas")


def _replace_common_picture(page, panel, upload: Path, common: Path) -> None:
    panel.get_by_role("button", name="Picture: pet-2.png").click()
    flyout = page.get_by_role("dialog", name="Choose picture")
    flyout.get_by_role("button", name="pet.png", exact=True).click()
    current = panel.get_by_role("button", name="Picture: pet.png")
    before = current.locator("img").get_attribute("src")
    current.click()
    flyout.get_by_label("Upload picture").set_input_files(
        {"name": "pet.png", "mimeType": "image/png", "buffer": upload.read_bytes()}
    )
    flyout.get_by_role("button", name="Replace pet.png", exact=True).click()
    flyout.wait_for(state="hidden")
    assert Image.open(common / "pet.png").getpixel((0, 0)) == (0, 0, 255)
    assert current.locator("img").get_attribute("src") != before


def test_shape_click_drag_placement_and_strip_layer_counts(page, workspace_root: Path) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    strip = dialog.get_by_role("navigation", name="Images")
    assert strip.get_by_title("2 layers").inner_text() == "2"
    dialog.get_by_role("button", name="Shape (R)").click()
    dialog.get_by_role("menuitemradio", name="Ellipse").click()
    page.mouse.click(*_screen(dialog, 100, 250))
    eventually(page, lambda: len(saved_layers(workspace_root)) == 3, "clicked shape")
    shape = saved_layers(workspace_root)[-1]
    assert shape["shape"] == "ellipse"
    assert shape["width"] == shape["height"] == 500
    strip.get_by_title("3 layers").wait_for(timeout=2000)
    dialog.get_by_role("button", name="Undo (Ctrl Z)").click()
    eventually(page, lambda: len(saved_layers(workspace_root)) == 2, "undo shape")
    dialog.get_by_role("button", name="Shape (R)").click()
    dialog.get_by_role("menuitemradio", name="Star").click()
    _drag(page, _screen(dialog, 80, 200), _screen(dialog, 180, 300))
    eventually(page, lambda: len(saved_layers(workspace_root)) == 3, "drawn shape")
    shape = saved_layers(workspace_root)[-1]
    assert shape["shape"] == "star"
    assert abs(shape["x"] - 130) < 2
    assert abs(shape["y"] - 250) < 2
    assert abs(shape.get("width", 100) - 100) < 2
    assert abs(shape.get("height", 100) - 100) < 2


def test_drag_snaps_to_the_image_and_other_layer_centres(page, workspace_root: Path) -> None:
    write_layers(workspace_root, [{**COPY, "x": 120}, TEXT])
    open_images(page)
    dialog = _edit_from_tile(page)
    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 235, 250))
    eventually(
        page, lambda: (_by_id(workspace_root, "el_text") or {}).get("y", 0) > 240, "dragged text"
    )
    moved = _by_id(workspace_root, "el_text") or {}
    assert abs(moved["x"] - 240) < 1
    assert abs(moved["y"] - 250) < 2
    _drag(page, _screen(dialog, moved["x"], moved["y"]), _screen(dialog, 116, 330))
    eventually(
        page, lambda: (_by_id(workspace_root, "el_text") or {}).get("y", 0) > 320, "second drag"
    )
    assert abs((_by_id(workspace_root, "el_text") or {})["x"] - 120) < 1


def test_text_shortcut_opens_styles_then_places_text_at_the_clicked_point(
    page, workspace_root: Path
) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    page.keyboard.press("t")
    dialog.get_by_role("heading", name="Text styles", exact=True).wait_for()
    page.mouse.click(*_screen(dialog, 100, 230))
    inline = dialog.get_by_role("textbox", name="Canvas text")
    inline.wait_for(timeout=2000)
    inline.fill("Placed here")
    inline.press("Control+Enter")
    eventually(
        page,
        lambda: any(layer.get("text") == "Placed here" for layer in saved_layers(workspace_root)),
        "placed text",
    )
    placed = next(
        layer for layer in saved_layers(workspace_root) if layer.get("text") == "Placed here"
    )
    assert abs(placed["x"] - 100) < 2
    assert abs(placed["y"] - 230) < 2


def test_a_curved_text_keeps_its_width_when_moved_and_turned(page, workspace_root: Path) -> None:
    write_layers(workspace_root, [{**TEXT, "arc": 120}])
    open_images(page)
    dialog = _edit_from_tile(page)

    # By its middle letter, which the curve lifts above the text's centre.
    _drag(page, _screen(dialog, 240, 114), _screen(dialog, 300, 164))
    eventually(page, lambda: (_by_id(workspace_root, "el_text") or {})["x"] > 280, "the move")
    moved = _by_id(workspace_root, "el_text") or {}
    assert (moved["width"], moved["fontSize"]) == (300, 48)

    handle = _rotate_handle(page)
    _drag(page, handle, (handle[0] + 120, handle[1] + 120))
    eventually(page, lambda: (_by_id(workspace_root, "el_text") or {}).get("rotation"), "the turn")
    turned = _by_id(workspace_root, "el_text") or {}
    assert (turned["width"], turned["fontSize"]) == (300, 48)


def _gallery(root: Path) -> list[str]:
    return [entry["id"] for entry in listing_yaml(root)["media"]]


def _remove_tile(page, label: str) -> None:
    tile = image_tile(page, label)
    tile.hover()
    tile.get_by_role("button", name=f"Remove {label}").click()


def test_an_image_removed_while_the_listing_is_read_again_stays_removed(
    page, workspace_root: Path
) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    reading: list[Any] = []
    page.route(
        f"**/api/listings/{FIXTURE_LISTING}",
        lambda route: (
            reading.append((route, route.fetch()))
            if route.request.method == "GET" and not reading
            else route.fallback()
        ),
    )
    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 300, 200))
    eventually(page, lambda: len(reading) == 1, "the read after the save")
    dialog.get_by_role("button", name="Close").click()
    dialog.wait_for(state="hidden")

    _remove_tile(page, "flat-lay-01 · black")
    route, old = reading[0]
    route.fulfill(response=old)

    eventually(page, lambda: "flat-lay-01-black" not in _gallery(workspace_root), "the removal")
    assert image_tile(page, "flat-lay-01 · black").count() == 0
    _remove_tile(page, "flat-lay-01 · moss")
    eventually(page, lambda: "flat-lay-01-moss" not in _gallery(workspace_root), "the second")
    assert "flat-lay-01-black" not in _gallery(workspace_root)


def test_a_gallery_changed_elsewhere_is_kept_and_the_page_says_so(
    page, workspace_root: Path
) -> None:
    from playwright.sync_api import expect

    open_images(page)
    media = listing_yaml(workspace_root)["media"]
    edit_listing(workspace_root, media=[*media, {**media[0], "id": "added"}])

    _remove_tile(page, LABEL)

    notice = page.get_by_role("alert").filter(has_text="images changed somewhere else")
    expect(notice).to_be_in_viewport(ratio=1)
    assert "added" in _gallery(workspace_root)
    assert layer_file(workspace_root).is_file()
    assert image_tile(page).count() == 0
    page.get_by_role("tab", name="Details").click()
    page.get_by_role("textbox", name="Title").fill("Typed meanwhile")
    eventually(
        page,
        lambda: listing_yaml(workspace_root)["etsy"]["title"] == "Typed meanwhile",
        "the title",
    )
    notice.get_by_role("button", name="Load saved images").click()
    notice.wait_for(state="hidden")
    page.get_by_role("tab", name="Listing Images").click()
    image_tile(page).wait_for()
    _remove_tile(page, LABEL)
    eventually(page, lambda: ENTRY not in _gallery(workspace_root), "the removal again")
    assert "added" in _gallery(workspace_root)


def test_looking_at_a_components_text_changes_nothing(page, workspace_root: Path) -> None:
    write_layers(workspace_root, [{**COPY, "values": {"top": "{listing.name}"}}, TEXT])
    before = layer_file(workspace_root).read_bytes()
    open_images(page)
    dialog = _edit_from_tile(page)
    page.mouse.dblclick(*_screen(dialog, 240, 400))
    inline = dialog.get_by_role("textbox", name="Canvas text")
    inline.wait_for()
    page.mouse.click(*_screen(dialog, 30, 30))
    inline.wait_for(state="detached")
    assert dialog.get_by_role("button", name="Undo").is_disabled()
    dialog.get_by_role("button", name="Close", exact=True).click()
    dialog.wait_for(state="detached")
    assert layer_file(workspace_root).read_bytes() == before


def _photo_shown(page) -> bool:
    shown: bool = page.evaluate(
        '() => Boolean(window.Konva.stages.at(-1).findOne(".background")?.image()?.naturalWidth)'
    )
    return shown


def _is_photo(url: str) -> bool:
    """Whether `url` is the picture the canvas draws its layers over."""
    parsed = urlparse(url)
    query = parse_qs(parsed.query)
    drawn_over = query.get("scale", ["full"])[0] in {"editor", "full"}
    return parsed.path.endswith("/scene-preview") and drawn_over and "layers" not in query


def test_the_mockup_photo_stays_up_until_the_new_one_has_loaded(page, workspace_root: Path) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    page.wait_for_function('() => window.Konva.stages.at(-1).findOne(".background")?.image()')
    base = _base(dialog)
    asked: list[Any] = []

    def hold(route: Any) -> None:
        asked.append(route)

    page.route(_is_photo, hold)

    write_design(workspace_root, (400, 400))
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="+ Add").click()
    panel.get_by_role("menuitem", name="Text", exact=True).click()

    eventually(page, lambda: len(asked) > 0, "the new photo's request")
    page.wait_for_timeout(200)
    assert _photo_shown(page)
    assert _base(dialog) == base
    for route in asked:
        route.fallback()
    page.unroute_all()
    eventually(page, lambda: _base(dialog) != base and _photo_shown(page), "the new photo")


def test_a_mockup_photo_that_fails_says_so_and_loads_again_when_asked(page) -> None:
    open_images(page)
    page.route(_is_photo, lambda route: route.abort())
    image_tile(page).hover()
    image_tile(page).get_by_role("button", name=f"Edit {LABEL}").click()
    dialog = page.get_by_role("dialog", name="Image editor")
    failed = dialog.get_by_role("alert").filter(has_text="Couldn’t load the mockup photo.")
    failed.wait_for()
    failed.get_by_role("button", name="Try again").click()
    failed.wait_for()

    page.unroute_all()
    failed.get_by_role("button", name="Try again").click()

    _editor(page)
    assert failed.count() == 0


def _handles(page) -> set[str]:
    """The names of the selection's handles on show."""
    shown: list[str] = page.evaluate(
        """() => window.Konva.stages.at(-1).findOne("Transformer").getChildren()
            .filter(child => child.visible() && !child.hasName("back"))
            .map(child => child.name().split(" ")[0])"""
    )
    return set(shown)


def test_a_setting_that_follows_a_reference_has_no_handle(page, workspace_root: Path) -> None:
    tilt = {"label": "Tilt", "kind": "number"}
    tilted = {**TEXT, "rotation": "{listing.field.tilt}"}
    sized = {"id": "el_box", "type": "shape", "shape": "rect", "x": 240, "y": 400,
             "width": "{listing.field.tilt}", "height": 60, "fill": "#d93a3a"}  # fmt: skip
    edit_listing(workspace_root, fields={"tilt": {**tilt, "value": 60}})
    write_layers(workspace_root, [tilted, sized])

    page.on("response", lambda r: r.status > 399 and print("RS", r.status, r.url, r.text()[:300]))
    open_images(page)
    dialog = _edit_from_tile(page)
    layers = dialog.get_by_role("list", name="Layers")

    layers.get_by_role("button", name="Hello").first.click()
    eventually(page, lambda: "top-left" in _handles(page), "the text's handles")
    assert "rotater" not in _handles(page)
    page.keyboard.press("Escape")

    layers.get_by_role("button", name="Rectangle").first.click()
    eventually(page, lambda: _handles(page) == {"rotater"}, "only the rectangle's rotate handle")


def test_undo_and_copied_layers_survive_switching_image(page, workspace_root: Path) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 300, 200))
    page.keyboard.press("Control+c")
    _switch(page, dialog, "flat-lay-01 · black")
    assert dialog.get_by_role("button", name="Undo").is_disabled()
    page.keyboard.press("Control+v")
    eventually(
        page,
        lambda: [x["text"] for x in saved_layers(workspace_root, "flat-lay-01-black")] == ["Hello"],
        "the text pasted on the other image",
    )

    _switch(page, dialog, LABEL)
    moved = _by_id(workspace_root, "el_text") or {}
    assert moved["x"] != TEXT["x"]
    page.keyboard.press("Control+z")

    eventually(page, lambda: _by_id(workspace_root, "el_text") == TEXT, "the move undone")
    assert len(saved_layers(workspace_root, "flat-lay-01-black")) == 1


def test_one_blank_line_in_a_text_box_is_saved_as_one(page, workspace_root: Path) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    dialog.get_by_role("list", name="Layers").get_by_role("button", name="Hello").first.click()
    content = dialog.get_by_role("textbox", name="Content")
    content.click()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("a\n\nb")
    eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("text") == "a\n\nb",
        "the text with one blank line",
    )
    page.keyboard.type("\n\n\nc")
    eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("text") == "a\n\nb\n\n\nc",
        "the text with two more",
    )


def test_space_presses_the_focused_control_and_pans_from_elsewhere(
    page, workspace_root: Path
) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    canvas = dialog.locator(".layer-canvas")
    for _ in range(4):
        dialog.get_by_role("button", name="Zoom in").click()
    select = dialog.get_by_role("button", name="Select (V)")
    select.focus()
    page.keyboard.press("t")
    page.keyboard.press("Space")
    eventually(
        page,
        lambda: select.get_attribute("aria-pressed") == "true",
        "the focused tool pressed",
    )

    page.mouse.click(*_screen(dialog, 240, 300))
    start = canvas.get_attribute("data-x")
    page.keyboard.down("Space")
    page.mouse.move(700, 450)
    page.mouse.down()
    page.mouse.move(640, 450, steps=3)
    page.mouse.up()
    page.keyboard.up("Space")
    assert canvas.get_attribute("data-x") != start


def test_space_right_after_opening_pans_and_does_not_close(page) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    page.keyboard.press("Space")
    page.wait_for_timeout(300)
    assert dialog.is_visible()


def test_new_layers_land_in_the_middle_of_what_is_on_screen(page, workspace_root: Path) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    # To the picture's top-left corner, at twice its fitted size or more.
    for _ in range(4):
        dialog.get_by_role("button", name="Zoom in").click()
    page.mouse.move(*_screen(dialog, 240, 240))
    page.mouse.wheel(-4000, -4000)
    far_x, far_y = _screen(dialog, 480, 600)
    assert far_x > 1500 or far_y > 1000

    def added(how: str) -> tuple[float, float]:
        before = {layer["id"] for layer in saved_layers(workspace_root)}
        new = eventually(
            page,
            lambda: [x for x in saved_layers(workspace_root) if x["id"] not in before],
            how,
        )
        page.keyboard.press("Escape")
        return _screen(dialog, new[0]["x"], new[0]["y"])

    panel = dialog.get_by_role("complementary", name="Layer settings").bounding_box()
    spots = {}
    dialog.get_by_role("button", name="Text (T)").click()
    page.keyboard.press("Escape")
    spots["the dock's text"] = added("the dock's text")
    page.keyboard.press("t")
    dialog.get_by_role("button", name="Add Bold heading").click()
    spots["a text style"] = added("a text style")
    page.keyboard.press("s")
    dialog.locator(".editor-stickers button").first.click()
    spots["a sticker"] = added("a sticker")
    page.keyboard.press("l")
    dialog.get_by_role("button", name="Add Round badge").click()
    spots["a component"] = added("a component")

    for how, (x, y) in spots.items():
        assert 180 < x < panel["x"], f"{how} landed at {x}, {y}"
        assert 90 < y < 780, f"{how} landed at {x}, {y}"


def test_a_selection_box_ends_wherever_the_pointer_is_let_go(page) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings").bounding_box()
    page.mouse.move(*_screen(dialog, 20, 20))
    page.mouse.down()
    page.mouse.move(*_screen(dialog, 470, 560), steps=5)
    page.mouse.move(panel["x"] + 100, panel["y"] + 60, steps=3)
    page.mouse.up()
    delete = dialog.get_by_role("button", name="Delete (Delete)")
    eventually(page, delete.is_enabled, "the boxed layers selected")


def test_closing_the_editor_returns_the_focus_to_that_images_edit_button(page) -> None:
    from playwright.sync_api import expect

    open_images(page)
    dialog = _edit_from_tile(page)
    page.keyboard.press("Escape")
    dialog.wait_for(state="hidden")
    expect(image_tile(page).get_by_role("button", name=f"Edit {LABEL}")).to_be_focused(timeout=3000)

    dialog = _edit_from_tile(page)
    other = "flat-lay-01 · black"
    _switch(page, dialog, other)
    dialog.get_by_role("button", name="Close").click()
    dialog.wait_for(state="hidden")
    expect(image_tile(page, other).get_by_role("button", name=f"Edit {other}")).to_be_focused(
        timeout=3000
    )


def test_layers_that_cannot_be_drawn_leave_the_plain_mockup_and_say_so(
    page, workspace_root: Path, fake_layers: Path
) -> None:
    from playwright.sync_api import expect

    answer(fake_layers, "render", {"ok": False, "error": "no canvas"})
    open_images(page)
    tile, pane = image_tile(page), page.locator(".preview-pane")
    message = "The layers failed to render. This is the plain mockup."
    drawn = "img => img.complete && img.naturalWidth > 0"

    tile.get_by_text("Layers failed to render").wait_for()
    assert "layers=1" not in _tile_src(page)
    eventually(page, lambda: tile.get_by_role("img", name=LABEL).evaluate(drawn), "the tile")
    tile.click()
    pane.get_by_text(message).wait_for()
    eventually(page, lambda: pane.get_by_role("img").evaluate(drawn), "the large preview")
    pane.locator(".preview-stage__open").click()
    lightbox = page.locator(".lightbox")
    lightbox.get_by_text(message).wait_for()
    lightbox.get_by_role("button", name="Close").click()

    answer(fake_layers, "render", FILLED)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="More for Hello").click()
    panel.get_by_role("menuitem", name="Delete").click()
    eventually(page, lambda: _by_id(workspace_root, "el_text") is None, "deleted text")
    dialog.get_by_role("button", name="Close").click()

    expect(page.get_by_text("failed to render")).to_have_count(0)
    assert "layers=1" in _tile_src(page)
    eventually(page, lambda: tile.get_by_role("img", name=LABEL).evaluate(drawn), "the layers")


def _box(layer_id: str, x: float | str, y: float | str) -> dict[str, Any]:
    return {"id": layer_id, "type": "shape", "shape": "rect", "x": x, "y": y,
            "width": 120, "height": 60, "fill": "#d93a3a"}  # fmt: skip


def _select_both(page, dialog, one: tuple[float, float], other: tuple[float, float]) -> None:
    page.mouse.click(*_screen(dialog, *one))
    page.keyboard.down("Shift")
    page.mouse.click(*_screen(dialog, *other))
    page.keyboard.up("Shift")


def test_layers_resized_together_keep_their_new_sizes(page, workspace_root: Path) -> None:
    write_layers(workspace_root, [_box("el_one", 240, 150), _box("el_two", 240, 400)])
    open_images(page)
    dialog = _edit_from_tile(page)
    _select_both(page, dialog, (240, 150), (240, 400))

    corner = _handle(page, "bottom-right")
    _drag(page, corner, (corner[0] + 50, corner[1] + 155))
    eventually(page, lambda: (_by_id(workspace_root, "el_two") or {})["y"] > 410, "the resize")
    one, two = _by_id(workspace_root, "el_one") or {}, _by_id(workspace_root, "el_two") or {}
    assert one["width"] == two["width"] > 140
    assert one["height"] == two["height"] > 70

    page.keyboard.press("Control+z")
    eventually(page, lambda: (_by_id(workspace_root, "el_two") or {})["y"] == 400, "one undo")


def test_a_layer_that_follows_a_reference_stays_put_when_others_are_dragged(
    page, workspace_root: Path
) -> None:
    edit_listing(workspace_root, fields={"side": {"label": "Side", "kind": "number", "value": 240}})
    side = "{listing.field.side}"
    write_layers(workspace_root, [_box("el_free", 240, 100), _box("el_bound", side, side)])
    open_images(page)
    dialog = _edit_from_tile(page)
    _select_both(page, dialog, (240, 100), (240, 240))

    _drag(page, _screen(dialog, 240, 100), _screen(dialog, 300, 160))
    eventually(page, lambda: (_by_id(workspace_root, "el_free") or {})["x"] > 280, "the move")
    assert (_by_id(workspace_root, "el_bound") or {})["x"] == side
    drawn = page.evaluate(
        """() => {
          const node = window.Konva.stages.at(-1).findOne("#el_bound");
          return [node.x(), node.y()];
        }"""
    )
    assert drawn == [240, 240]


def test_the_picture_is_placed_before_the_browser_reports_a_resize(page) -> None:
    """A press that lands between the two would miss the layer it was aimed at."""
    page.add_init_script(
        """
        const Real = window.ResizeObserver;
        window.reports = [];
        window.ResizeObserver = class extends Real {
          constructor(report) {
            super((...seen) => {
              if (window.reports) window.reports.push(() => report(...seen));
              else report(...seen);
            });
          }
        };
        """
    )
    page.reload()
    open_images(page)
    dialog = _edit_from_tile(page)
    placed = _screen(dialog, 240, 400)

    page.evaluate("() => { const late = reports; reports = null; late.forEach(go => go()); }")
    page.wait_for_timeout(200)
    assert _screen(dialog, 240, 400) == pytest.approx(placed, abs=1)


def test_clicks_drags_and_marquees_pass_through_a_locked_layer(page, workspace_root: Path) -> None:
    cover = {"id": "cover", "type": "shape", "x": 240, "y": 400,
             "width": 300, "height": 300, "fill": "#2f6fed", "opacity": 0.5}  # fmt: skip
    write_layers(workspace_root, [COPY, {**cover, "locked": True}])
    open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")

    _drag(page, _screen(dialog, 240, 400), _screen(dialog, 280, 400))
    eventually(
        page, lambda: _by_id(workspace_root, "inst_1")["x"] > 270, "the copy under it to move"
    )
    assert _by_id(workspace_root, "cover") == {**cover, "locked": True}

    panel.get_by_role("button", name="Deselect layer").click()
    _drag(page, _screen(dialog, 20, 180), _screen(dialog, 460, 620))
    page.screenshot()
    panel.get_by_text("Edit component", exact=True).wait_for()

    panel.get_by_role("button", name="Deselect layer").click()
    panel.get_by_role("button", name=re.compile("^Unlock")).click()
    eventually(page, lambda: _by_id(workspace_root, "cover") == cover, "the unlocked layer")


@pytest.fixture
def page_with_scrollbars(browser_type, calibrator_server: str):
    """A short window whose scrollbars take room, as on Windows. Playwright hides them."""
    browser = browser_type.browser_type.launch(ignore_default_args=["--hide-scrollbars"])
    page = browser.new_page(viewport={"width": 1440, "height": 420})
    page.goto(f"{calibrator_server}/templates")
    yield page
    browser.close()


@pytest.mark.skipif(
    sys.platform == "darwin", reason="macOS draws overlay scrollbars, which take no room"
)
def test_the_strips_scrollbar_stands_beside_its_pictures(
    page_with_scrollbars, workspace_root: Path
) -> None:
    open_images(page_with_scrollbars)
    strip = _edit_from_tile(page_with_scrollbars).get_by_role("navigation", name="Images")

    size = strip.evaluate(
        "el => ({scrolls: el.scrollHeight > el.clientHeight, bar: el.offsetWidth - el.clientWidth,"
        " room: el.clientWidth, content: el.scrollWidth})"
    )
    assert size["scrolls"]
    assert size["bar"] > 0
    assert size["room"] == size["content"] == 76


@pytest.mark.parametrize(("held", "lands"), [(None, 240), ("Control", 235)])
def test_a_drag_snaps_unless_control_is_held(
    page, workspace_root: Path, held: str | None, lands: int
) -> None:
    write_layers(workspace_root, [{**TEXT, "x": 200}])
    open_images(page)
    dialog = _edit_from_tile(page)

    if held:
        page.keyboard.down(held)
    _drag(page, _screen(dialog, 200, 150), _screen(dialog, 235, 150))

    eventually(page, lambda: _by_id(workspace_root, "el_text")["x"] != 200, "the move")
    assert _by_id(workspace_root, "el_text")["x"] == pytest.approx(lands, abs=1)


def test_arrows_nudge_a_copy_and_a_first_paste_on_another_image_lands_on_the_same_spot(
    page, workspace_root: Path
) -> None:
    open_images(page)
    dialog = _edit_from_tile(page)
    page.mouse.click(*_screen(dialog, 240, 400))
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Shift+ArrowDown")
    nudged = {**COPY, "x": 241, "y": 410}
    eventually(page, lambda: _by_id(workspace_root, "inst_1") == nudged, "the nudge")

    page.keyboard.press("Control+c")
    _switch(page, dialog, "flat-lay-01 · moss")
    page.keyboard.press("Control+v")

    eventually(page, lambda: saved_layers(workspace_root, "flat-lay-01-moss"), "the paste")
    (pasted,) = saved_layers(workspace_root, "flat-lay-01-moss")
    assert {**pasted, "id": "inst_1"} == nudged
