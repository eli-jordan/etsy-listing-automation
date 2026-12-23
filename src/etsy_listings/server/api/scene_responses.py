"""A finished scene as an HTTP response, shared by the calibrator's and the
listing editors' preview routes.

A rendered scene's ETag is its identity, so a browser holding that picture is
answered ``304`` without the body."""

from __future__ import annotations

import hashlib
import threading
from collections.abc import Callable
from contextlib import nullcontext, suppress
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Literal

from fastapi.responses import Response
from PIL import Image

from etsy_listings.core.application.layer_previews import LayeredScene
from etsy_listings.core.application.scene_previews import (
    CachedScene,
    RenderedScene,
    SceneFrame,
    SceneLayers,
    ScenePicture,
    peek_scene_identity,
    photo_warp_preview_identity,
    remembered_scene,
    saved_scene,
)
from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.locks import keyed_lock
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.imagecache import EDITOR_MAX_EDGE, PREVIEW_IMAGES

_WEBP_CACHE: BoundedCache[tuple[str, str, str], bytes] = BoundedCache(64 * 1024 * 1024, size=len)

PreviewScale = Literal["editor", "full"]
ScenePreviewScale = Literal["tile", "editor", "full"]
"""Preview sizes for listing scenes.

``tile`` is a 360px gallery reel thumbnail (~15 KiB WebP); ``editor`` is the 900px
working preview (~90 KiB WebP); ``full`` is the lossless PNG ``apply`` writes.
"""

TILE_MAX_EDGE = 360
TILE_WEBP_QUALITY = 82
IMMUTABLE_CACHE_CONTROL = "private, max-age=31536000, immutable"
"""How big a preview to render.

Two named sizes, not a pixel count from the client. ``full`` is the photo's
own resolution -- what ``apply`` will write, and what the Preview tab shows
when you have stopped adjusting and started judging. ``editor`` is the
downscale the canvas drags against, capped at
:data:`~etsy_listings.server.api.imagecache.EDITOR_MAX_EDGE`.

Naming the sizes rather than accepting an ``?max_edge=`` keeps the number the
server's business: each distinct base size grows its own pair of cached
derived maps in the template's ``_renderer/derived/``, so a client free to ask for any
width would quietly fill that directory with one pair per window size.
"""


@dataclass(frozen=True)
class PreviewQuery:
    colour: str | None = None
    scale: ScenePreviewScale = "full"


@dataclass(frozen=True)
class ScenePreviewQuery:
    """A listing scene's preview query. ``v`` is a cache-buster the editor
    sends -- a signature of the saved design -- and is otherwise ignored."""

    colour: str | None = None
    scale: ScenePreviewScale = "full"
    v: str | None = None
    entry: str | None = None
    layers: bool = False
    """With ``entry``: draw that entry's layers over its scene."""


EDITOR_MEDIA_TYPE = "image/webp"
"""What an editor frame comes back as.

``encode_png``'s determinism (fixed compression level, no metadata chunks)
exists so a render's bytes can be hashed and compared against the last applied
ones. An editor frame is looked at once and thrown away, so it buys nothing
there -- and PNG's entropy coding is the single most expensive step in
producing one. WebP at this quality is visually indistinguishable for judging
placement, and roughly an order of magnitude cheaper to encode and to send.

A ``full`` preview stays PNG: that one *is* meant to be the output you are
approving, so it should not be the only image in the loop that has been
through a lossy codec.
"""

EDITOR_WEBP_QUALITY = 88
EDITOR_WEBP_METHOD = 1
"""Encoder effort, 0 (fastest) to 6. Low on purpose for uncached interactive
frames: this runs inside the frame budget of a drag, and the few percent of file
size a higher setting saves costs more milliseconds than the transfer does over
loopback."""

CACHED_EDITOR_WEBP_QUALITY = 84
CACHED_EDITOR_WEBP_METHOD = 4
"""Higher effort and slightly tighter quality for disk-cached ``editor`` WebPs:
encoded once per render identity and served repeatedly over mobile links."""


