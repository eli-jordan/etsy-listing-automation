"""The fonts, pictures and stickers the image editor draws with (technical design, *Fonts*,
*Layer context*, *Stickers*). The browser loads the very files the Node renderer draws, so an
image can't look different in the editor and on Etsy."""

from __future__ import annotations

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
from etsy_listings.server.api.files import editor_file_response, thumbnail_response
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


@router.get(
    "/api/layer-picture",
    response_class=FileResponse,
    responses={
        200: {"content": {"image/*": {}}, "description": "The picture file"},
        304: {"description": "The browser's copy is current"},
        **refusals({400: "Not a listing's name", 404: "No picture layers can draw"}),
    },
)
def get_layer_picture(
    request: Request,
    src: Annotated[str, Query()],
    listing: Annotated[str | None, Query()] = None,
    *,
    thumbnail: bool = False,
    editor: bool = False,
) -> Response:
    """The file a layer's picture value (``src``) names, as the renderer draws it on an image of
    ``listing``: a sample's proof has its background removed. A graphic component shown without a
    listing leaves ``listing`` out. With ``thumbnail``, a small copy for the editor's pickers; with
    ``editor``, a WebP copy no longer than 900 px for the editor's canvas. Either sends a picture
    Pillow can't read, such as a sticker's SVG, as it is."""
    path = picture_file(app_state.workspace(request), src, listing)
    headers = {"Cache-Control": "no-cache"}
    media_type = MEDIA_TYPES[path.suffix.lower()]
    picture: Response = FileResponse(
        path, media_type=media_type, headers=headers, stat_result=path.stat()
    )
    resize = _resizer(thumbnail=thumbnail, editor=editor)
    etag = picture.headers["etag"]
    if resize is not None:
        etag = f'{etag[:-1]}-{resize[0]}"'
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={**headers, "ETag": etag})
    if resize is not None:
        picture = (
            _resized(resize[1], path, app_state.workspace(request).cache("thumbnails")) or picture
        )
        picture.headers["etag"] = etag
    return picture


_Resize = Callable[..., Response]


def _resizer(*, thumbnail: bool, editor: bool) -> tuple[str, _Resize] | None:
    if thumbnail:
        return "thumbnail", thumbnail_response
    if editor:
        return "editor", editor_file_response
    return None


def _resized(resize: _Resize, path: Path, cache_dir: Path) -> Response | None:
    """None for a file Pillow can't read, such as a sticker's SVG, which is small already."""
    try:
        return resize(path, cache_dir=cache_dir)
    except (OSError, ValueError):
        return None
