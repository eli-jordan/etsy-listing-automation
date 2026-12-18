"""The fonts, pictures and stickers the image editor draws with (technical design, *Fonts*,
*Layer context*, *Stickers*). The browser loads the very files the Node renderer draws, so an
image can't look different in the editor and on Etsy."""

from __future__ import annotations

import hashlib
import os
from collections.abc import Callable
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response

from etsy_listings.core.application.common_media import save_sticker
from etsy_listings.core.layers import stickers
from etsy_listings.core.layers.fonts import (
    WEIGHTS,
    CatalogueFont,
    CatalogueUnavailableError,
    FontMissingError,
    font_catalogue,
    font_file,
)
from etsy_listings.core.layers.pictures import MEDIA_TYPES, picture_file
from etsy_listings.server.api import app_state
from etsy_listings.server.api.files import (
    IMMUTABLE_CACHE_CONTROL,
    editor_file_response,
    thumbnail_response,
)
from etsy_listings.server.api.refusal_status import NAME_TAKEN, refusals
from etsy_listings.server.api.schemas import ApiModel

router = APIRouter(tags=["layer-assets"])

_UNREACHABLE = {502: "Google Fonts couldn't be reached and nothing is cached"}


class FontFamily(ApiModel):
    """One Google Fonts family, trimmed to what the font picker shows."""

    f: str
    """Family, e.g. ``Pacifico``."""
    c: str
    """Category, e.g. ``Handwriting``."""
    p: int
    """Popularity rank: 1 is the most used."""
    w: list[int]
    """Its numeric weights; the renderer draws 400 and 700."""


@router.get("/api/fonts/catalogue", responses=refusals(_UNREACHABLE))
def get_font_catalogue(request: Request) -> list[FontFamily]:
    """Most popular first; cached in the workspace for a week."""
    try:
        found: list[CatalogueFont] = font_catalogue(app_state.workspace(request))
    except CatalogueUnavailableError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return [FontFamily(**family) for family in found]


@router.get(
    "/api/fonts/file",
    response_class=FileResponse,
    responses={
        200: {"content": {"font/ttf": {}}, "description": "The TrueType file"},
        **refusals({404: "Google Fonts has no such family", 422: "Not 400 or 700", **_UNREACHABLE}),
    },
)
def get_font_file(
    request: Request, family: Annotated[str, Query()], weight: Annotated[int, Query()]
) -> FileResponse:
    """The family's TTF at ``weight``, fetched from Google Fonts once into the font cache."""
    if weight not in WEIGHTS:
        raise HTTPException(status_code=422, detail="the renderer draws weights 400 and 700")
    try:
        path = font_file(app_state.workspace(request), family, weight)
    except FontMissingError as exc:
        status = 502 if exc.unreachable else 404
        raise HTTPException(status_code=status, detail=str(exc)) from exc
    return FileResponse(path, media_type="font/ttf")


class StickerBody(ApiModel):
    src: str
    """What a layer stores: ``sticker:fluent/red_heart``, or ``stickers/arrow.png``."""
    label: str
    uploaded: bool
    """The seller's own, not one bundled with the app."""

    @classmethod
    def of(cls, sticker: stickers.Sticker) -> StickerBody:
        return cls(src=sticker.src, label=sticker.label, uploaded=sticker.uploaded)


@router.get("/api/stickers")
def list_stickers(request: Request) -> list[StickerBody]:
    """The seller's own stickers, then every bundled one (Fluent Emoji, MIT)."""
    return [StickerBody.of(s) for s in stickers.stickers(app_state.workspace(request))]


@router.post(
    "/api/stickers",
    responses={
        **NAME_TAKEN,
        **refusals({400: "Not a name the workspace takes", 422: "Not a PNG"}),
    },
)
async def upload_sticker(
    request: Request, file: UploadFile, *, overwrite: Annotated[bool, Query()] = False
) -> StickerBody:
    """Adds a PNG to the seller's own stickers. A taken name is a ``409`` naming a free one and
    the listings using it, unless ``overwrite`` replaces it."""
    workspace = app_state.workspace(request)
    path = save_sticker(workspace, file.filename or "", await file.read(), overwrite=overwrite)
    return StickerBody.of(stickers.Sticker.of_upload(workspace, path))


class PictureQuery(ApiModel):
    """Which picture ``GET /api/layer-picture`` sends, and as what."""

    src: str
    """A layer's picture value."""
    listing: str | None = None
    """The listing whose image draws it; left out for a graphic component."""
    thumbnail: bool = False
    """A small copy for the editor's pickers."""
    editor: bool = False
    """A WebP copy no longer than 900 px for the editor's canvas."""
    v: str | None = None
    """The picture's version: with it, the browser may keep the answer for good."""

    @property
    def resize(self) -> str | None:
        return "thumbnail" if self.thumbnail else "editor" if self.editor else None


@router.get(
    "/api/layer-picture",
    response_class=FileResponse,
    responses={
        200: {"content": {"image/*": {}}, "description": "The picture file"},
        304: {"description": "The browser's copy is current"},
        **refusals({400: "Not a listing's name", 404: "No picture layers can draw"}),
    },
)
def get_layer_picture(request: Request, query: Annotated[PictureQuery, Query()]) -> Response:
    """The file a layer's picture value (``src``) names, as the renderer draws it on an image of
    ``listing``: a sample's proof has its background removed. A graphic component shown without a
    listing leaves ``listing`` out. A small copy (``thumbnail`` or ``editor``) of a picture Pillow
    can't read, such as a sticker's SVG, is the picture as it is."""
    workspace = app_state.workspace(request)
    path = picture_file(workspace, query.src, query.listing)
    stat = path.stat()
    mode = query.resize
    headers = {
        "Cache-Control": IMMUTABLE_CACHE_CONTROL if query.v else "no-cache",
        "ETag": _etag(stat, mode),
    }
    if request.headers.get("if-none-match") == headers["ETag"]:
        return Response(status_code=304, headers=headers)
    resized = (
        None if mode is None else _resized(_RESIZES[mode], path, workspace.cache("thumbnails"))
    )
    if resized is not None:
        resized.headers.update(headers)
        return resized
    return FileResponse(
        path, media_type=MEDIA_TYPES[path.suffix.lower()], headers=headers, stat_result=stat
    )


_Resize = Callable[..., Response]
_RESIZES: dict[str, _Resize] = {"thumbnail": thumbnail_response, "editor": editor_file_response}


def _etag(stat: os.stat_result, mode: str | None) -> str:
    """Starlette's ``FileResponse`` ETag for the file, marked with the resize ``mode``."""
    base = f"{stat.st_mtime}-{stat.st_size}"
    digest = hashlib.md5(base.encode(), usedforsecurity=False).hexdigest()
    return f'"{digest}"' if mode is None else f'"{digest}-{mode}"'


def _resized(resize: _Resize, path: Path, cache_dir: Path) -> Response | None:
    """None for a file Pillow can't read, such as a sticker's SVG, which is small already."""
    try:
        return resize(path, cache_dir=cache_dir)
    except (OSError, ValueError):
        return None
