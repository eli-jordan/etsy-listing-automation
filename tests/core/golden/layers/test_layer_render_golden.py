"""Goldens for the Node layer renderer (plan, PR 2): the synthetic scenes drawn by the real
renderer, PNG encoded by Pillow, within ``assert_matches_golden``'s tolerance of 3 per channel
on Windows and ubuntu."""

from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.layers.renderer import LayerRenderer

from tests.support.layer_scenes import SCENES, jobs

GOLDENS = Path(__file__).parent / "goldens"

pytestmark = pytest.mark.layers_node


@pytest.mark.parametrize("name", sorted(SCENES))
def test_layer_scene_golden(
    name: str, layer_renderer: LayerRenderer, assert_matches_golden, tmp_path: Path
) -> None:
    out = tmp_path / f"{name}.png"

    result = layer_renderer.render(jobs(tmp_path / "pictures")[name], out)

    assert result.issues == []
    with Image.open(out) as rendered:
        assert_matches_golden(rendered.convert("RGBA"), GOLDENS / f"{name}.png")
