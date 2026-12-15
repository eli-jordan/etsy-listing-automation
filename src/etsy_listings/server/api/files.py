"""``GET /api/files/{scope}/{owner}/{path}``: every workspace file the UI shows as it sits
on disk, or as a list thumbnail."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from enum import StrEnum
from io import BytesIO
from pathlib import Path
from typing import Final

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response
from PIL import Image

from etsy_listings.core.application import batch_staging, batch_workflow
from etsy_listings.core.application.mockup_templates import template_photo
from etsy_listings.core.application.style_references import reference_file, style_reference_file
from etsy_listings.core.config.media import media_kind
from etsy_listings.core.errors import MissingError
from etsy_listings.core.imaging.cutout import proof_design
from etsy_listings.core.workspace.listing_documents import ListingDocuments, ListingMissingError
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.designs import resolve_design
from etsy_listings.server.api.order_page import custom_listing
from etsy_listings.server.api.refusal_status import refusals

router = APIRouter(tags=["files"])

SHOP: Final = "shop"
"""The owner of the scopes the whole shop shares."""

THUMBNAIL_MAX = 160
"""Longest edge of a list thumbnail, in px. The calibrator's rail draws them
at ~26x30 CSS px (wireframe 2a) and the listings table at 30x30, so this
leaves headroom for a HiDPI screen without turning either list into a
megabyte of PNG."""

PREVIEW_MAX = 1200
"""Longest edge of a preview, in px: a phone page's hero draws a design up to ~390 CSS px wide
on a 3x screen, sharp where a thumbnail blurs, at a fraction of a print file's bytes."""

_MEDIA_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
}
"""Every extension `media:` accepts, named here rather than asked of
`mimetypes`, which on Windows reads the registry and may not know ``.mov``."""


class FileScope(StrEnum):
    """Where a file lives, and so what ``owner`` and ``path`` name.

    * ``common-media``, ``designs`` (a listing design's name) and ``test-designs`` (a
      calibration design's id): owner ``shop``.
    * ``listings``, ``listing-templates``: a media file under that folder.
    * ``sample-designs``: a proof under a listing's folder, with its background removed.
    * ``orders``: a picture under a receipt's ``photo/``, ``versions/`` or ``print/``.
    * ``staging``, ``batches``: a session's or batch's row id, its uploaded design.
    * ``templates``: a mockup template's photo of a colour, or with no path the photo
      that stands for the whole template.
    * ``style-references``: the image a ref names for a listing, or with no path the one
      its ``custom.style_reference`` names.
    """

    COMMON_MEDIA = "common-media"
    DESIGNS = "designs"
    TEST_DESIGNS = "test-designs"
    LISTINGS = "listings"
    LISTING_TEMPLATES = "listing-templates"
    SAMPLE_DESIGNS = "sample-designs"
    ORDERS = "orders"
    STAGING = "staging"
    BATCHES = "batches"
    TEMPLATES = "templates"
    STYLE_REFERENCES = "style-references"


Resolver = Callable[[Request, str, str], Path]


def _shop(resolve: Callable[[Workspace, str], Path]) -> Resolver:
    def resolver(request: Request, owner: str, path: str) -> Path:
        if owner != SHOP:
            raise MissingError(f"no owner {owner!r}; the shop's files are under {SHOP!r}")
        return resolve(app_state.workspace(request), path)

    return resolver


def _owned(resolve: Callable[[Workspace, str, str], Path]) -> Resolver:
    return lambda request, owner, path: resolve(app_state.workspace(request), owner, path)


def _order_image(workspace: Workspace, receipt: str, path: str) -> Path:
    if not receipt.isdigit():
        raise MissingError(f"no order {receipt!r}")
    return workspace.order_image(int(receipt), path)


def _sample_design(workspace: Workspace, listing: str, path: str) -> Path:
    proof = workspace.listing_media_file(listing, path)
    return proof_design(proof, workspace.mockup_cutouts_dir())


