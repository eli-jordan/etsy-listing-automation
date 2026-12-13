"""The real Node layer renderer over its protocol (technical design, *Tests* -> *Renderer*):
versions, reference issues without drawing, and a render's pixels, through one warm worker."""

from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.layers.renderer import LayerRenderer, LayerRenderError, LayerScene

from tests.support.layer_scenes import BADGE, SIZE, jobs

pytestmark = pytest.mark.layers_node


def test_version_names_the_pinned_packages(layer_renderer: LayerRenderer) -> None:
    version = layer_renderer.version()
    assert version["konva"] == "10.14.0"
    assert version["canvas"] == "1.2.1"
    assert len(version["renderer"]) == 64


def test_issues_evaluate_references_without_drawing(layer_renderer: LayerRenderer) -> None:
    text = {"id": "t", "type": "text", "text": "{listing.field.missing}", "x": 1, "y": 1}
    copy = {"id": "c", "type": "component", "component": "nope", "x": 1, "y": 1}

    issues = layer_renderer.issues(LayerScene(layers=[text, copy], components=[BADGE], context={}))

    assert {(i["level"], i.get("node")) for i in issues} == {("warning", "t"), ("error", "c")}


def test_render_draws_the_base_and_the_layers_and_stays_warm(
    layer_renderer: LayerRenderer, tmp_path: Path
) -> None:
    job = jobs(tmp_path / "pictures")["sticker"]
    out = tmp_path / "sticker.png"

    layer_renderer.render(job, out)
    pid = layer_renderer.pid
    layer_renderer.render(job, tmp_path / "again.png")

    assert layer_renderer.pid == pid
    with Image.open(out) as png, Image.open(job.base) as base:  # type: ignore[arg-type]  # -- the scene has a base
        assert png.size == SIZE
        assert png.getpixel((5, 5)) == (*base.convert("RGB").getpixel((5, 5)), 255)
        assert png.getpixel((256, 256)) != png.getpixel((5, 5))


def test_a_missing_picture_is_refused_and_the_worker_answers_the_next_job(
    layer_renderer: LayerRenderer, tmp_path: Path
) -> None:
    job = jobs(tmp_path / "pictures")["elements"]
    without = type(job)(job.size, job.base, job.scene, assets={}, fonts=job.fonts)

    with pytest.raises(LayerRenderError, match="No file was given for the picture"):
        layer_renderer.render(without, tmp_path / "x.png")

    assert layer_renderer.render(job, tmp_path / "ok.png").issues == []


def test_build_stage_turns_a_description_into_its_konva_tree(
    layer_renderer: LayerRenderer, tmp_path: Path
) -> None:
    """The core's ``buildStage`` on konva/napi-backend (untested in PR 2a, which had no canvas
    backend): the base, a shape, a centred wrapped text, a fitted picture and a component copy's
    group, in order, with the geometry ``describe`` and ``finish`` give them."""
    job = jobs(tmp_path / "pictures")["elements"]
    scene = LayerScene(
        layers=[
            next(layer for layer in job.scene.layers if layer["id"] == lid)
            for lid in ("rect", "plain", "photo")
        ]
        + [{"id": "copy", "type": "component", "component": "badge", "x": 100, "y": 120}],
        components=[BADGE],
        context=job.scene.context,
    )

    tree = layer_renderer.render(
        type(job)(job.size, job.base, scene, job.assets, job.fonts), tmp_path / "t.png", tree=True
    ).tree

    assert tree is not None
    assert [(n["className"], n["attrs"].get("id")) for n in tree] == [
        ("Image", "background"),
        ("Rect", "rect"),
        ("Text", "plain"),
        ("Image", "photo"),
        ("Group", "copy"),
    ]
    background, rect, text, photo, group = tree
    assert background["image"] == [512, 512]
    assert rect["attrs"]["offsetX"] == 45
    assert rect["attrs"]["cornerRadius"] == 12
    assert text["attrs"]["offsetX"] == 220  # anchor: centre, measured by finish()
    assert text["attrs"]["fontFamily"] == "Pacifico"
    # cover: the 300 x 200 photo cropped to the box's 4:3, 30 % from the left
    assert photo["image"] == [300, 200]
    assert photo["attrs"]["cropWidth"] == pytest.approx(266.667, abs=0.001)
    assert photo["attrs"]["cropHeight"] == 200
    assert photo["attrs"]["cropX"] == pytest.approx(10, abs=0.001)
    assert group["attrs"]["offsetX"] == 120
    assert [c["attrs"]["id"] for c in group["children"]] == ["copy/disc", "copy/icon", "copy/label"]
    assert group["children"][1]["image"] == [1024, 1024]  # SVGs rasterise at a fixed 1024