def _encode_webp(
    image: Image.Image,
    *,
    quality: int = EDITOR_WEBP_QUALITY,
    method: int = EDITOR_WEBP_METHOD,
) -> bytes:
    buffer = BytesIO()
    image.save(buffer, format="WEBP", quality=quality, method=method)
    return buffer.getvalue()


_ShrunkScale = Literal["tile", "editor"]


def _webp_disk_path(identity: str, scale: _ShrunkScale, cache_dir: Path | None) -> Path | None:
    if cache_dir is None:
        return None
    slug = identity.removeprefix("sha256:")
    suffix = ".tile.webp" if scale == "tile" else ".webp"
    return cache_dir / f"{slug}{suffix}"


def _read_cached_webp(
    scope: str, identity: str, scale: _ShrunkScale, cache_dir: Path | None
) -> bytes | None:
    key = (scope, scale, identity)
    cached = _WEBP_CACHE.get(key)
    if cached is not None:
        return cached
    disk = _webp_disk_path(identity, scale, cache_dir)
    if disk is not None:
        with suppress(OSError):
            data = disk.read_bytes()
            _WEBP_CACHE.put(key, data)
            return data
    return None


def _store_cached_webp(
    scope: str, identity: str, scale: _ShrunkScale, data: bytes, cache_dir: Path | None
) -> None:
    _WEBP_CACHE.put((scope, scale, identity), data)
    disk = _webp_disk_path(identity, scale, cache_dir)
    if disk is not None:
        with suppress(OSError):
            write_bytes_atomic(disk, data)


def _scope(cache_dir: Path | None) -> str:
    return "" if cache_dir is None else str(cache_dir.resolve()).casefold()


def _encoding(scope: str, identity: str) -> threading.RLock:
    """One drawing or encode per scene at a time: whoever waited reads what the first stored."""
    return keyed_lock(f"scene-webp|{scope}|{identity}")


def _tile_from_editor(scope: str, identity: str, cache_dir: Path | None) -> bytes | None:
    editor_hit = _read_cached_webp(scope, identity, "editor", cache_dir)
    if editor_hit is None:
        return None
    with _encoding(scope, identity):
        stored = _read_cached_webp(scope, identity, "tile", cache_dir)
        if stored is not None:
            return stored
        with Image.open(BytesIO(editor_hit)) as decoded:
            tile_img: Image.Image = decoded.convert("RGB")
        tile_img.thumbnail((TILE_MAX_EDGE, TILE_MAX_EDGE))
        tile_bytes = _encode_webp(tile_img, quality=TILE_WEBP_QUALITY)
        _store_cached_webp(scope, identity, "tile", tile_bytes, cache_dir)
        return tile_bytes


def _cached_shrunk(
    scope: str, identity: str, scale: _ShrunkScale, cache_dir: Path | None
) -> bytes | None:
    hit = _read_cached_webp(scope, identity, scale, cache_dir)
    if hit is None and scale == "tile":
        hit = _tile_from_editor(scope, identity, cache_dir)
    return hit


def _webp_headers(identity: str, scale: _ShrunkScale, *, immutable: bool) -> dict[str, str]:
    return {
        "ETag": f'"{identity}/{scale}"',
        "X-Render-Identity": identity,
        "Cache-Control": IMMUTABLE_CACHE_CONTROL if immutable else "no-cache",
    }


