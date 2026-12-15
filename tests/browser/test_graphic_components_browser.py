"""Graphic components through the built SPA: made, used on an image, changed and deleted."""

import re
from collections.abc import Iterator
from io import BytesIO
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import yaml
from PIL import Image, ImageChops

from etsy_listings.core.layers.fonts import using_font_client
from etsy_listings.core.layers.renderer import using_renderer

from tests.support.browser import eventually, open_listing, origin
from tests.support.builders import FIXTURE_LISTING, offline_context
from tests.support.google_fonts import PACIFICO, FakeGoogleFonts, metadata_family
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser
ENTRY, LABEL = "flat-lay-01-ivory", "flat-lay-01 · ivory"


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


def _component_file(root: Path) -> Path | None:
    return next((root / "graphic-components").glob("*.yaml"), None)


def _component(root: Path) -> dict[str, Any]:
    file = _component_file(root)
    return read_workspace_yaml(file) if file else {}


def _variables(root: Path) -> dict[str, Any]:
    variables: dict[str, Any] = _component(root).get("variables", {})
    return variables


def _saved_layers(root: Path) -> list[dict[str, Any]]:
    file = root / "listings" / FIXTURE_LISTING / "layers" / f"{ENTRY}.yaml"
    return read_workspace_yaml(file)["layers"] if file.exists() else []


def _tile(page):
    return page.locator(".rtile").filter(has=page.get_by_role("img", name=LABEL, exact=True))


def _open_image(page):
    open_listing(page, tab="Listing Images")
    _tile(page).hover()
    _tile(page).get_by_role("button", name=f"Edit {LABEL}", exact=True).click()
    return _ready(page, "Image editor")


def _ready(page, name: str):
    dialog = page.get_by_role("dialog", name=name)
    dialog.locator(".layer-canvas[data-ready='true']").wait_for(state="attached")
    return dialog


def _rendered(page) -> Image.Image:
    """The image as the server renders it, which is what Etsy gets."""
    open_listing(page, tab="Listing Images")
    src = _tile(page).get_by_role("img", name=LABEL, exact=True).get_attribute("src")
    response = page.request.get(f"{origin(page)}{src}")
    assert response.ok, response.text()
    return Image.open(BytesIO(response.body())).convert("RGB")


def _difference(one: Image.Image, other: Image.Image) -> int:
    """The largest change of any channel of any pixel."""
    return int(np.asarray(ImageChops.difference(one, other)).max())


def _new_component(page, root: Path):
    """A component named Pet greeting holding one text bound to its Text variable."""
    page.goto(f"{origin(page)}/graphic-components")
    page.get_by_role("button", name="New component", exact=True).click()
    dialog = _ready(page, "Component editor")
    dialog.get_by_label("Component name", exact=True).fill("Pet greeting")
    dialog.get_by_role("button", name="+ Add", exact=True).click()
    dialog.get_by_role("group", name="New variable kind").get_by_role(
        "button", name="Text", exact=True
    ).click()
    dialog.get_by_role("textbox", name="Text 1 default", exact=True).fill("Hello pets")
    dialog.get_by_role("button", name="Text (T)", exact=True).click()
    dialog.get_by_role("textbox", name="Canvas text").press("Control+Enter")
    dialog.get_by_role("button", name="Use a reference for Content", exact=True).click()
    page.get_by_role("option", name="Text 1", exact=False).click()
    dialog.get_by_role("button", name="Deselect layer", exact=True).click()
    eventually(
        page,
        lambda: (
            _component(root).get("name") == "Pet greeting"
            and [el["text"] for el in _component(root).get("elements", [])]
            == ["Your text{var.variable_1}"]
        ),
        "the bound component",
    )
    return dialog


