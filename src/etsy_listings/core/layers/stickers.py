"""The sticker sets bundled with the app (technical design, *Stickers*): Fluent Emoji (MIT, its
licence beside the files) in ``stickers/fluent/``. A layer names one ``sticker:<set>/<name>``;
the renderer draws the file here and the editor loads it from ``GET /api/stickers/...``."""

from __future__ import annotations

import re
from dataclasses import dataclass
from importlib.resources import files
from pathlib import Path
from typing import Final

PREFIX: Final = "sticker:"
_NAME = re.compile(r"^[a-z0-9_]+$")


@dataclass(frozen=True)
class Sticker:
    collection: str
    name: str

    @property
    def src(self) -> str:
        return f"{PREFIX}{self.collection}/{self.name}"

    @property
    def label(self) -> str:
        return self.name.replace("_", " ")


def _root() -> Path:
    return Path(str(files("etsy_listings.core.layers").joinpath("stickers")))


def stickers() -> list[Sticker]:
    """Every bundled sticker, by set then name."""
    return [
        Sticker(folder.name, svg.stem)
        for folder in sorted(p for p in _root().iterdir() if p.is_dir())
        for svg in sorted(folder.glob("*.svg"))
        if _NAME.match(svg.stem)
    ]


def sticker_file(collection: str, name: str) -> Path | None:
    """The bundled SVG, or ``None`` when no such sticker ships."""
    if not (_NAME.match(collection) and _NAME.match(name)):
        return None
    path = _root() / collection / f"{name}.svg"
    return path if path.is_file() else None


def sticker_src_file(src: str) -> Path | None:
    """The file a layer's ``sticker:<set>/<name>`` draws, or ``None`` for another kind of src
    or a sticker that doesn't ship."""
    collection, slash, name = src.removeprefix(PREFIX).partition("/")
    if not src.startswith(PREFIX) or not slash:
        return None
    return sticker_file(collection, name)
