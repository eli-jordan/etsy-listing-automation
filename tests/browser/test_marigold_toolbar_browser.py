"""The Marigold editor's toolbar through the built editor, real queue and CPU renderer."""

from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.render import load_template_config
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.calibration import CalibrationStore
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.trees import remove_tree

from tests.support.marigold import PreparationRuntime, marigold_template

pytestmark = pytest.mark.browser
ASSETS = Path(__file__).resolve().parents[2] / "src/ui/design/assets/template-cards"


@pytest.fixture
def preparation_runtime():
    return PreparationRuntime()


def replace_photos(folder, kind):
    """The template's photos replaced by real card photography: two fence
    colours, or two folded shirts side by side. Returns each placement's box."""
    for photo in folder.glob("*.png"):
        photo.unlink()
    if kind == "colour-matrix":
        for colour in ["bay", "berry"]:
            Image.open(ASSETS / f"fence-{colour}.jpg").save(folder / f"{colour}.png")
        return [[(177, 142), (305, 142), (305, 304), (177, 304)]]
    first = Image.open(ASSETS / "folded-ivory.jpg").convert("RGB")
    second = Image.open(ASSETS / "folded-yam.jpg").convert("RGB")
    pair = Image.new("RGB", (first.width * 2, first.height))
    pair.paste(first)
    pair.paste(second, (first.width, 0))
    pair.save(folder / "scene.png")
    return [
        [(132, 188), (335, 188), (335, 382), (132, 382)],
        [(588, 188), (791, 188), (791, 382), (588, 382)],
    ]


@pytest.fixture
def app_options(workspace_root: Path, preparation_runtime):
    workspace = Workspace.discover(root_override=workspace_root)
    for name in workspace.template_names(include_uncalibrated=True):
        remove_tree(workspace.template_dir(name))
    for name, kind in [("hanging-on-fence", "colour-matrix"), ("two-shirt-scene", "multiple")]:
        marigold_template(workspace_root, kind, name=name)
        config = template_state(workspace, name).require().model_dump(mode="json")
        boxes = replace_photos(workspace.template_dir(name), kind)
        targets = config["placements"] if kind == "multiple" else [config]
        for target, box in zip(targets, boxes, strict=True):
            target["bounding_box"] = [{"x": x, "y": y} for x, y in box]
        CalibrationStore(workspace).write_config(name, load_template_config(config))
    return {"preparation_runtime": preparation_runtime}


def select(page, name):
    page.locator(f".template-rail__item[data-template='{name}']").click()


def test_the_marigold_toolbar_fits_its_bar_at_desktop_widths(page):
    """Computed type and toolbar geometry."""
    page.set_viewport_size({"width": 1280, "height": 800})
    select(page, "hanging-on-fence")
    page.get_by_role("button", name="Prepare template", exact=True).wait_for()
    # The panel heading is an eyebrow, at the scale's smallest size.
    heading = page.locator(".mg-preparation h3").evaluate("el => getComputedStyle(el).fontSize")
    assert heading == page.evaluate(
        "() => getComputedStyle(document.documentElement).getPropertyValue('--text-2xs').trim()"
    )
    assert page.locator(".template-rail").get_by_text("Needs calibration", exact=False).count() == 0
    # The shared Photo warp width permits a second toolbar row at 1280px.
    # Check the responsive arrangement and clipping, rather than requiring
    # the former oversized Marigold canvas to keep every control on one row.
    for width in [1440, 1280]:
        page.set_viewport_size({"width": width, "height": 800})
        bar = page.locator(".app__preview-bar").bounding_box()
        tabs = page.get_by_role("tablist").bounding_box()
        picker = page.get_by_label("Test design", exact=True).bounding_box()
        assert bar is not None
        assert tabs is not None
        assert picker is not None
        if width == 1440:
            assert abs(tabs["y"] - picker["y"]) < 8
        else:
            assert 0 <= picker["y"] - (tabs["y"] + tabs["height"]) < 12
            picker_group = page.locator(".app__preview-bar .design-picker").bounding_box()
            assert picker_group is not None
            assert abs(tabs["x"] - picker_group["x"]) < 1
        for control in page.locator(".app__preview-bar > *").all():
            bounds = control.bounding_box()
            assert bounds is not None
            assert bar["x"] <= bounds["x"]
            assert bounds["x"] + bounds["width"] <= bar["x"] + bar["width"]
            assert bar["y"] <= bounds["y"]
            assert bounds["y"] + bounds["height"] <= bar["y"] + bar["height"]
        assert page.locator(".app__header").bounding_box()["height"] < 65
