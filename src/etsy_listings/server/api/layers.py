"""An image's layers on a listing: its layer file, saved with versions (technical design, *API*)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends

from etsy_listings.core.config.layers import Layer, LayerFile
from etsy_listings.core.layers import files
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


def _body(saved: files.Versioned[LayerFile]) -> LayerFileBody:
    return LayerFileBody(layers=saved.value.layers, version=saved.version)


@router.get(
    "/{entry}",
    responses=refusals(_MISSING | {422: "The layer file on disk can't be read"}),
)
def get_layers(listing: Annotated[Target, Depends(target)], entry: str) -> LayerFileBody:
    return _body(files.read_layers(listing.workspace, listing.name, entry))


@router.put(
    "/{entry}",
    responses=refusals(
        _MISSING
        | {
            409: "The layer file changed since `version`; nothing was written",
            422: "A layer the schema refuses",
        }
    ),
)
def put_layers(
    listing: Annotated[Target, Depends(target)], entry: str, body: LayerFileSave
) -> LayerFileBody:
    saved = files.save_layers(
        listing.workspace, listing.name, entry, LayerFile(layers=body.layers), version=body.version
    )
    return _body(saved)
