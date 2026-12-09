from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException, Request

from etsy_listings.core.config.media import media_kind
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
from etsy_listings.server.api.schemas import MediaFileSummary

router = APIRouter(tags=["media-files"])


@router.get("/api/common-media", response_model=list[MediaFileSummary])
def list_common_media(request: Request) -> list[MediaFileSummary]:
    """The *Shared* group: files every listing can use -- a sizing chart,
    care instructions, a size-guide video.

    Distinct from both design endpoints: ``designs/`` is the artwork that gets
    printed, ``test-designs/`` is calibration targets, and these are finished
    files uploaded to Etsy as-is, never rendered onto a garment.
    """
    workspace = app_state.workspace(request)
    shared = workspace.common_media_dir()
    rows: list[MediaFileSummary] = []
    for path in workspace.common_media_files():
        ref = workspace.relative_path(path)
        rows.append(_summary(path, shared, file=ref, ref=ref))
    return rows


@router.get(
    "/api/listings/{listing}/media-files",
    response_model=list[MediaFileSummary],
    responses=refusals({404: "No such listing (an empty list is a listing with no files)"}),
)
def list_listing_media_files(request: Request, listing: str) -> list[MediaFileSummary]:
    """The *This listing* group: the listing's own files, each with the
    ``./`` ref that names it."""
    workspace = app_state.workspace(request)
    if not ListingDocuments(workspace).exists(listing):
        raise HTTPException(status_code=404, detail=f"no listing {listing!r}")
    directory = workspace.listing_dir(listing)
    rows: list[MediaFileSummary] = []
    for path in workspace.listing_media_files(listing):
        relative = path.relative_to(directory).as_posix()
        rows.append(
            _summary(
                path,
                directory,
                file=workspace.relative_path(path),
                ref=f"./{relative}",
            )
        )
    return rows


@router.get("/api/listing-templates/{template}/media-files", response_model=list[MediaFileSummary])
def list_listing_template_media_files(request: Request, template: str) -> list[MediaFileSummary]:
    """The *This template* group (UI doc, *Existing components the template
    editor needs*): the listing template's own files, each with the ``./``
    ref that names it from ``template.yaml``. Scoped to ``assets/``."""
    workspace = app_state.workspace(request)
    if not workspace.listing_template_file(template).is_file():
        raise HTTPException(status_code=404, detail=f"no listing template {template!r}")
    directory = workspace.listing_template_dir(template)
    rows: list[MediaFileSummary] = []
    for path in workspace.listing_template_media_files(template):
        relative = path.relative_to(directory).as_posix()
        rows.append(
            _summary(
                path,
                directory,
                file=workspace.relative_path(path),
                ref=f"./{relative}",
            )
        )
    return rows


def _summary(path: Path, directory: Path, *, file: str, ref: str) -> MediaFileSummary:
    return MediaFileSummary(
        name=path.relative_to(directory).as_posix(), file=file, ref=ref, kind=media_kind(ref)
    )