def _encode_shrunk_webp(
    scope: str,
    identity: str,
    image: Image.Image,
    cache_dir: Path | None,
    *,
    scale: _ShrunkScale,
) -> bytes:
    editor_img = image.convert("RGB")
    editor_img.thumbnail((EDITOR_MAX_EDGE, EDITOR_MAX_EDGE))
    editor_bytes = _encode_webp(
        editor_img, quality=CACHED_EDITOR_WEBP_QUALITY, method=CACHED_EDITOR_WEBP_METHOD
    )
    editor_img.thumbnail((TILE_MAX_EDGE, TILE_MAX_EDGE))
    tile_bytes = _encode_webp(
        editor_img, quality=TILE_WEBP_QUALITY, method=CACHED_EDITOR_WEBP_METHOD
    )
    # The tile first: a request that finds only the editor frame makes a softer tile from it.
    _store_cached_webp(scope, identity, "tile", tile_bytes, cache_dir)
    _store_cached_webp(scope, identity, "editor", editor_bytes, cache_dir)
    return tile_bytes if scale == "tile" else editor_bytes


def _shrunk_webp(
    identity: str,
    png: Callable[[], bytes],
    cache_dir: Path | None,
    *,
    scale: _ShrunkScale = "editor",
) -> bytes:
    """Downscaled ``tile`` or ``editor`` WebP of a full-size scene PNG, memoised by identity.
    Encoding from PNG caches both sizes in one decode so Lightbox hits warm after reel tiles."""
    scope = _scope(cache_dir)
    hit = _cached_shrunk(scope, identity, scale, cache_dir)
    if hit is not None:
        return hit
    with _encoding(scope, identity):
        hit = _cached_shrunk(scope, identity, scale, cache_dir)
        if hit is not None:
            return hit
        with Image.open(BytesIO(png())) as decoded:
            return _encode_shrunk_webp(scope, identity, decoded, cache_dir, scale=scale)


def cached_webp_response(
    identity: str,
    *,
    scale: _ShrunkScale,
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
) -> Response | None:
    """Serves an already-encoded ``tile`` or ``editor`` WebP (or ``304``) without composing."""
    headers = _webp_headers(identity, scale, immutable=immutable)
    if if_none_match == headers["ETag"]:
        return Response(status_code=304, headers=headers)
    hit = _cached_shrunk(_scope(cache_dir), identity, scale, cache_dir)
    if hit is None:
        return None
    return Response(hit, media_type=EDITOR_MEDIA_TYPE, headers=headers)


def warm_cached_webp(scene: CachedScene, cache_dir: Path | None) -> None:
    """Pre-encodes ``editor`` and ``tile`` WebP previews for an already-cached scene PNG."""
    with suppress(FileNotFoundError, OSError):
        _shrunk_webp(scene.render_identity, lambda: _require_png(scene), cache_dir, scale="tile")


def warm_rendered_webp(scene: RenderedScene, cache_dir: Path | None) -> None:
    """Pre-encodes ``editor`` and ``tile`` WebP previews from an in-memory rendered scene."""
    with suppress(OSError):
        _shrunk_webp(scene.render_identity, lambda: scene.png, cache_dir, scale="tile")


def _frame_response(  # noqa: PLR0913 -- mirrors scene_response's HTTP cache and scale options
    frame: SceneFrame,
    *,
    scale: ScenePreviewScale = "editor",
    identity: str | None = None,
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
) -> Response:
    if identity is not None and not frame.interactive and scale != "full":
        headers = _webp_headers(identity, scale, immutable=immutable)
        if if_none_match == headers["ETag"]:
            return Response(status_code=304, headers=headers)
        data = _encode_shrunk_webp(_scope(cache_dir), identity, frame.image, cache_dir, scale=scale)
        return Response(content=data, media_type=EDITOR_MEDIA_TYPE, headers=headers)
    return _uncached_frame_response(frame, scale)


def _uncached_frame_response(frame: SceneFrame, scale: ScenePreviewScale) -> Response:
    image = frame.image
    quality = EDITOR_WEBP_QUALITY
    if scale == "tile":
        image = image.copy()
        image.thumbnail((TILE_MAX_EDGE, TILE_MAX_EDGE))
        quality = TILE_WEBP_QUALITY
    response = Response(content=_encode_webp(image, quality=quality), media_type=EDITOR_MEDIA_TYPE)
    if frame.interactive:
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Preview-Quality"] = "interactive"
    return response


