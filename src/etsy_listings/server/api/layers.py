"""An image's layers on a listing: its layer file, saved with versions (technical design, *API*)."""

from __future__ import annotations

from pathlib import PurePosixPath
from typing import Annotated, Any
from urllib.parse import quote

from fastapi import APIRouter, Depends

from etsy_listings.core.application.mockup_templates import template_swatch
from etsy_listings.core.config.layers import Layer, LayerFile
from etsy_listings.core.errors import MissingError
from etsy_listings.core.layers import files
from etsy_listings.core.layers.context import layer_context
from etsy_listings.core.workspace import layout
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
            412: "The layer file changed since `version`; nothing was written",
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


class LayerContextBody(ApiModel):
    context: dict[str, Any]
    """The core's ``Context`` (``src/ui/src/layers/core/types.ts``); pictures are asset ids."""
    assets: dict[str, str]
    """Asset id → the URL the editor loads it from."""


def _file_url(scope: str, owner: str, path: str) -> str:
    """``/api/files/{scope}/{owner}/{path}``, its path one encoded segment (``api/files.ts``)."""
    return f"/api/files/{scope}/{quote(owner, safe='')}/{quote(path, safe='')}"


def asset_url(asset: str, *, proof: bool = False) -> str | None:
    """Where ``/api/files`` serves an asset id (a workspace-relative path), or ``None``. A
    ``proof`` is served with its background removed, as the renders draw it."""
    root, _, rest = asset.partition("/")
    if root == layout.LISTINGS_DIR and "/" in rest:
        listing, _, path = rest.partition("/")
        return _file_url("sample-designs" if proof else "listings", listing, path)
    if root == layout.COMMON_MEDIA_DIR and rest:
        return _file_url("common-media", "shop", rest)
    design = PurePosixPath(rest)
    if root == layout.DESIGNS_DIR and "/" not in rest and design.suffix == ".png":
        return _file_url("designs", "shop", design.stem)
    return None


@router.get("/{entry}/context", responses=refusals(_MISSING))
def get_layer_context(listing: Annotated[Target, Depends(target)], entry: str) -> LayerContextBody:
    """The data the image's references read, as the editor feeds it to the core."""
    workspace = listing.workspace

    def colour_hex(template: str, colour: str) -> str | None:
        try:
            return template_swatch(
                workspace, template, colour, photo=lambda path: PREVIEW_IMAGES.base(path).image
            )
        except MissingError:
            return None

    found = layer_context(workspace, listing.name, entry, colour_hex=colour_hex)
    urls = {asset: asset_url(asset, proof=asset in found.proofs) for asset in found.assets}
    return LayerContextBody(
        context=found.context,
        assets={asset: url for asset, url in urls.items() if url is not None},
    )
