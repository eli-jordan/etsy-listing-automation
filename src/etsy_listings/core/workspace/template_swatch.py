"""The garment's shade on a colour-matrix template's photo, sampled where the design prints."""

from __future__ import annotations

import hashlib
from collections.abc import Callable
from contextlib import suppress
from functools import cache
from pathlib import Path

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.errors import MissingError, UserFacingError
from etsy_listings.core.render.config import BoundingBox, ColourMatrixTemplate
from etsy_listings.core.render.io import load_template_base
from etsy_listings.core.render.swatch import sample_swatch
from etsy_listings.core.render.types import RGB
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace

ColourHex = Callable[[str, str], str | None]
"""``(template, colour)`` → the garment's shade on that template's photo, or ``None``."""

_HEX_LENGTH = 7
_SWATCH_CACHE: BoundedCache[
    tuple[str, tuple[int | str, ...], tuple[tuple[float, float], ...]], str
] = BoundedCache(4096)


def _disk_swatch(
    workspace: Workspace,
    key: tuple[str, tuple[int | str, ...], tuple[tuple[float, float], ...]],
    compute: Callable[[], str],
) -> str:
    digest = hashlib.sha256(repr(key).encode()).hexdigest()
    record = workspace.cache("swatches", f"{digest}.txt")
    with suppress(OSError):
        saved = record.read_text(encoding="ascii").strip()
        if len(saved) == _HEX_LENGTH and saved.startswith("#"):
            return saved
    value = compute()
    with suppress(OSError):
        write_bytes_atomic(record, value.encode("ascii"))
    return value


def template_swatch(
    workspace: Workspace, name: str, colour: str, *, photo: Callable[[Path], RGB]
) -> str:
    config = template_state(workspace, name).require()
    if not isinstance(config, ColourMatrixTemplate):
        raise MissingError(f"{name!r} is not a colour-matrix template")
    scene = workspace.scene_photo(name, colour)
    if not scene.path.is_file():
        raise MissingError(f"no photo for {name!r} colour {colour!r}")
    if photo is load_template_base:
        resolved = scene.path.resolve()
        box = tuple((p.x, p.y) for p in config.bounding_box)
        key = (str(resolved).casefold(), file_version(resolved), box)
        return _SWATCH_CACHE.get_or_compute(
            key,
            lambda: _disk_swatch(
                workspace, key, lambda: _sample_hex(photo(scene.path), config.bounding_box)
            ),
        )
    return _sample_hex(photo(scene.path), config.bounding_box)


def _sample_hex(rgb: RGB, box: BoundingBox) -> str:
    red, green, blue = sample_swatch(rgb, box)
    return f"#{red:02x}{green:02x}{blue:02x}"


def swatches(workspace: Workspace, photo: Callable[[Path], RGB] = load_template_base) -> ColourHex:
    """Remembers each shade, and answers ``None`` for a template or photo without one."""

    @cache
    def colour_hex(template: str, colour: str) -> str | None:
        try:
            return template_swatch(workspace, template, colour, photo=photo)
        except (UserFacingError, OSError):
            return None

    return colour_hex