def _identity_headers(
    scene: RenderedScene | CachedScene,
    scale: ScenePreviewScale = "full",
    *,
    immutable: bool = False,
) -> dict[str, str]:
    etag = f'"{scene.render_identity}"' if scale == "full" else f'"{scene.render_identity}/{scale}"'
    cache_control = IMMUTABLE_CACHE_CONTROL if immutable else "no-cache"
    headers = {
        "ETag": etag,
        "X-Render-Identity": scene.render_identity,
        "Cache-Control": cache_control,
    }
    if scene.generation_id is not None:
        headers["X-Map-Generation"] = scene.generation_id
    if scene.config_revision is not None:
        headers["X-Calibration-Revision"] = scene.config_revision
    return headers


def layered_response(
    layered: LayeredScene,
    scale: ScenePreviewScale,
    *,
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
) -> Response:
    """A layered picture at either size, drawn only when the browser doesn't hold it."""
    headers = {
        "ETag": f'"{layered.identity}/{scale}"',
        "X-Render-Identity": layered.identity,
        "Cache-Control": IMMUTABLE_CACHE_CONTROL if immutable else "no-cache",
    }
    if if_none_match == headers["ETag"]:
        return Response(status_code=304, headers=headers)
    if scale == "full":
        return Response(layered.png(), media_type="image/png", headers=headers)
    return Response(
        _shrunk_webp(layered.identity, layered.png, cache_dir, scale=scale),
        media_type=EDITOR_MEDIA_TYPE,
        headers=headers,
    )


def cached_scene_response(
    scene: CachedScene,
    *,
    scale: ScenePreviewScale = "full",
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
) -> Response | None:
    """Serves a :class:`CachedScene` without reading its PNG when ``304`` or WebP hits.
    Returns ``None`` only if the cached PNG vanished before it could be read."""
    headers = _identity_headers(scene, scale, immutable=immutable)
    if if_none_match == headers["ETag"]:
        return Response(status_code=304, headers=headers)
    if scale != "full":
        try:
            data = _shrunk_webp(
                scene.render_identity, lambda: _require_png(scene), cache_dir, scale=scale
            )
        except FileNotFoundError:
            return None
        return Response(data, media_type=EDITOR_MEDIA_TYPE, headers=headers)
    png = scene.png()
    if png is None:
        return None
    return Response(png, media_type="image/png", headers=headers)


def _require_png(scene: CachedScene) -> bytes:
    png = scene.png()
    if png is None:
        raise FileNotFoundError(scene.render_identity)
    return png


def scene_response(  # noqa: PLR0913 -- carries scale, ETag, cache dir, immutability and frame identity
    picture: ScenePicture,
    *,
    scale: ScenePreviewScale = "full",
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
    frame_identity: str | None = None,
) -> Response:
    if isinstance(picture, SceneFrame):
        return _frame_response(
            picture,
            scale=scale,
            identity=frame_identity,
            if_none_match=if_none_match,
            cache_dir=cache_dir,
            immutable=immutable,
        )
    headers = _identity_headers(picture, scale, immutable=immutable)
    if if_none_match == headers["ETag"]:
        return Response(status_code=304, headers=headers)
    if scale != "full":
        return Response(
            _shrunk_webp(picture.render_identity, lambda: picture.png, cache_dir, scale=scale),
            media_type=EDITOR_MEDIA_TYPE,
            headers=headers,
        )
    return Response(picture.png, media_type="image/png", headers=headers)


