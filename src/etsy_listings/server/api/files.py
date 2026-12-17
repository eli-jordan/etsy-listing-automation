"""``GET /api/files/{scope}/{owner}/{path}``: every workspace file the UI shows as it sits
on disk, or as a list thumbnail."""

from __future__ import annotations

import hashlib
from collections.abc import Callable, Mapping
from contextlib import suppress
from dataclasses import dataclass
from enum import StrEnum
from io import BytesIO
from pathlib import Path
from typing import Final

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response
from PIL import Image, ImageOps

from etsy_listings.core.application import batch_staging, batch_workflow
from etsy_listings.core.application.mockup_templates import template_photo
from etsy_listings.core.application.style_references import reference_file, style_reference_file
from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.config.media import media_kind
from etsy_listings.core.errors import MissingError
from etsy_listings.core.telemetry import timed
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.listing_documents import ListingDocuments, ListingMissingError
from etsy_listings.core.workspace.locks import keyed_lock
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app_state
from etsy_listings.server.api.designs import resolve_design
from etsy_listings.server.api.imagecache import EDITOR_MAX_EDGE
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

EDITOR_FILE_WEBP_QUALITY = 84
EDITOR_FILE_WEBP_METHOD = 4
IMMUTABLE_CACHE_CONTROL = "private, max-age=31536000, immutable"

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
def workspace_file(  # noqa: PLR0913 -- the path's three parts, three preview sizes and cache token
    request: Request,
    scope: FileScope,
    owner: str,
    path: str,
    *,
    thumbnail: bool = False,
    preview: bool = False,
    editor: bool = False,
    v: str | None = None,
) -> Response:
    """The file as it is on disk -- exactly what Etsy would receive -- or with
    ``thumbnail`` a picture small enough to pick it out of a list, with ``preview`` a PNG
    big enough for a phone page's hero, or with ``editor`` a 900px WebP for lightbox review.
    ``v`` is a version token supplied by the caller; when set on a resized preview, the
    response is marked ``immutable`` so repeat visits paint from cache with no ``304`` round
    trip. A video answers ``415`` to any resized preview, because the page draws its own
    poster with ``<video>``."""
    found = _SCOPES[scope](request, owner, path)
    if not found.is_file():
        raise HTTPException(status_code=404, detail=f"no file {path!r}")
    if_none_match = request.headers.get("if-none-match")
    if not (thumbnail or preview or editor):
        return serve_file(found, if_none_match=if_none_match)
    if media_kind(found.name) == "video":
        raise HTTPException(status_code=415, detail="a video has no thumbnail")
    cache_dir = app_state.workspace(request).cache("thumbnails")
    immutable = bool(v) and scope != FileScope.STYLE_REFERENCES
    if editor:
        return editor_file_response(
            found, if_none_match=if_none_match, cache_dir=cache_dir, immutable=immutable
        )
    return thumbnail_response(
        found,
        PREVIEW_MAX if preview else THUMBNAIL_MAX,
        if_none_match=if_none_match,
        cache_dir=cache_dir,
        immutable=immutable,
    )


def serve_file(path: Path, *, if_none_match: str | None = None) -> Response:
    """The file as-is; `FileResponse` answers ``Range`` with ``206`` for ``<video>`` seeking."""
    resolved = path.resolve()
    stamp = file_version(resolved)
    key = hashlib.sha256(f"raw|{str(resolved).casefold()}|{stamp!r}".encode()).hexdigest()
    etag = f'"{key[:32]}"'
    headers = {"Cache-Control": "no-cache", "ETag": etag}
    if if_none_match == etag:
        return Response(status_code=304, headers=headers)
    return FileResponse(
        resolved,
        media_type=_MEDIA_TYPES[resolved.suffix.lower()],
        headers=headers,
    )


_THUMBNAIL_CACHE: BoundedCache[str, bytes] = BoundedCache(64 * 1024 * 1024, size=len)


