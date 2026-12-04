"""A custom listing's style reference: the Customisation tab's upload, kept in the listing's
own folder, and finding the file a listing names (customizable designs plan, PR 18)."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Final

from PIL import Image, UnidentifiedImageError

from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace

STEM: Final = "style-reference"
_SUFFIXES: Final = {"PNG": ".png", "JPEG": ".jpg"}
REFERENCE_TYPES: Final = frozenset({".png", ".jpg", ".jpeg"})
"""What the design agent and the Design editor read: PNG or JPEG."""


class StyleReferenceRefusedError(RefusedError): ...


def save_style_reference(workspace: Workspace, listing: str, payload: bytes) -> str:
    """Write ``payload`` as ``style-reference.png`` or ``.jpg`` beside ``listing.yaml``,
    replacing the last upload, and answer the ref ``custom.style_reference`` takes. The
    listing document is the editor's to save, as with every other field."""
    try:
        with Image.open(BytesIO(payload)) as probe:
            kind = probe.format
            probe.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise StyleReferenceRefusedError("that file is not a readable image") from exc
    suffix = _SUFFIXES.get(kind or "")
    if suffix is None:
        raise StyleReferenceRefusedError(
            f"a style reference must be a PNG or JPEG, and this is a {kind or 'different'} image"
        )
    folder = workspace.listing_dir(listing)
    # The file the saved listing names stays until the editor saves the new ref, so a save that
    # never lands leaves the listing with a reference that still exists.
    named = _named(workspace, listing)
    for old in folder.glob(f"{STEM}.*"):
        if old.suffix != suffix and old != named:
            old.unlink()
    write_bytes_atomic(folder / f"{STEM}{suffix}", payload)
    return f"./{STEM}{suffix}"


def _named(workspace: Workspace, listing: str) -> Path | None:
    try:
        custom = workspace.load_listing(listing).custom
    except (OSError, ValueError):
        return None
    return style_reference_file(workspace, listing, custom)


def style_reference_file(
    workspace: Workspace, listing: str, custom: CustomListing | None
) -> Path | None:
    """The PNG or JPEG ``custom.style_reference`` names, or ``None`` when there is none."""
    if custom is None or custom.style_reference is None:
        return None
    return reference_file(workspace, listing, custom.style_reference)


def reference_file(workspace: Workspace, listing: str, ref: str) -> Path | None:
    """The PNG or JPEG ``ref`` names, resolved as ``custom.style_reference`` is, or ``None``."""
    try:
        found = workspace.resolve_ref(ref, listing_dir=workspace.listing_dir(listing))
    except ValueError:
        return None
    return found if found.is_file() and found.suffix.lower() in REFERENCE_TYPES else None