def serve_saved_scene(  # noqa: PLR0913 -- carries workspace, scene inputs and HTTP cache options
    workspace: Workspace,
    template: str,
    layers: SceneLayers,
    *,
    scale: ScenePreviewScale = "full",
    if_none_match: str | None = None,
    immutable: bool = False,
    remembered: bool = True,
) -> Response:
    """Serves a saved template scene using the full cache fast path: cached scene PNG,
    cached ``tile``/``editor`` WebP (kept after the scene cache drops the PNG), ``ETag``/``304``,
    and remembered pixel digests."""
    caching = _Caching(if_none_match, workspace.cache("scene-previews"), immutable)
    cached = peek_scene_identity(workspace, template, layers, remembered=remembered)
    preview_id = None
    if scale != "full" and not _is_shrunk(cached, scale, caching):
        preview_id = photo_warp_preview_identity(workspace, template, layers)
    # Before the full scene's: a WebP already drawn for the page spares shrinking that one.
    answered = _photo_warp_answer(preview_id, scale, caching)
    if answered is None:
        answered = _known_scene_answer(cached, scale, caching)
    if answered is not None:
        return answered
    scene_size: PreviewScale = "full" if scale == "full" else "editor"
    compose = remembered_scene if remembered else saved_scene
    # Without a preview identity the picture is a full scene, which SceneCache composes once.
    alone = _encoding(_scope(caching.cache_dir), preview_id) if preview_id else nullcontext()
    with alone:
        answered = _photo_warp_answer(preview_id, scale, caching)
        if answered is not None:
            return answered
        return scene_response(
            compose(workspace, template, layers, size=scene_size, images=PREVIEW_IMAGES),
            scale=scale,
            if_none_match=if_none_match,
            cache_dir=caching.cache_dir,
            immutable=immutable,
            frame_identity=preview_id,
        )


@dataclass(frozen=True)
class _Caching:
    if_none_match: str | None
    cache_dir: Path
    immutable: bool


def _is_shrunk(known: CachedScene | None, scale: _ShrunkScale, caching: _Caching) -> bool:
    if known is None:
        return False
    scope = _scope(caching.cache_dir)
    return _cached_shrunk(scope, known.render_identity, scale, caching.cache_dir) is not None


def _known_scene_answer(
    known: CachedScene | None, scale: ScenePreviewScale, caching: _Caching
) -> Response | None:
    """A ``tile`` or ``editor`` WebP needs only the scene's identity; a ``full`` one its PNG."""
    if known is None or (scale == "full" and not known.in_cache()):
        return None
    return cached_scene_response(
        known,
        scale=scale,
        if_none_match=caching.if_none_match,
        cache_dir=caching.cache_dir,
        immutable=caching.immutable,
    )


def _photo_warp_answer(
    preview_id: str | None, scale: ScenePreviewScale, caching: _Caching
) -> Response | None:
    if preview_id is None or scale == "full":
        return None
    return cached_webp_response(
        preview_id,
        scale=scale,
        if_none_match=caching.if_none_match,
        cache_dir=caching.cache_dir,
        immutable=caching.immutable,
    )


def cached_png_response(  # noqa: PLR0913 -- carries scale, ETag, cache dir, immutability and identity
    path: Path,
    *,
    scale: ScenePreviewScale = "full",
    if_none_match: str | None = None,
    cache_dir: Path | None = None,
    immutable: bool = False,
    identity: str | None = None,
) -> Response:
    """Serves an already-rendered PNG on disk with ``ETag``/``304`` and cached WebP downscales."""
    if identity is None:
        resolved = path.resolve()
        stamp = file_version(resolved)
        identity = hashlib.sha256(f"{str(resolved).casefold()}|{stamp!r}".encode()).hexdigest()
    etag = f'"{identity}"' if scale == "full" else f'"{identity}/{scale}"'
    headers = {
        "ETag": etag,
        "Cache-Control": IMMUTABLE_CACHE_CONTROL if immutable else "no-cache",
    }
    if if_none_match == etag:
        return Response(status_code=304, headers=headers)
    if scale != "full":
        return Response(
            _shrunk_webp(identity, path.read_bytes, cache_dir, scale=scale),
            media_type=EDITOR_MEDIA_TYPE,
            headers=headers,
        )
    return Response(content=path.read_bytes(), media_type="image/png", headers=headers)
