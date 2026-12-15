"""A gallery entry's scene with its layers drawn over it, for ``scene-preview?layers=1``
(technical design, *API*): the picture the Images tab's tiles show."""

from __future__ import annotations

import tempfile
from collections.abc import Callable
from io import BytesIO
from pathlib import Path

from PIL import Image

from etsy_listings.core.application.scene_previews import RenderedScene, SceneFrame, ScenePicture
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.layers.images import BrokenLayers, DrawableLayers, digest
from etsy_listings.core.layers.renderer import LayerRenderError


class LayersNotDrawnError(RefusedError):
    """The layers have problems, or the renderer failed. The bare scene isn't answered in their
    place: the page shows it itself, and says so."""


def layered_scene(
    image: BrokenLayers | DrawableLayers,
    full_scene: Callable[[], ScenePicture],
    *,
    max_edge: int | None,
) -> ScenePicture:
    """``image``'s layers over its full-size scene, shrunk to ``max_edge`` when given. An image
    that can't be drawn is refused before its scene is made."""
    if isinstance(image, BrokenLayers):
        raise LayersNotDrawnError(" ".join(image.problems))
    picture = _drawn_over(full_scene(), image)
    return picture if max_edge is None else _shrunk(picture, max_edge)


def _png(picture: ScenePicture) -> bytes:
    if isinstance(picture, RenderedScene):
        return picture.png
    buffer = BytesIO()
    picture.image.save(buffer, format="PNG")
    return buffer.getvalue()


def _drawn_over(picture: ScenePicture, image: DrawableLayers) -> ScenePicture:
    with tempfile.TemporaryDirectory(prefix="layer-preview-") as folder:
        base, out = Path(folder) / "scene.png", Path(folder) / "layers.png"
        base.write_bytes(_png(picture))
        try:
            image.draw(base, out)
        except LayerRenderError as exc:
            raise LayersNotDrawnError(str(exc)) from exc
        if isinstance(picture, SceneFrame):
            with Image.open(out) as drawn:
                return SceneFrame(drawn.copy(), interactive=picture.interactive)
        identity = digest({"scene": picture.render_identity, **image.drawn()})
        return RenderedScene(png=out.read_bytes(), render_identity=identity)


def _shrunk(picture: ScenePicture, max_edge: int) -> SceneFrame:
    """The editor-scale picture of a full-size one."""
    if isinstance(picture, SceneFrame):
        image = picture.image.copy()
    else:
        with Image.open(BytesIO(picture.png)) as decoded:
            image = decoded.convert("RGB")
    image.thumbnail((max_edge, max_edge))
    return SceneFrame(image, interactive=isinstance(picture, SceneFrame) and picture.interactive)
