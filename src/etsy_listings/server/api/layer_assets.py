"""The fonts and stickers the image editor draws with (technical design, *Fonts*, *Stickers*,
*API*). The browser loads the very files the Node renderer draws, so an image can't look
different in the editor and on Etsy."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse

from etsy_listings.core.layers import stickers
from etsy_listings.core.layers.fonts import (
    WEIGHTS,
    CatalogueFont,
    CatalogueUnavailableError,
    FontMissingError,
    font_catalogue,
    font_file,
)
from etsy_listings.server.api import app_state
from etsy_listings.server.api.refusal_status import refusals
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
    """What a layer stores, e.g. ``sticker:fluent/red_heart``."""
    label: str
    url: str
    """Where the editor loads its SVG."""


@router.get("/api/stickers")
def list_stickers() -> list[StickerBody]:
    """Every bundled sticker (Fluent Emoji, MIT), for the editor's Stickers grid."""
    return [
        StickerBody(src=s.src, label=s.label, url=f"/api/stickers/{s.collection}/{s.name}.svg")
        for s in stickers.stickers()
    ]


@router.get(
    "/api/stickers/{collection}/{name}.svg",
    response_class=FileResponse,
    responses={
        200: {"content": {"image/svg+xml": {}}, "description": "The sticker's SVG"},
        **refusals({404: "No such sticker"}),
    },
)
def get_sticker(collection: str, name: str) -> FileResponse:
    path = stickers.sticker_file(collection, name)
    if path is None:
        raise HTTPException(status_code=404, detail=f"no sticker {collection}/{name}")
    return FileResponse(path, media_type="image/svg+xml")
