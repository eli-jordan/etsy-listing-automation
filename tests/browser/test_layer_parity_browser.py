"""Parity of the Node layer renderer with the browser (plan, PR 2; P6): the prototype's
``parity.py`` rule on the synthetic scenes. Konva's browser build on Chrome's canvas
(``dist-renderer/parity.js``) and the Node renderer on @napi-rs/canvas build identical Konva trees
from the same request, and their pixels differ only along anti-aliased edges: no pixel over the
tolerance whose whole 5 x 5 neighbourhood is over it too. The image editor's react-konva
interpreter (``SpecNode``, PR 5a) builds that same tree too."""

from __future__ import annotations

import base64
import io
import mimetypes
import os
import sys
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
ARTIFACTS_ENV_VAR = "ETSY_LISTINGS_LAYER_PARITY_ARTIFACTS"
"""Where a failing scene leaves its Node, Chrome and difference PNGs; CI uploads the folder."""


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


UNHINTED = ["--font-render-hinting=none"]
"""Chromium on Linux hints fonts by default: it rounds glyph advances and snaps glyph origins to
whole pixels, so letter-spaced and curved text (both drawn glyph by glyph) drift a pixel or more
from napi-skia, which lays text out unhinted, as Chrome on Windows and macOS does. Unhinted, all
three agree. Other platforms ignore the flag."""


@pytest.fixture(scope="module")
def unhinted_chromium(browser_type):
    launcher = getattr(browser_type, "browser_type", None)
    if launcher is None:  # pragma: no cover -- the single-process fallback has no launcher
        yield browser_type
        return
    browser = launcher.launch(args=UNHINTED)
    yield browser
    browser.close()


@pytest.fixture
def parity_page(unhinted_chromium, prerequisite_missing):
    if not PARITY_BUNDLE.is_file():
        prerequisite_missing(f"{PARITY_BUNDLE} is absent -- run `npm run build` in src/ui")
    context = unhinted_chromium.new_context(viewport={"width": 800, "height": 600})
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
    page.wait_for_function("typeof window.renderLayersEditor === 'function'")
    yield page, served
    context.close()


MAC_STROKE = pytest.mark.xfail(
    sys.platform == "darwin",
    reason="Chrome on macOS strokes outlined text thinner than napi-skia; the deploy render "
    "is Node's, so only the editor preview differs",
    strict=False,
)


@pytest.mark.parametrize(
    "name",
    [
        pytest.param(name, marks=MAC_STROKE) if name == "elements" else name
        for name in sorted(SCENES)
    ],
)
def test_node_and_browser_draw_the_same_scene(
    name: str, layer_renderer: LayerRenderer, parity_page, tmp_path: Path
) -> None:
    page, served = parity_page
    job = jobs(tmp_path / "pictures")[name]
    node = layer_renderer.render(job, tmp_path / "node.png", tree=True)
    request, files = _served(job)
    served.update(files)

    chrome = page.evaluate("(request) => window.renderLayers(request)", request)

    # Exact: both interpreters built the same Konva tree from the same description.
    assert chrome["tree"] == node
    editor = page.evaluate("(request) => window.renderLayersEditor(request)", request)
    assert editor["tree"] == node
    png = base64.b64decode(chrome["png"].split(",", 1)[1])
    browser = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"), dtype=np.int16)
    with Image.open(tmp_path / "node.png") as rendered:
        drawn = np.asarray(rendered.convert("RGB"), dtype=np.int16)
    difference = np.abs(drawn - browser).max(axis=2)
    mask = solid(difference > TOLERANCE)
    blocks = int(mask.sum())
    edges = float((difference > TOLERANCE).mean() * 100)
    if blocks:
        _keep(name, drawn, browser, difference)
    assert blocks == 0, (
        f"{name}: {blocks} px differ in solid blocks ({edges:.3f} % on edges, max "
        f"{int(difference.max())}) within x, y {_bounds(mask)}"
    )


def _bounds(mask: np.ndarray) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(mask)
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


def _keep(name: str, drawn: np.ndarray, browser: np.ndarray, difference: np.ndarray) -> None:
    folder = os.environ.get(ARTIFACTS_ENV_VAR)
    if not folder:
        return
    out = Path(folder)
    out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(drawn.astype(np.uint8)).save(out / f"{name}.node.png")
    Image.fromarray(browser.astype(np.uint8)).save(out / f"{name}.chrome.png")
    Image.fromarray(np.clip(difference * 8, 0, 255).astype(np.uint8)).save(out / f"{name}.diff.png")
