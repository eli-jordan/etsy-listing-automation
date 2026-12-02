"""One design file on a mockup template, at a chosen position and colour: the
picture behind the shared mockup picker (technical design, *Proof mockup*).
The listing's proof mockup prints a sample proof and an order's mockup prints
one of the order's versions, so the design is named by its workspace path
rather than by a listing."""

from __future__ import annotations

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
from etsy_listings.core.render.config import LayerBoxes
from etsy_listings.core.workspace.workspace import PathEscapesWorkspaceError, Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.imagecache import LIVE_ARTWORK_EDGE, PREVIEW_IMAGES
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.scene_responses import PreviewScale, scene_response

router = APIRouter(prefix="/api/mockup-preview", tags=["mockup-preview"])

_IMAGE_SUFFIXES = frozenset({".png", ".jpg", ".jpeg", ".webp"})
_POSITION: TypeAdapter[BoxPosition | PlacementPositions] = TypeAdapter(
    BoxPosition | PlacementPositions
)
_DESIGN_REFUSALS = {
    404: "No such design file, template or colour photo",
    422: "A design outside the workspace or not an image, or a malformed position",
}


def _design_file(request: Request, design: Annotated[str, Query()]) -> Path:
    """``design`` inside the workspace, as an image file that exists."""
    workspace: Workspace = app_state.workspace(request)
    try:
        path = workspace.resolve(design, workspace.root)
    except PathEscapesWorkspaceError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if path.suffix.lower() not in _IMAGE_SUFFIXES:
        raise HTTPException(status_code=422, detail=f"{design!r} is not an image")
    if not path.is_file():
        raise HTTPException(status_code=404, detail=f"no design file {design!r}")
    return path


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
