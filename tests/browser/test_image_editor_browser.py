"""The image editor's canvas, selection panels and saved layers through the built SPA."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
import yaml
from PIL import Image

from etsy_listings.core.layers.fonts import using_font_client
from etsy_listings.core.layers.renderer import using_renderer

from tests.support.browser import eventually, listing_yaml, open_listing
from tests.support.builders import FIXTURE_LISTING, edit_listing, offline_context, write_sample
from tests.support.google_fonts import PACIFICO, FakeGoogleFonts, metadata_family
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser

OLDER, NEWER = "2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z"
ENTRY = "flat-lay-01-ivory"
LABEL = "flat-lay-01 · ivory"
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


@pytest.fixture(autouse=True)
def editor_fonts(no_font_downloads) -> Iterator[None]:
    families = ["Montserrat", "Caveat", "Pacifico", "Anton", "Permanent Marker", "Playfair Display"]
    fake = FakeGoogleFonts(
        files={
            (family, weight): PACIFICO.read_bytes() for family in families for weight in (400, 700)
        },
        metadata=[
            metadata_family(family, index, ["400", "700"]) for index, family in enumerate(families)
        ],
    )
    with fake.client() as client, using_font_client(client):
        yield


@pytest.fixture
def app_options() -> dict[str, Any]:
    return {"context_factory": offline_context}


def _layer_file(root: Path) -> Path:
    return root / "listings" / FIXTURE_LISTING / "layers" / f"{ENTRY}.yaml"


@pytest.fixture
def screenshots(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return tmp_path_factory.mktemp("image-editor-screens")


@pytest.fixture
def real_layers(layer_renderer) -> Iterator[None]:
    with using_renderer(layer_renderer):
        yield


def _write_layers(root: Path, layers: list[dict[str, Any]]) -> None:
    path = _layer_file(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(yaml.safe_dump({"layers": layers}, sort_keys=False).encode())


def _saved(root: Path) -> list[dict[str, Any]]:
    if not _layer_file(root).is_file():
        return []
    layers: list[dict[str, Any]] = read_workspace_yaml(_layer_file(root))["layers"]
    return layers


def _by_id(root: Path, layer_id: str) -> dict[str, Any] | None:
    return next((layer for layer in _saved(root) if layer["id"] == layer_id), None)


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """The fixture listing whose ivory mockup holds a Round badge copy and a text."""
    components = workspace_root / "graphic-components"
    components.mkdir()
    (components / "round-badge.yaml").write_bytes(yaml.safe_dump(BADGE, sort_keys=False).encode())
    media = listing_yaml(workspace_root)["media"]
    for entry in media:
        if entry["id"] == ENTRY:
            entry["layers"] = f"./layers/{ENTRY}.yaml"
    edit_listing(workspace_root, media=media)
    _write_layers(workspace_root, [COPY, TEXT])
    return workspace_root


def _sample(root: Path, index: int) -> Any:
    return listing_yaml(root)["media"][index].get("sample")


def _base(dialog) -> str:
    """The scene the canvas draws its layers over."""
    return dialog.locator(".layer-canvas").get_attribute("data-base") or ""


def _eventually(page, check: Callable[[], Any], what: str) -> Any:
    return eventually(page, check, what, attempts=60, interval_ms=200)


def _open_images(page) -> None:
    open_listing(page, tab="Listing Images")
    page.locator(".reel").wait_for(state="visible")


def _tile(page, label: str = LABEL):
    return page.locator(".rtile").filter(has=page.get_by_role("img", name=label))


def _tile_src(page, label: str = LABEL) -> str:
    return _tile(page, label).get_by_role("img", name=label).get_attribute("src") or ""


def _edit_from_tile(page, label: str = LABEL):
    tile = _tile(page, label)
    tile.hover()
    tile.get_by_role("button", name=f"Edit {label}").click()
    return _editor(page)


def _editor(page):
    dialog = page.get_by_role("dialog", name="Image editor")
    dialog.wait_for(state="visible")
    dialog.locator(".layer-canvas[data-ready='true']").wait_for(state="attached")
    dialog.evaluate("el => Promise.all(el.getAnimations().map(animation => animation.finished))")
    return dialog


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


def test_the_tile_shows_its_layers_and_opens_the_editor(page, workspace_root: Path) -> None:
    _open_images(page)
    tile = _tile(page)
    assert "layers=1" in _tile_src(page)
    assert tile.get_by_title("2 layers").inner_text().strip() == "2"
    assert _tile(page, "flat-lay-01 · black").get_by_title("2 layers").count() == 0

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
    page, workspace_root: Path, screenshots: Path, real_layers
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    second = _second_field_use(workspace_root)
    _open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="+ Add", exact=True).click()
    panel.get_by_role("group", name="New field kind").get_by_role(
        "button", name="Text", exact=True
    ).click()
    panel.get_by_role("textbox", name="Text 1 value").fill("Dog people")
    _eventually(
        page,
        lambda: (
            listing_yaml(workspace_root).get("fields", {}).get("field_1", {}).get("value")
            == "Dog people"
        ),
        "the field value",
    )
    panel.get_by_role("button", name="Hello", exact=True).click()
    panel.get_by_role("textbox", name="Content").fill("{listing.field.field_1}")
    _eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("text") == "{listing.field.field_1}",
        "the field reference",
    )
    panel.get_by_role("button", name="Deselect layer").click()
    panel.get_by_role("textbox", name="Name of Text 1").fill("Gift line")
    panel.get_by_role("textbox", name="Name of Text 1").press("Enter")
    _eventually(
        page,
        lambda: "gift_line" in listing_yaml(workspace_root).get("fields", {}),
        "the field rename",
    )
    assert (_by_id(workspace_root, "el_text") or {})["text"] == "{listing.field.gift_line}"
    assert "{listing.field.field_1}" not in str(_saved(workspace_root))
    assert "{listing.field.gift_line}" in str(read_workspace_yaml(second))
    dialog.get_by_text("Saved", exact=True).wait_for()
    dialog.locator(".layer-canvas[data-ready='true']").wait_for()
    page.screenshot(path=str(screenshots / "02-listing-fields.png"))
    panel.get_by_role("button", name="Gift line", exact=True).click()
    panel.get_by_text("Shows", exact=False).filter(has_text="Dog people").wait_for()
    page.screenshot(path=str(screenshots / "04-field-reference.png"))
    panel.get_by_role("button", name="Deselect layer").click()
    _change_field_value(page, dialog, panel, workspace_root)
    panel.get_by_role("button", name="Remove Gift line").click()
    _eventually(page, lambda: not listing_yaml(workspace_root).get("fields"), "the field removal")
    panel.get_by_label("Issues in gift line").wait_for()
    panel.get_by_role("button", name="gift line", exact=True).click()
    panel.get_by_role("alert").filter(has_text="gift line has no value").wait_for()
    panel.get_by_text("Shows nothing on this image").wait_for()
    dialog.get_by_text("Saved", exact=True).wait_for()
    dialog.locator(".layer-canvas[data-ready='true']").wait_for()
    page.screenshot(path=str(screenshots / "04-missing-reference.png"))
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
    page.screenshot(path=str(screenshots / "04-blocked-review.png"))


def _change_field_value(page, dialog, panel, root: Path) -> None:
    strip = dialog.get_by_role("navigation", name="Images")
    picture = strip.get_by_role("button", name=LABEL, exact=True).locator("img")
    before = picture.get_attribute("src")
    panel.get_by_role("textbox", name="Gift line value").fill("Cat people")
    _eventually(
        page,
        lambda: listing_yaml(root)["fields"]["gift_line"]["value"] == "Cat people",
        "field-only edit",
    )
    _eventually(page, lambda: picture.get_attribute("src") != before, "the field's new picture")


def _second_field_use(root: Path) -> Path:
    media = listing_yaml(root)["media"]
    entry = media[0]
    entry["layers"] = f"./layers/{entry['id']}.yaml"
    edit_listing(root, media=media)
    path = _layer_file(root).with_name(f"{entry['id']}.yaml")
    layer = {**COPY, "values": {"top": "{listing.field.field_1}"}}
    path.write_bytes(yaml.safe_dump({"layers": [layer]}).encode())
    return path


@pytest.mark.layers_node
def test_a_text_reads_the_chosen_samples_answer(
    page, workspace_root: Path, screenshots: Path, real_layers
) -> None:
    _name_sample(workspace_root)
    page.set_viewport_size({"width": 1440, "height": 900})
    _open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="Hello", exact=True).click()
    content = panel.get_by_role("textbox", name="Content")
    before = dialog.locator(".layer-canvas canvas").first.screenshot()
    content.fill("Hi ")
    content.press("End")
    content.press_sequentially("{Pet name")
    page.get_by_role(
        "option", name="Pet name listing.sample.answer.name Rocky", exact=True
    ).wait_for()
    labels = page.get_by_role("option").locator("> span")
    assert len({labels.nth(i).bounding_box()["x"] for i in range(labels.count())}) == 1
    page.screenshot(path=str(screenshots / "04-reference-autocomplete.png"))
    content.press("Enter")
    _eventually(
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
    page.screenshot(path=str(screenshots / "04-sample-reference.png"))
    typography = page.evaluate("""() => ({
        loadedInter: [...document.fonts]
            .filter(face => face.family === 'Inter' && face.status === 'loaded')
            .map(face => face.weight),
        input: getComputedStyle(document.querySelector('[aria-label="Content"]')).fontFamily,
        heading: getComputedStyle(document.querySelector('.editor-panel h2')).fontFamily
    })""")
    (screenshots / "04-typography.json").write_bytes(json.dumps(typography).encode())
    assert "{" not in panel.locator("header").inner_text()
    panel.get_by_role("button", name="Deselect layer").click()
    assert "{" not in panel.get_by_role("list", name="Layers").inner_text()
    panel.get_by_role("button", name="Hi Pet name", exact=True).click()
    assert (content.text_content() or "").replace("\u200b", "").strip() == "Hi Pet name"
    content.fill("{listing.unknown}")
    panel.get_by_role("alert").filter(has_text="Unknown reference").wait_for()
    page.screenshot(path=str(screenshots / "04-unknown-reference.png"))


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
    _open_images(page)
    _tile(page).locator(".rtile__face").click()
    page.get_by_role("button", name="Edit image").click()
    dialog = _editor(page)

    dialog.get_by_role("button", name="flat-lay-01 · moss").click()

    _eventually(page, lambda: page.url.endswith("/images/flat-lay-01-moss"), "the moss image")
    page.go_back()
    _eventually(page, lambda: not page.url.endswith("/images/flat-lay-01-moss"), "back")
    assert "/images/" not in page.url


def test_move_resize_delete_and_undo_save_the_layer_file_and_change_the_tile(
    page, workspace_root: Path
) -> None:
    _open_images(page)
    before = _tile_src(page)
    dialog = _edit_from_tile(page)

    # Move the text by dragging it.
    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 300, 200))
    _eventually(page, lambda: (_by_id(workspace_root, "el_text") or {}).get("x", 240) > 280, "move")
    moved = _by_id(workspace_root, "el_text") or {}
    assert abs(moved["x"] - 300) <= 3
    assert abs(moved["y"] - 200) <= 3

    # Resize the copy by its bottom-right handle.
    page.mouse.click(*_screen(dialog, 240, 400))
    _drag(page, _screen(dialog, 320, 480), _screen(dialog, 360, 520))
    _eventually(
        page, lambda: (_by_id(workspace_root, "inst_1") or {}).get("scale", 1) > 1.2, "size"
    )

    # Delete the text, then undo.
    page.mouse.click(*_screen(dialog, 300, 200))
    page.keyboard.press("Delete")
    _eventually(page, lambda: _by_id(workspace_root, "el_text") is None, "the delete")
    page.keyboard.press("Control+z")
    _eventually(page, lambda: _by_id(workspace_root, "el_text") is not None, "the undo")
    dialog.get_by_text("Saved").wait_for()

    dialog.get_by_role("button", name="Close").click()
    dialog.wait_for(state="hidden")
    _eventually(page, lambda: _tile_src(page) != before, "the tile's new picture")
    assert [layer["id"] for layer in _saved(workspace_root)] == ["inst_1", "el_text"]
    assert listing_yaml(workspace_root)["media"][2]["layers"] == f"./layers/{ENTRY}.yaml"


def test_a_save_over_a_changed_file_shows_the_conflict_and_loses_nothing(
    page, workspace_root: Path, screenshots: Path
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    _open_images(page)
    dialog = _edit_from_tile(page)
    elsewhere = [COPY, {**TEXT, "text": "Changed elsewhere"}]
    _write_layers(workspace_root, elsewhere)

    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 300, 200))

    dialog.get_by_text("changed somewhere else").wait_for()
    theirs = dialog.get_by_role("button", name="Use theirs").bounding_box()
    panel = dialog.get_by_role("complementary", name="Layer settings").bounding_box()
    assert theirs["x"] + theirs["width"] < panel["x"]
    page.screenshot(path=str(screenshots / "05-conflict-notice.png"))
    assert _saved(workspace_root) == elsewhere
    dialog.get_by_role("button", name="Keep mine").click()
    _eventually(page, lambda: (_by_id(workspace_root, "el_text") or {}).get("x") != 240, "mine")
    assert (_by_id(workspace_root, "el_text") or {})["text"] == "Hello"


def test_back_is_held_once_while_edits_cannot_be_saved(
    page, workspace_root: Path, screenshots: Path
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    _open_images(page)
    dialog = _edit_from_tile(page)
    before = _saved(workspace_root)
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
    page.screenshot(path=str(screenshots / "06-held-close.png"))

    page.go_back()
    dialog.wait_for(state="hidden")
    assert "/images/" not in page.url
    assert _saved(workspace_root) == before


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
    _open_images(page)
    dialog = _edit_from_tile(page)
    base = _base(dialog)

    dialog.get_by_role("combobox", name="Sample").select_option("s2/v1")

    _eventually(page, lambda: _sample(workspace_root, 2) == {"id": "s2", "proof": "v1"}, "sample")
    assert _sample(workspace_root, 1) == {"id": "s1", "proof": "v1"}
    _eventually(page, lambda: _base(dialog) != base, "the picture")
    new_base = _base(dialog)
    assert parse_qs(urlparse(new_base).query)["entry"] == [ENTRY]
    assert _saved(workspace_root) == [COPY, TEXT]


def test_panel_values_and_text_settings_save_and_change_the_tile(
    page, workspace_root: Path, screenshots: Path
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    _open_images(page)
    before = _tile_src(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.wait_for(timeout=10_000)
    assert panel.bounding_box()["width"] == 352
    page.screenshot(path=str(screenshots / "02-image-editor.png"))
    panel.get_by_role("button", name="Round badge", exact=True).click()
    panel.get_by_role("textbox", name="Top line").fill("Royal pet")
    _eventually(
        page,
        lambda: (
            (_by_id(workspace_root, "inst_1") or {}).get("values", {}).get("top") == "Royal pet"
        ),
        "the component value",
    )
    panel.get_by_role("button", name="Reset Top line to default").click()
    _eventually(
        page,
        lambda: "top" not in (_by_id(workspace_root, "inst_1") or {}).get("values", {}),
        "the default",
    )
    panel.get_by_role("textbox", name="Top line").fill("Royal pet")
    page.screenshot(path=str(screenshots / "03-component-copy-selected.png"))
    panel.get_by_role("button", name="Deselect layer").click()
    panel.get_by_role("button", name="Hello", exact=True).click()
    panel.get_by_role("textbox", name="Content").fill("Hello dogs")
    panel.get_by_role("textbox", name="Size", exact=True).fill("64")
    _eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("fontSize") == 64,
        "the text settings",
    )
    page.screenshot(path=str(screenshots / "04-text-selected.png"))
    dialog.get_by_role("button", name="Close", exact=True).click()
    dialog.wait_for(state="hidden")
    _eventually(page, lambda: _tile_src(page) != before, "the tile picture")
    assert (_by_id(workspace_root, "el_text") or {})["text"] == "Hello dogs"


def test_layer_visibility_and_delete_menu_save_and_undo(
    page, workspace_root: Path, screenshots: Path
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    _open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.wait_for(timeout=10_000)
    panel.get_by_role("button", name="Hide Hello", exact=True).click()
    _eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("visible") is False,
        "hidden text",
    )
    panel.get_by_role("button", name="More for Hello").click()
    page.screenshot(path=str(screenshots / "10-layer-menu.png"))
    page.keyboard.press("Escape")
    assert dialog.is_visible()
    assert panel.get_by_role("menu").count() == 0
    panel.get_by_role("button", name="More for Hello").click()
    panel.get_by_role("menuitem", name="Delete").click()
    _eventually(page, lambda: _by_id(workspace_root, "el_text") is None, "deleted text")
    dialog.get_by_role("button", name="Undo (Ctrl Z)", exact=True).click()
    _eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("visible") is False,
        "restored hidden text",
    )
    panel.get_by_role("button", name="Show Hello", exact=True).click()
    _eventually(
        page, lambda: "visible" not in (_by_id(workspace_root, "el_text") or {}), "shown text"
    )


def _new_copy(root: Path) -> dict[str, Any]:
    return next(
        (
            layer
            for layer in _saved(root)
            if layer["type"] == "component" and layer["id"] != "inst_1"
        ),
        {},
    )


def test_add_component_edit_move_resize_hide_delete_undo_and_close(
    page, workspace_root: Path, screenshots: Path
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    _open_images(page)
    before = _tile_src(page)
    dialog = _edit_from_tile(page)
    dialog.get_by_role("button", name="Add component (L)").click(timeout=2000)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    page.screenshot(path=str(screenshots / "05-add-component.png"))
    panel.get_by_role("button", name="Add Round badge").click()
    panel.get_by_role("textbox", name="Top line").fill("Royal pet")
    _eventually(
        page,
        lambda: _new_copy(workspace_root).get("values", {}).get("top") == "Royal pet",
        "new copy",
    )
    added = _new_copy(workspace_root)
    _drag(page, _screen(dialog, added["x"], added["y"]), _screen(dialog, 140, 320))
    _eventually(
        page, lambda: abs(_new_copy(workspace_root).get("x", 0) - 140) < 3, "move added copy"
    )
    moved = _new_copy(workspace_root)
    half = 80 * added.get("scale", 1)
    _drag(
        page,
        _screen(dialog, moved["x"] + half, moved["y"] + half),
        _screen(dialog, moved["x"] + half + 25, moved["y"] + half + 25),
    )
    _eventually(
        page,
        lambda: _new_copy(workspace_root).get("scale", 1) > added.get("scale", 1) * 1.15,
        "resize added copy",
    )
    panel.get_by_role("button", name="Deselect layer").click()
    panel.get_by_role("button", name="Hide Round badge").first.click()
    _eventually(page, lambda: _new_copy(workspace_root).get("visible") is False, "hide added copy")
    panel.get_by_role("button", name="More for Round badge").first.click()
    panel.get_by_role("menuitem", name="Delete", exact=True).click()
    _eventually(page, lambda: not _new_copy(workspace_root), "delete added copy")
    dialog.get_by_role("button", name="Undo (Ctrl Z)").click()
    _eventually(page, lambda: _new_copy(workspace_root).get("visible") is False, "undo copy delete")
    dialog.get_by_role("button", name="Close", exact=True).click()
    dialog.wait_for(state="hidden")
    _eventually(page, lambda: _tile_src(page) != before, "updated tile")
    assert _new_copy(workspace_root)["values"]["top"] == "Royal pet"


def test_add_text_font_picker_and_double_click_inline_edit(page, workspace_root: Path) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    _open_images(page)
    dialog = _edit_from_tile(page)
    dialog.get_by_role("button", name="Text (T)").click()
    inline = dialog.get_by_role("textbox", name="Canvas text")
    inline.wait_for(timeout=2000)
    inline.fill("New caption")
    inline.press("Control+Enter")
    _eventually(
        page,
        lambda: any(layer.get("text") == "New caption" for layer in _saved(workspace_root)),
        "new text",
    )
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="Font: Montserrat").click()
    fonts = dialog.get_by_role("dialog", name="Choose font")
    fonts.get_by_role("searchbox", name="Search fonts").fill("Caveat")
    fonts.get_by_role("searchbox").press("ArrowDown")
    fonts.get_by_role("button", name="Caveat", exact=True).press("Enter")
    _eventually(
        page,
        lambda: any(layer.get("fontFamily") == "Caveat" for layer in _saved(workspace_root)),
        "picked font",
    )
    page.mouse.dblclick(*_screen(dialog, 240, 150))
    inline.wait_for(timeout=2000)
    inline.fill("Edited in place")
    inline.press("Escape")
    assert dialog.is_visible()
    _eventually(
        page,
        lambda: (_by_id(workspace_root, "el_text") or {}).get("text") == "Edited in place",
        "inline text",
    )


def test_image_flyout_upload_names_collisions_and_affected_uses(
    page, workspace_root: Path, screenshots: Path
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    common = workspace_root / "common-media"
    common.mkdir(exist_ok=True)
    Image.new("RGB", (32, 32), "red").save(common / "pet.png")
    _write_layers(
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
    _open_images(page)
    dialog = _edit_from_tile(page)
    panel = dialog.get_by_role("complementary", name="Layer settings")
    panel.get_by_role("button", name="pet", exact=True).click()
    panel.get_by_role("button", name="Picture: pet.png").click()
    flyout = dialog.get_by_role("dialog", name="Choose picture")
    flyout.get_by_role("button", name="Listing design").wait_for()
    flyout.get_by_role("button", name="Crown", exact=True).wait_for()
    flyout.evaluate(
        "el => Promise.all([...el.querySelectorAll('img')]"
        ".filter(img => img.getBoundingClientRect().top < el.getBoundingClientRect().bottom)"
        ".map(img => img.decode()))"
    )
    page.screenshot(path=str(screenshots / "06-image-flyout.png"))
    flyout.get_by_label("Upload picture").set_input_files(
        {"name": "pet.png", "mimeType": "image/png", "buffer": upload.read_bytes()}
    )
    collision = flyout.get_by_role("group", name="Picture name taken")
    collision.get_by_text(f"Used by listings: {FIXTURE_LISTING}.").wait_for()
    collision.get_by_text("Used by graphic components: round-badge.", exact=False).wait_for()
    collision.get_by_role("button", name="Use pet-2.png").click()
    _eventually(
        page,
        lambda: (_by_id(workspace_root, "picture") or {}).get("src") == "common-media/pet-2.png",
        "uploaded picture",
    )
    assert Image.open(common / "pet.png").getpixel((0, 0)) == (255, 0, 0)
    assert Image.open(common / "pet-2.png").size == (48, 24)
    _replace_common_picture(page, panel, upload, common)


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
    _open_images(page)
    dialog = _edit_from_tile(page)
    strip = dialog.get_by_role("navigation", name="Images")
    assert strip.get_by_title("2 layers").inner_text() == "2"
    dialog.get_by_role("button", name="Shape (R)").click()
    dialog.get_by_role("menuitemradio", name="Ellipse").click()
    page.mouse.click(*_screen(dialog, 100, 250))
    _eventually(page, lambda: len(_saved(workspace_root)) == 3, "clicked shape")
    shape = _saved(workspace_root)[-1]
    assert shape["shape"] == "ellipse"
    assert shape["width"] == shape["height"] == 500
    strip.get_by_title("3 layers").wait_for(timeout=2000)
    dialog.get_by_role("button", name="Undo (Ctrl Z)").click()
    _eventually(page, lambda: len(_saved(workspace_root)) == 2, "undo shape")
    dialog.get_by_role("button", name="Shape (R)").click()
    dialog.get_by_role("menuitemradio", name="Star").click()
    _drag(page, _screen(dialog, 80, 200), _screen(dialog, 180, 300))
    _eventually(page, lambda: len(_saved(workspace_root)) == 3, "drawn shape")
    shape = _saved(workspace_root)[-1]
    assert shape["shape"] == "star"
    assert abs(shape["x"] - 130) < 2
    assert abs(shape["y"] - 250) < 2
    assert abs(shape.get("width", 100) - 100) < 2
    assert abs(shape.get("height", 100) - 100) < 2


def test_drag_snaps_to_the_image_and_other_layer_centres(page, workspace_root: Path) -> None:
    _write_layers(workspace_root, [{**COPY, "x": 120}, TEXT])
    _open_images(page)
    dialog = _edit_from_tile(page)
    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 235, 250))
    _eventually(
        page, lambda: (_by_id(workspace_root, "el_text") or {}).get("y", 0) > 240, "dragged text"
    )
    moved = _by_id(workspace_root, "el_text") or {}
    assert abs(moved["x"] - 240) < 1
    assert abs(moved["y"] - 250) < 2
    _drag(page, _screen(dialog, moved["x"], moved["y"]), _screen(dialog, 116, 330))
    _eventually(
        page, lambda: (_by_id(workspace_root, "el_text") or {}).get("y", 0) > 320, "second drag"
    )
    assert abs((_by_id(workspace_root, "el_text") or {})["x"] - 120) < 1


def test_a_horizontal_line_drag_keeps_the_drawn_width(page, workspace_root: Path) -> None:
    _open_images(page)
    dialog = _edit_from_tile(page)
    dialog.get_by_role("button", name="Shape (R)").click()
    dialog.get_by_role("menuitemradio", name="Line", exact=True).click()
    _drag(page, _screen(dialog, 100, 250), _screen(dialog, 300, 250))
    _eventually(page, lambda: len(_saved(workspace_root)) == 3, "drawn line")
    line = _saved(workspace_root)[-1]
    assert abs(line["width"] - 200) < 2
    assert line["height"] == 24


def test_text_shortcut_opens_styles_then_places_text_at_the_clicked_point(
    page, workspace_root: Path
) -> None:
    _open_images(page)
    dialog = _edit_from_tile(page)
    page.keyboard.press("t")
    dialog.get_by_role("heading", name="Text styles", exact=True).wait_for()
    page.mouse.click(*_screen(dialog, 100, 230))
    inline = dialog.get_by_role("textbox", name="Canvas text")
    inline.wait_for(timeout=2000)
    inline.fill("Placed here")
    inline.press("Control+Enter")
    _eventually(
        page,
        lambda: any(layer.get("text") == "Placed here" for layer in _saved(workspace_root)),
        "placed text",
    )
    placed = next(layer for layer in _saved(workspace_root) if layer.get("text") == "Placed here")
    assert abs(placed["x"] - 100) < 2
    assert abs(placed["y"] - 230) < 2
