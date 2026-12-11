from __future__ import annotations

from io import BytesIO
from pathlib import Path

from PIL import Image, UnidentifiedImageError

from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.workspace import Workspace


def save_listing_design(workspace: Workspace, filename: str, payload: bytes) -> str:
    stem, kind = checked_image_upload(filename, payload)
    if kind != "PNG":
        raise RefusedError(
            f"designs must be PNG files, and {filename} is a {kind or 'different'} image"
        )

    name = _name_free_or_holding(workspace, stem, payload)
    destination = workspace.design_file(name)
    if not destination.is_file():
        destination.parent.mkdir(parents=True, exist_ok=True)
        write_bytes_atomic(destination, payload)
    return name


def checked_image_upload(filename: str, payload: bytes) -> tuple[str, str | None]:
    """An uploaded picture's stem and PIL format, once its name is a plain filename and its
    bytes a readable image; anything else is refused."""
    if not filename:
        raise RefusedError("the upload needs a filename")
    if filename != Path(filename).name:
        raise RefusedError(f"{filename!r} is not a plain filename")
    stem = Path(filename).stem
    # `Path(".png").stem` is ".png".
    if not stem or stem.startswith("."):
        raise RefusedError(f"{filename!r} has no name to save it under")
    try:
        with Image.open(BytesIO(payload)) as probe:
            kind = probe.format
            probe.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise RefusedError("that file is not a readable image") from exc
    return stem, kind


def _name_free_or_holding(workspace: Workspace, stem: str, payload: bytes) -> str:
    candidate, n = stem, 1
    while True:
        path = workspace.design_file(candidate)
        if not path.is_file() or path.read_bytes() == payload:
            return candidate
        n += 1
        candidate = f"{stem}-{n}"
