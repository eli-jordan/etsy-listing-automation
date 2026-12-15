"""What every uploaded file is checked for before it is saved."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

from PIL import Image, UnidentifiedImageError

from etsy_listings.core.errors import RefusedError


def plain_stem(filename: str) -> str:
    """The name to save an upload under. Refused rather than sanitised: the stem of
    ``../../evil.png`` is a harmless ``evil``."""
    if not filename:
        raise RefusedError("the upload needs a filename")
    path = Path(filename)
    if filename != path.name or "\\" in filename:
        raise RefusedError(f"{filename!r} is not a plain filename")
    # `Path(".png").stem` is ".png", with no suffix.
    if path.stem.startswith("."):
        raise RefusedError(f"{filename!r} has no name to save it under")
    return path.stem


def picture_format(payload: bytes) -> str | None:
    """Pillow's name for what ``payload`` is, such as ``PNG``."""
    try:
        with Image.open(BytesIO(payload)) as probe:
            kind: str | None = probe.format
            probe.verify()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise RefusedError("that file is not a readable image") from exc
    return kind
