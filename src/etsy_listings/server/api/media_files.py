from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from etsy_listings.core.application.common_media import CommonMediaClashError, save_common_media
from etsy_listings.core.config.media import media_kind
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import UploadClash, refusals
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
    files = workspace.common_media_files()
    return _rows(workspace, workspace.common_media_dir(), files, local=False)


@router.post(
    "/api/common-media",
    response_model=MediaFileSummary,
    responses={
        409: {"model": UploadClash, "description": "A different picture has the name"},
        **refusals({422: "Not a PNG or JPEG picture with a plain filename"}),
    },
)
async def upload_common_media(
    request: Request, file: UploadFile, *, overwrite: bool = False
) -> MediaFileSummary | JSONResponse:
    """Upload new in the Polaroid's image picker. A name already taken by a different picture
    answers 409 rather than changing every listing that shows it, unless ``overwrite``."""
    workspace = app_state.workspace(request)
    try:
        path = save_common_media(
            workspace, file.filename or "", await file.read(), overwrite=overwrite
        )
    except CommonMediaClashError as clash:
        body = UploadClash(
            detail=str(clash), name=clash.name, suggestion=clash.suggestion, used_by=clash.used_by
        )
        return JSONResponse(status_code=409, content=body.model_dump())
    return _summary(workspace, workspace.common_media_dir(), path, local=False)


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
    files = workspace.listing_media_files(listing)
    return _rows(workspace, workspace.listing_dir(listing), files, local=True)


@router.get("/api/listing-templates/{template}/media-files", response_model=list[MediaFileSummary])
def list_listing_template_media_files(request: Request, template: str) -> list[MediaFileSummary]:
    """The *This template* group (UI doc, *Existing components the template
    editor needs*): the listing template's own files, each with the ``./``
    ref that names it from ``template.yaml``. Scoped to ``assets/``."""
    workspace = app_state.workspace(request)
    if not workspace.listing_template_file(template).is_file():
        raise HTTPException(status_code=404, detail=f"no listing template {template!r}")
    files = workspace.listing_template_media_files(template)
    return _rows(workspace, workspace.listing_template_dir(template), files, local=True)


def _rows(
    workspace: Workspace, directory: Path, paths: list[Path], *, local: bool
) -> list[MediaFileSummary]:
    """Each file's ref is ``./``-relative to its owner's folder when ``local``, else
    workspace-relative."""
    return [_summary(workspace, directory, path, local=local) for path in paths]


def _summary(workspace: Workspace, directory: Path, path: Path, *, local: bool) -> MediaFileSummary:
    name = path.relative_to(directory).as_posix()
    file = workspace.relative_path(path)
    ref = f"./{name}" if local else file
    return MediaFileSummary(name=name, file=file, ref=ref, kind=media_kind(ref))
