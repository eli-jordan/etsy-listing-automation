"""A gallery entry's scene with its layers drawn over it, for ``scene-preview?layers=1``
(technical design, *API*): the picture the Images tab's tiles show.

Layers are placed in the scene's own pixels, so they are drawn over the full-size scene, as
the render stage draws them, and a smaller picture is shrunk from that.
"""

from __future__ import annotations

import tempfile
from io import BytesIO
from pathlib import Path

from PIL import Image

from etsy_listings.core.application.scene_previews import RenderedScene, SceneFrame, ScenePicture
from etsy_listings.core.config.media import layered_entries
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.layers.renderer import LayerRenderError, RenderJob, shared_renderer
from etsy_listings.core.layers.scenes import EntryLayers, EntryPreparer, digest
from etsy_listings.core.workspace.workspace import Workspace


class LayersNotDrawnError(RefusedError):
    """The layers have problems, or the renderer failed. The bare scene isn't answered in their
    place: the page shows it itself, and says so."""


def drawable_layers(workspace: Workspace, listing: str, entry_id: str | None) -> EntryLayers | None:
    """``None`` for an entry without layers, which is its bare scene."""
    entries = layered_entries(workspace.load_listing(listing).media)
    found = next(((position, e) for position, e in entries if e.id == entry_id), None)
    prepared = None if found is None else EntryPreparer(workspace, listing)(*found)
    if prepared is not None and prepared.problems:
        raise LayersNotDrawnError(" ".join(prepared.problems))
    return prepared


def _png(picture: ScenePicture) -> bytes:
    if isinstance(picture, RenderedScene):
        return picture.png
    buffer = BytesIO()
    picture.image.save(buffer, format="PNG")
    return buffer.getvalue()


def with_layers(prepared: EntryLayers, picture: ScenePicture) -> ScenePicture:
    """``picture`` is the entry's full-size scene."""
    renderer = shared_renderer()
    with tempfile.TemporaryDirectory(prefix="layer-preview-") as folder:
        base, out = Path(folder) / "scene.png", Path(folder) / "layers.png"
        base.write_bytes(_png(picture))
        with Image.open(base) as scene:
            size = scene.size
        job = RenderJob(size, base, prepared.scene, prepared.assets, prepared.fonts)
        try:
            renderer.render(job, out)
        except LayerRenderError as exc:
            raise LayersNotDrawnError(str(exc)) from exc
        if isinstance(picture, SceneFrame):
            with Image.open(out) as drawn:
                return SceneFrame(drawn.copy(), interactive=picture.interactive)
        identity = digest(
            {
                "scene": picture.render_identity,
                "layers": prepared.scene.request(),
                "renderer": renderer.identity(),
                "files": sorted(
                    (str(p), p.stat().st_mtime_ns)
                    for p in [*prepared.assets.values(), *(f.file for f in prepared.fonts)]
                ),
            }
        )
        return RenderedScene(png=out.read_bytes(), render_identity=identity)


def shrunk(picture: ScenePicture, max_edge: int) -> SceneFrame:
    """The editor-scale picture of a full-size one."""
    if isinstance(picture, SceneFrame):
        image = picture.image.copy()
    else:
        with Image.open(BytesIO(picture.png)) as decoded:
            image = decoded.convert("RGB")
    image.thumbnail((max_edge, max_edge))
    return SceneFrame(image, interactive=isinstance(picture, SceneFrame) and picture.interactive)
