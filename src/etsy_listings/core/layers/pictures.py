"""The one lookup from a layer's picture value to its file: the renderer draws the file
:func:`picture_file` answers, and the editor loads the same one from ``GET /api/layer-picture``."""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path
from typing import Final

from etsy_listings.core.errors import MissingError
from etsy_listings.core.imaging.cutout import proof_design
from etsy_listings.core.layers import stickers
from etsy_listings.core.orders.samples import is_proof
from etsy_listings.core.workspace.workspace import InvalidRefError, Workspace

MEDIA_TYPES: Final[Mapping[str, str]] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".avif": "image/avif",
    ".bmp": "image/bmp",
    ".svg": "image/svg+xml",
}
"""The picture files both the renderer and a browser draw."""


class PictureMissingError(MissingError): ...


def picture_file(workspace: Workspace, src: str, listing: str | None = None) -> Path:
    """``listing`` is whose image the value is on: its ``./`` files, and its proofs with their
    background removed. Raises :class:`PictureMissingError`.

    ``src`` may come from a URL, so this is a security boundary: the answer is a bundled sticker
    or a picture inside the workspace and outside its hidden folders (``.state``, ``.auth``)."""
    if src.startswith(stickers.PREFIX):
        sticker = stickers.sticker_src_file(src)
        if sticker is None:
            raise PictureMissingError(f"the sticker {src} isn't bundled with the app")
        return sticker
    path = _workspace_file(workspace, src, listing)
    if path is None:
        raise PictureMissingError(f"the picture {src} isn't in the workspace")
    if not _is_visible_picture(workspace, path):
        raise PictureMissingError(f"the picture {src} isn't a picture file layers can draw")
    if listing is not None and is_proof(workspace, listing, path):
        return proof_design(path, workspace.mockup_cutouts_dir())
    return path


def _workspace_file(workspace: Workspace, src: str, listing: str | None) -> Path | None:
    owner = workspace.draft_listing_dir() if listing is None else workspace.listing_dir(listing)
    try:
        path = workspace.resolve_ref(src, listing_dir=owner)
        return path if path.is_file() else None
    except (InvalidRefError, OSError, ValueError):  # a NUL in a path is a ValueError
        return None


def _is_visible_picture(workspace: Workspace, path: Path) -> bool:
    """Judged on the resolved path, so a link can't lend a hidden file a picture's name."""
    parts = path.relative_to(workspace.root).parts
    return path.suffix.lower() in MEDIA_TYPES and not any(part.startswith(".") for part in parts)