def _render_thumbnail(source: Path, longest: int) -> bytes:
    buffer = BytesIO()
    with Image.open(source) as img:
        ImageOps.exif_transpose(img, in_place=True)
        small = img.convert("RGBA")
        small.thumbnail((longest, longest))
        small.save(buffer, format="PNG")
    return buffer.getvalue()


def _render_editor_webp(source: Path, longest: int) -> bytes:
    buffer = BytesIO()
    with Image.open(source) as img:
        ImageOps.exif_transpose(img, in_place=True)
        has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
        converted = img.convert("RGBA" if has_alpha else "RGB")
        converted.thumbnail((longest, longest))
        converted.save(
            buffer,
            format="WEBP",
            quality=EDITOR_FILE_WEBP_QUALITY,
            method=EDITOR_FILE_WEBP_METHOD,
        )
    return buffer.getvalue()


@dataclass(frozen=True)
class _ResizeSpec:
    longest: int
    kind: str
    suffix: str
    media_type: str
    render: Callable[[Path, int], bytes] | None = None


def _read_cached_thumbnail(key: str, cache_dir: Path | None, suffix: str = ".png") -> bytes | None:
    cached = _THUMBNAIL_CACHE.get(key)
    if cached is not None:
        return cached
    disk = None if cache_dir is None else cache_dir / f"{key}{suffix}"
    if disk is not None:
        with suppress(OSError):
            data = disk.read_bytes()
            _THUMBNAIL_CACHE.put(key, data)
            return data
    return None


def _thumbnail_bytes(source: Path, spec: _ResizeSpec, key: str, cache_dir: Path | None) -> bytes:
    hit = _read_cached_thumbnail(key, cache_dir, spec.suffix)
    if hit is not None:
        return hit
    with keyed_lock(f"thumbnail|{key}"):
        hit = _read_cached_thumbnail(key, cache_dir, spec.suffix)
        if hit is not None:
            return hit
        render = _render_thumbnail if spec.render is None else spec.render
        data = render(source, spec.longest)
        _THUMBNAIL_CACHE.put(key, data)
        if cache_dir is not None:
            with suppress(OSError):
                write_bytes_atomic(cache_dir / f"{key}{spec.suffix}", data)
        return data


def _resized_response(
    source: Path,
    spec: _ResizeSpec,
    *,
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
) -> Response:
    resolved = source.resolve()
    stamp = file_version(resolved)
    key = hashlib.sha256(
        f"{spec.kind}|{str(resolved).casefold()}|{spec.longest}|{stamp!r}".encode()
    ).hexdigest()
    etag = f'"{key[:32]}"'
    headers = {
        "Cache-Control": IMMUTABLE_CACHE_CONTROL if immutable else "no-cache",
        "ETag": etag,
    }
    if if_none_match == etag:
        return Response(status_code=304, headers=headers)
    payload = _thumbnail_bytes(resolved, spec, key, cache_dir)
    return Response(content=payload, media_type=spec.media_type, headers=headers)


@timed("thumbnail")
def thumbnail_response(
    source: Path,
    longest: int = THUMBNAIL_MAX,
    *,
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
) -> Response:
    """``source`` downscaled to fit ``longest`` px, as a PNG response, memoised by file version."""
    spec = _ResizeSpec(longest=longest, kind="png", suffix=".png", media_type="image/png")
    return _resized_response(
        source, spec, if_none_match=if_none_match, cache_dir=cache_dir, immutable=immutable
    )


def editor_file_response(
    source: Path,
    longest: int = EDITOR_MAX_EDGE,
    *,
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
) -> Response:
    """``source`` downscaled to fit ``longest`` px as a cached WebP, for lightbox fit-to-screen."""
    spec = _ResizeSpec(
        longest=longest,
        kind="webp",
        suffix=".webp",
        media_type="image/webp",
        render=_render_editor_webp,
    )
    return _resized_response(
        source, spec, if_none_match=if_none_match, cache_dir=cache_dir, immutable=immutable
    )
