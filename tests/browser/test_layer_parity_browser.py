"""Parity of the Node layer renderer with the browser (plan, PR 2; P6): the prototype's
``parity.py`` rule on the synthetic scenes. Konva's browser build on Chrome's canvas
(``dist-renderer/parity.js``) and the Node renderer on @napi-rs/canvas build identical Konva trees
from the same request, and their pixels differ only along anti-aliased edges: no pixel over the
tolerance whose whole 5 x 5 neighbourhood is over it too."""

from __future__ import annotations

import base64
import io
import mimetypes
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image

from etsy_listings.core.layers.renderer import LayerRenderer, RenderJob

from tests.support.layer_scenes import SCENES, jobs

pytestmark = [pytest.mark.browser, pytest.mark.layers_node]

PARITY_BUNDLE = Path(__file__).parents[2] / "src" / "ui" / "dist-renderer" / "parity.js"
ORIGIN = "http://layers.test"
TOLERANCE = 3  # per channel
BLOCK = 5  # a real difference (wrap, place, size, colour, a missing glyph) covers solid blocks


def solid(mask: np.ndarray) -> np.ndarray:
    """Pixels whose whole BLOCK x BLOCK neighbourhood differs (a binary erosion)."""
    out = mask.copy()
    r = BLOCK // 2
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out &= np.roll(np.roll(mask, dy, axis=0), dx, axis=1)
    return out


def _served(job: RenderJob) -> tuple[dict[str, Any], dict[str, Path]]:
    """The job as the browser asks for it, every file at a URL on one origin."""
    files: dict[str, Path] = {}

    def url(path: Path) -> str:
        address = f"{ORIGIN}/files/{len(files)}/{path.name}"
        files[address] = path
        return address

    assert job.base is not None
    request = {
        "size": {"width": job.size[0], "height": job.size[1]},
        "base": url(job.base),
        **job.scene.request(),
        "assets": {src: url(path) for src, path in job.assets.items()},
        "fonts": [{"family": f.family, "weight": f.weight, "file": url(f.file)} for f in job.fonts],
    }
    return request, files


@pytest.fixture
def parity_page(browser_type, prerequisite_missing):
    if not PARITY_BUNDLE.is_file():
        prerequisite_missing(f"{PARITY_BUNDLE} is absent -- run `npm run build` in src/ui")
    context = browser_type.new_context(viewport={"width": 800, "height": 600})
    page = context.new_page()
    served: dict[str, Path] = {
        f"{ORIGIN}/parity.js": PARITY_BUNDLE,
    }

    def fulfil(route) -> None:
        address = route.request.url
        if address == f"{ORIGIN}/":
            html = f'<!doctype html><body><script type="module" src="{ORIGIN}/parity.js"></script>'
            route.fulfill(status=200, content_type="text/html", body=html)
        elif address in served:
            kind = mimetypes.guess_type(address)[0] or "application/octet-stream"
            if address.endswith(".js"):
                kind = "text/javascript"
            route.fulfill(status=200, content_type=kind, body=served[address].read_bytes())
        else:
            route.fulfill(status=404, body="")

    page.route(f"{ORIGIN}/**", fulfil)
    page.goto(f"{ORIGIN}/")
    page.wait_for_function("typeof window.renderLayers === 'function'")
    yield page, served
    context.close()


@pytest.mark.parametrize("name", sorted(SCENES))
def test_node_and_browser_draw_the_same_scene(
    name: str, layer_renderer: LayerRenderer, parity_page, tmp_path: Path
) -> None:
    page, served = parity_page
    job = jobs(tmp_path / "pictures")[name]
    node = layer_renderer.render(job, tmp_path / "node.png", tree=True)
    request, files = _served(job)
    served.update(files)

    chrome = page.evaluate("(request) => window.renderLayers(request)", request)

    assert chrome["issues"] == node.issues
    # Exact: both interpreters built the same Konva tree from the same description.
    assert chrome["tree"] == node.tree
    png = base64.b64decode(chrome["png"].split(",", 1)[1])
    browser = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"), dtype=np.int16)
    with Image.open(tmp_path / "node.png") as rendered:
        drawn = np.asarray(rendered.convert("RGB"), dtype=np.int16)
    difference = np.abs(drawn - browser).max(axis=2)
    blocks = int(solid(difference > TOLERANCE).sum())
    edges = float((difference > TOLERANCE).mean() * 100)
    assert blocks == 0, f"{name}: {blocks} px differ in solid blocks ({edges:.3f} % on edges)"