def _template_photo(workspace: Workspace, template: str, colour: str) -> Path:
    return template_photo(workspace, template, colour or None)


def _style_reference(workspace: Workspace, listing: str, ref: str) -> Path:
    if not ListingDocuments(workspace).exists(listing):
        raise ListingMissingError(listing)
    if ref:
        found = reference_file(workspace, listing, ref)
    else:
        found = style_reference_file(workspace, listing, custom_listing(workspace, listing))
    if found is None:
        raise MissingError(f"{listing} has no style reference")
    return found


def _staged(request: Request, session: str, row: str) -> Path:
    workspace, services = app_state.workspace(request), app_state.services(request)
    return batch_staging.staged_upload(workspace, services.staging_store, session, row)


def _batch_row(request: Request, batch: str, row: str) -> Path:
    workspace, services = app_state.workspace(request), app_state.services(request)
    return batch_workflow.batch_row_upload(workspace, services.batch_store, batch, row)


_SCOPES: Mapping[FileScope, Resolver] = {
    FileScope.COMMON_MEDIA: _shop(Workspace.common_media_file),
    FileScope.DESIGNS: _shop(Workspace.design_file),
    FileScope.TEST_DESIGNS: _shop(resolve_design),
    FileScope.LISTINGS: _owned(Workspace.listing_media_file),
    FileScope.LISTING_TEMPLATES: _owned(Workspace.listing_template_media_file),
    FileScope.SAMPLE_DESIGNS: _owned(_sample_design),
    FileScope.ORDERS: _owned(_order_image),
    FileScope.STAGING: _staged,
    FileScope.BATCHES: _batch_row,
    FileScope.TEMPLATES: _owned(_template_photo),
    FileScope.STYLE_REFERENCES: _owned(_style_reference),
}


@router.get(
    "/api/files/{scope}/{owner}/{path:path}",
    responses=refusals(
        {
            400: "A path that is not a media file inside its folder, or leaves it",
            404: "No such owner or file",
            415: "A thumbnail of a video",
        }
    ),
)
def workspace_file(  # noqa: PLR0913 -- the path's three parts and two sizes
    request: Request,
    scope: FileScope,
    owner: str,
    path: str,
    *,
    thumbnail: bool = False,
    preview: bool = False,
) -> Response:
    """The file as it is on disk -- exactly what Etsy would receive -- or with
    ``thumbnail`` a picture small enough to pick it out of a list, or with ``preview`` one big
    enough for a phone page's hero. A video answers ``415`` to either, because the page draws
    its own poster with ``<video>``."""
    found = _SCOPES[scope](request, owner, path)
    if not found.is_file():
        raise HTTPException(status_code=404, detail=f"no file {path!r}")
    if not (thumbnail or preview):
        return serve_file(found)
    if media_kind(found.name) == "video":
        raise HTTPException(status_code=415, detail="a video has no thumbnail")
    return thumbnail_response(found, PREVIEW_MAX if preview else THUMBNAIL_MAX)


def serve_file(path: Path) -> FileResponse:
    """The file as-is; `FileResponse` answers ``Range`` with ``206`` for ``<video>`` seeking."""
    return FileResponse(
        path,
        media_type=_MEDIA_TYPES[path.suffix.lower()],
        headers={"Cache-Control": "no-cache"},
    )


def thumbnail_response(source: Path, longest: int = THUMBNAIL_MAX) -> Response:
    """``source`` downscaled to fit ``longest`` px, as a PNG response.

    Rendered per request: the resize is cheap next to the response, and a disk
    cache would be one more derived directory to invalidate.
    """
    buffer = BytesIO()
    with Image.open(source) as img:
        small = img.convert("RGBA")
        small.thumbnail((longest, longest))
        small.save(buffer, format="PNG")
    return Response(
        content=buffer.getvalue(),
        media_type="image/png",
        headers={"Cache-Control": "no-cache"},
    )
