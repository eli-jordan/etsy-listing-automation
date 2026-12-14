"""Graphic component definitions, linked image copies and their detached saved content."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.layers.fonts import using_font_client
from etsy_listings.core.layers.renderer import using_renderer

from tests.support.browser import eventually, open_listing
from tests.support.builders import FIXTURE_LISTING, offline_context
from tests.support.google_fonts import PACIFICO, FakeGoogleFonts, metadata_family

pytestmark = pytest.mark.browser
ENTRY = "flat-lay-01-ivory"


@pytest.fixture
def app_options() -> dict[str, Any]:
    return {"context_factory": offline_context}


@pytest.fixture(autouse=True)
def component_fonts(no_font_downloads) -> Iterator[None]:
    fake = FakeGoogleFonts(
        files={
            (family, weight): PACIFICO.read_bytes()
            for family in ("Montserrat", "Caveat")
            for weight in (400, 700)
        },
        metadata=[metadata_family("Montserrat", 1, ["400", "700"])],
    )
    with fake.client() as client, using_font_client(client):
        yield


@pytest.fixture
def real_layers(layer_renderer) -> Iterator[None]:
    with using_renderer(layer_renderer):
        yield


def _component(root: Path) -> dict[str, Any]:
    files = list((root / "graphic-components").glob("*.yaml"))
    return yaml.safe_load(files[0].read_text("utf-8")) if files else {}


def _saved_layers(root: Path) -> list[dict[str, Any]]:
    file = root / "listings" / FIXTURE_LISTING / "layers" / f"{ENTRY}.yaml"
    return yaml.safe_load(file.read_text("utf-8"))["layers"] if file.exists() else []


def _saved(page, root: Path, caption: str) -> None:
    eventually(
        page,
        lambda: (
            _component(root).get("variables", {}).get("variable_1", {}).get("default") == caption
        ),
        "component default saved",
    )


def test_component_creation_edit_link_and_delete_keep_the_image(
    page, calibrator_server: str, workspace_root: Path, tmp_path: Path, real_layers
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(f"{calibrator_server}/graphic-components")
    page.get_by_role("button", name="New component", exact=True).click()
    dialog = page.get_by_role("dialog", name="Component editor")
    dialog.get_by_label("Component name", exact=True).fill("Pet greeting")
    dialog.get_by_role("button", name="+ Add", exact=True).click()
    dialog.get_by_role("group", name="New variable kind").get_by_role(
        "button", name="Text", exact=True
    ).click()
    dialog.get_by_role("textbox", name="Text 1 default", exact=True).fill("Hello pets")
    _saved(page, workspace_root, "Hello pets")
    page.screenshot(path=str(tmp_path / "08-component-variables.png"))
    dialog.get_by_role("button", name="Text (T)", exact=True).click()
    dialog.get_by_role("textbox", name="Canvas text").press("Control+Enter")
    dialog.get_by_role("button", name="Use a reference for Content", exact=True).click()
    page.get_by_role("option", name="Text 1", exact=False).click()
    dialog.get_by_role("button", name="Deselect layer", exact=True).click()
    eventually(
        page,
        lambda: any(
            el.get("text") == "Your text{var.variable_1}"
            for el in _component(workspace_root).get("elements", [])
        ),
        "bound component element saved",
    )
    page.screenshot(path=str(tmp_path / "09-component-layers.png"))
    dialog.get_by_role("button", name="Close", exact=True).click()
    page.screenshot(path=str(tmp_path / "07-component-library.png"))
    open_listing(page, tab="Listing Images")
    tile = page.locator(".rtile").filter(
        has=page.get_by_role("img", name="flat-lay-01 · ivory", exact=True)
    )
    tile.hover()
    tile.get_by_role("button", name="Edit flat-lay-01 · ivory", exact=True).click()
    image = page.get_by_role("dialog", name="Image editor")
    image.get_by_role("button", name="Add component (L)", exact=True).click()
    image.get_by_role("button", name="Add Pet greeting", exact=True).click()
    eventually(
        page,
        lambda: any(el.get("type") == "component" for el in _saved_layers(workspace_root)),
        "linked copy saved",
    )
    before = image.locator(".layer-canvas canvas").first.screenshot()
    image.get_by_role("link", name="Edit component", exact=True).click()
    editor = page.get_by_role("dialog", name="Component editor")
    editor.get_by_role("textbox", name="Text 1 default", exact=True).fill("Hello world")
    _saved(page, workspace_root, "Hello world")
    editor.get_by_role("button", name="Close", exact=True).click()
    image = page.get_by_role("dialog", name="Image editor")
    eventually(
        page,
        lambda: image.locator(".layer-canvas canvas").first.screenshot() != before,
        "copy follows definition",
    )
    image.get_by_role("button", name="Close", exact=True).click()
    page.goto(f"{calibrator_server}/graphic-components")
    page.get_by_role("button", name="Delete Pet greeting", exact=True).click()
    page.get_by_role("button", name="Delete component", exact=True).click()
    eventually(
        page,
        lambda: not list((workspace_root / "graphic-components").glob("*.yaml")),
        "component deleted",
    )
    layers = _saved_layers(workspace_root)
    assert layers
    assert all(layer["type"] != "component" for layer in layers)
    assert any(layer.get("text") == "Your textHello world" for layer in layers)
    assert all(layer.get("groupId") for layer in layers)
