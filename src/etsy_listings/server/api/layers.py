"""An image's layers on a listing: its layer file, saved with versions (technical design, *API*)."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends

from etsy_listings.core.config.layers import Layer, LayerFile
from etsy_listings.core.layers.context import layer_context
from etsy_listings.core.layers.files import GalleryImage, LayerFiles, LayerSave
from etsy_listings.core.layers.versioned import Versioned
from etsy_listings.core.workspace.template_swatch import swatches
from etsy_listings.server.api.imagecache import PREVIEW_IMAGES
from etsy_listings.server.api.listings import Target, target
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import ApiModel

router = APIRouter(prefix="/api/listings/{name}/layers", tags=["layers"])

_MISSING = {404: "No such listing, or no gallery image with that id"}


class LayerFileBody(ApiModel):
    layers: list[Layer]
    """Bottom first; attributes equal to their defaults are left out."""
    version: str
    """The file's content hash, or ``absent`` while it has none: what the next save names."""


class LayerFileSave(ApiModel):
    layers: list[Layer]
    """An empty list deletes the file and the entry's ``layers:``."""
    version: str
    """The version this edit was made from."""


def _body(saved: Versioned[LayerFile]) -> LayerFileBody:
    return LayerFileBody(layers=saved.value.layers, version=saved.version)


@router.get(
    "/{entry}",
    responses=refusals(_MISSING | {422: "The layer file on disk can't be read"}),
)
def get_layers(listing: Annotated[Target, Depends(target)], entry: str) -> LayerFileBody:
    return _body(LayerFiles(listing.workspace).read(GalleryImage(listing.name, entry)))


@router.put(
    "/{entry}",
    responses=refusals(
        _MISSING
        | {
            412: "The layer file changed since `version`; nothing was written",
            422: "A layer the schema refuses",
        }
    ),
)
def put_layers(
    listing: Annotated[Target, Depends(target)], entry: str, body: LayerFileSave
) -> LayerFileBody:
    edit = LayerSave(
        GalleryImage(listing.name, entry), LayerFile(layers=body.layers), version=body.version
    )
    [saved] = LayerFiles(listing.workspace).save([edit])
    return _body(saved)


class LayerContextBody(ApiModel):
    context: dict[str, Any]
    """The core's ``Context`` (``src/ui/src/layers/core/types.ts``); pictures are the values
    ``GET /api/layer-picture`` takes."""


@router.get("/{entry}/context", responses=refusals(_MISSING))
def get_layer_context(listing: Annotated[Target, Depends(target)], entry: str) -> LayerContextBody:
    """The data the image's references read, as the editor feeds it to the core."""
    workspace = listing.workspace
    colour_hex = swatches(workspace, lambda path: PREVIEW_IMAGES.base(path).image)
    return LayerContextBody(
        context=layer_context(workspace, listing.name, entry, colour_hex=colour_hex)
    )
