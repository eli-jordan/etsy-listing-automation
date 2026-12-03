"""One design file on a mockup template, at a chosen position and colour: the
picture behind the shared mockup picker (technical design, *Proof mockup*).
The listing's proof mockup prints a sample proof and an order's mockup prints
one of the order's versions, so the design is named by its workspace path
rather than by a listing."""

from __future__ import annotations

import hashlib
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from PIL import Image
from pydantic import TypeAdapter, ValidationError

from etsy_listings.core.application.scene_previews import SceneFrame, SceneLayers, saved_scene
from etsy_listings.core.config.template_positions import (
    BoxPosition,
    PlacementPositions,
    layer_boxes,
)
from etsy_listings.core.imaging.cutout import cut_out
from etsy_listings.core.render.config import LayerBoxes
from etsy_listings.core.workspace.workspace import InvalidNameError, Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.imagecache import LIVE_ARTWORK_EDGE, PREVIEW_IMAGES
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.scene_responses import PreviewScale, scene_response

router = APIRouter(prefix="/api/mockup-preview", tags=["mockup-preview"])

_POSITION: TypeAdapter[BoxPosition | PlacementPositions] = TypeAdapter(
    BoxPosition | PlacementPositions
)
_DESIGN_REFUSALS = {
    404: "No such design file, template or colour photo",
    422: "A design that is not an order's picture or a listing's image, or a malformed position",
}


def _design_file(request: Request, design: Annotated[str, Query()]) -> Path:
    """``design`` as :meth:`Workspace.mockup_design` allows it, as a file that exists, and
    cut off its key colour when it has no transparency of its own."""
    workspace: Workspace = app_state.workspace(request)
    try:
        path = workspace.mockup_design(design)
    except InvalidNameError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not path.is_file():
        raise HTTPException(status_code=404, detail=f"no design file {design!r}")
    return _printable(workspace, path)


def _printable(workspace: Workspace, path: Path) -> Path:
    """The design agent's versions and a style reference sit on a flat key colour, which
    fulfilment cuts out before printing (``fulfilment.py``, step 2). The preview prints that
    cutout, kept in the cache per file version."""
    try:
        with Image.open(path) as image:
            if image.mode == "RGBA":
                return path
    except OSError as exc:
        raise HTTPException(status_code=422, detail=f"not a readable image: {exc}") from exc
    stat = path.stat()
    key = hashlib.sha256(f"{path}|{stat.st_mtime_ns}|{stat.st_size}".encode()).hexdigest()
    cut = workspace.cache(_CUTOUTS, f"{key[:32]}.png")
    if not cut.is_file():
        # The picker asks for several previews of one design at once: each request cuts into a
        # file of its own, and the first to finish wins.
        partial = cut.with_name(f"{cut.stem}.{uuid.uuid4().hex}.part.png")
        try:
            cut_out(path, partial)
        except ValueError as exc:
            raise HTTPException(
                status_code=422, detail=f"{path.name} has no transparency and {exc}"
            ) from exc
        try:
            partial.replace(cut)
        except OSError:
            if not cut.is_file():
                raise
            partial.unlink(missing_ok=True)
    return cut


_CUTOUTS = "mockup-cutouts"


@dataclass(frozen=True)
class MockupPreviewQuery:
    colour: str | None = None
    scale: PreviewScale = "full"
    position: str | None = None
    """A ``template_positions`` entry as JSON; absent prints at the template's own boxes."""


def _boxes(position: str | None, template: str) -> LayerBoxes:
    if position is None:
        return {}
    try:
        parsed = _POSITION.validate_json(position)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=f"position: {exc}") from exc
    return layer_boxes({template: parsed}, template)


@router.get("", responses=refusals(_DESIGN_REFUSALS))
def mockup_preview(
    request: Request,
    design: Annotated[Path, Depends(_design_file)],
    template: str,
    query: Annotated[MockupPreviewQuery, Depends()],
) -> Response:
    """``design`` on every layer of ``template`` in ``colour``, at ``position``."""
    workspace: Workspace = app_state.workspace(request)
    if template not in workspace.template_names():
        raise HTTPException(status_code=404, detail=f"no calibrated template {template!r}")
    boxes = _boxes(query.position, template)
    picture = saved_scene(
        workspace,
        template,
        SceneLayers(query.colour, lambda _colour: design, boxes),
        size=query.scale,
        images=PREVIEW_IMAGES,
    )
    return scene_response(picture, if_none_match=request.headers.get("if-none-match"))


@router.get("/artwork", responses=refusals(_DESIGN_REFUSALS))
def mockup_preview_artwork(design: Annotated[Path, Depends(_design_file)]) -> Response:
    """``design`` as Position mode draws it under a drag: downscaled, with its
    transparency, like a listing's ``scene-artwork``."""
    artwork = PREVIEW_IMAGES.design(design, max_edge=LIVE_ARTWORK_EDGE)
    return scene_response(SceneFrame(Image.fromarray(artwork)))
