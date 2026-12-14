"""The image editor's canvas, selection panels and saved layers through the built SPA."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest
import yaml

from tests.support.browser import eventually, listing_yaml, open_listing
from tests.support.builders import FIXTURE_LISTING, edit_listing, write_sample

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


def _layer_file(root: Path) -> Path:
    return root / "listings" / FIXTURE_LISTING / "layers" / f"{ENTRY}.yaml"


@pytest.fixture
def screenshots(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return tmp_path_factory.mktemp("image-editor-screens")


def _write_layers(root: Path, layers: list[dict[str, Any]]) -> None:
    path = _layer_file(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(yaml.safe_dump({"layers": layers}, sort_keys=False).encode())


def _saved(root: Path) -> list[dict[str, Any]]:
    if not _layer_file(root).is_file():
        return []
    layers: list[dict[str, Any]] = yaml.safe_load(_layer_file(root).read_text("utf-8"))["layers"]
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
    page, workspace_root: Path
) -> None:
    _open_images(page)
    dialog = _edit_from_tile(page)
    elsewhere = [COPY, {**TEXT, "text": "Changed elsewhere"}]
    _write_layers(workspace_root, elsewhere)

    _drag(page, _screen(dialog, 240, 150), _screen(dialog, 300, 200))

    dialog.get_by_text("changed somewhere else").wait_for()
    assert _saved(workspace_root) == elsewhere
    dialog.get_by_role("button", name="Keep mine").click()
    _eventually(page, lambda: (_by_id(workspace_root, "el_text") or {}).get("x") != 240, "mine")
    assert (_by_id(workspace_root, "el_text") or {})["text"] == "Hello"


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