@pytest.mark.layers_node
def test_an_image_follows_its_component_and_keeps_its_look_when_it_is_deleted(
    page, calibrator_server: str, workspace_root: Path, real_layers
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(calibrator_server)
    _new_component(page, workspace_root).get_by_role("button", name="Close", exact=True).click()
    card = page.get_by_role("article", name="Pet greeting")
    card.get_by_text("1 variable · Not used yet").wait_for()
    bare = _rendered(page)

    image = _open_image(page)
    image.get_by_role("button", name="Add component (L)", exact=True).click()
    image.get_by_role("button", name="Add Pet greeting", exact=True).click()
    image.get_by_role("textbox", name="Text 1", exact=True).fill("Hello Rocky")
    eventually(
        page,
        lambda: (
            [layer.get("values") for layer in _saved_layers(workspace_root)]
            == [{"variable_1": "Hello Rocky"}]
        ),
        "the copy with its own value",
    )

    image.get_by_role("link", name="Edit component", exact=True).click()
    editor = _ready(page, "Component editor")
    definition = _component(workspace_root)
    editor.get_by_role("button", name=f"Preview on: {FIXTURE_LISTING} · {LABEL}").click()
    editor.get_by_role("button", name="flat-lay-01 · moss", exact=True).click()
    editor.get_by_role("button", name=re.compile("Preview on: .* moss$")).wait_for()
    editor.get_by_role("textbox", name="Name of Text 1", exact=True).fill("Greeting")
    editor.get_by_role("textbox", name="Name of Text 1", exact=True).press("Enter")
    editor.get_by_role("button", name="Close", exact=True).click()

    image = _ready(page, "Image editor")
    assert image.get_by_role("textbox", name="Greeting", exact=True).inner_text() == "Hello Rocky"
    assert list(_variables(workspace_root)) == ["greeting"]
    assert _component(workspace_root)["size"] == definition["size"]
    assert [layer["values"] for layer in _saved_layers(workspace_root)] == [
        {"greeting": "Hello Rocky"}
    ]
    before = _rendered(page)
    assert _difference(bare, before) > 60

    page.goto(f"{calibrator_server}/graphic-components")
    card.get_by_text("1 variable · Used on 1 image").wait_for()
    card.get_by_role("link", name="Edit", exact=True).click()
    editor = _ready(page, "Component editor")
    editor.get_by_role("button", name="Your textGreeting", exact=True).click()
    content = editor.get_by_role("textbox", name="Content", exact=True)
    content.fill("Meet {var.greeting}")
    editor.get_by_role("button", name="Close", exact=True).click()
    card.wait_for()
    after = _rendered(page)
    assert _difference(before, after) > 60

    page.goto(f"{calibrator_server}/graphic-components")
    page.get_by_role("button", name="Delete Pet greeting", exact=True).click()
    confirm = page.get_by_role("dialog", name="Delete Pet greeting?")
    confirm.get_by_text("It’s used on 1 image.").wait_for()
    confirm.get_by_role("button", name="Delete", exact=True).click()
    page.get_by_text("No graphic components yet").wait_for()

    assert _component_file(workspace_root) is None
    assert [(layer["type"], layer["text"]) for layer in _saved_layers(workspace_root)] == [
        ("text", "Meet Hello Rocky")
    ]
    assert _difference(after, _rendered(page)) <= 2
    _open_image(page).get_by_role("button", name="Meet Hello Rocky", exact=True).wait_for()


def test_a_component_changed_elsewhere_is_never_overwritten_unasked(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    page.set_viewport_size({"width": 1440, "height": 900})
    page.goto(calibrator_server)
    editor = _new_component(page, workspace_root)
    file = _component_file(workspace_root)
    assert file is not None
    file.write_bytes(yaml.safe_dump({**_component(workspace_root), "name": "Theirs"}).encode())

    editor.get_by_label("Component name", exact=True).fill("Mine")
    theirs = editor.get_by_role("button", name="Use theirs")
    theirs.wait_for()
    box = theirs.bounding_box()
    panel = editor.get_by_role("complementary", name="Layer settings").bounding_box()
    assert box["x"] + box["width"] < panel["x"]
    assert _component(workspace_root)["name"] == "Theirs"
    theirs.click()

    editor.get_by_role("heading", name="Theirs").wait_for()
    assert editor.get_by_label("Component name", exact=True).input_value() == "Theirs"
    assert _component(workspace_root)["name"] == "Theirs"
