"""Upload new in the Polaroid's image picker (technical design, *Uploads to common-media*): a
picture saved to ``common-media/``, where every listing can use it."""

from __future__ import annotations

from pathlib import Path

from etsy_listings.core.application.listing_designs import checked_image_upload
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.media import IMAGE_EXTENSIONS, TemplateMediaEntry, entry_ref
from etsy_listings.core.config.slug import allocate
from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace

_FORMATS = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG"}


class CommonMediaClashError(ConflictError):
    """``common-media/`` already holds a different picture under the name: save it as
    ``suggestion`` instead, or overwrite the one ``used_by`` listings show."""

    def __init__(self, name: str, suggestion: str, used_by: int) -> None:
        super().__init__(f"common-media/ already has an image named {name}.")
        self.name = name
        self.suggestion = suggestion
        self.used_by = used_by


def save_common_media(
    workspace: Workspace, filename: str, payload: bytes, *, overwrite: bool = False
) -> Path:
    """The saved file. The same picture under its own name is no clash."""
    stem, kind = checked_image_upload(filename, payload)
    suffix = Path(filename).suffix.lower()
    if suffix not in IMAGE_EXTENSIONS or _FORMATS[suffix] != kind:
        raise RefusedError(f"{filename} is not a PNG or JPEG picture named for what it is")
    destination = workspace.common_media_dir() / filename
    if destination.is_file() and not overwrite and destination.read_bytes() != payload:
        taken = [path.stem for path in destination.parent.glob(f"*{destination.suffix}")]
        free = f"{allocate(stem, taken)}{destination.suffix}"
        raise CommonMediaClashError(
            filename, free, _listings_using(workspace, f"common-media/{filename}")
        )
    destination.parent.mkdir(parents=True, exist_ok=True)
    write_bytes_atomic(destination, payload)
    return destination


def _listings_using(workspace: Workspace, ref: str) -> int:
    """Listings whose gallery shows ``ref``, as a file or on an overlay. A listing that can't
    be read is left out."""
    used = 0
    for name in workspace.listing_names():
        try:
            media = workspace.load_listing(name).media
        except ConfigLoadError:
            continue
        refs = {entry_ref(entry) for entry in media} | {
            overlay.image.ref
            for entry in media
            if isinstance(entry, TemplateMediaEntry)
            for overlay in entry.overlays
        }
        used += ref in refs
    return used
