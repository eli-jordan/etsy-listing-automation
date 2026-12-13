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
