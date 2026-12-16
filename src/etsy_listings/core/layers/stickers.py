"""The stickers layers can use (technical design, *Stickers*): the seller's own, in the workspace's
``stickers/``, and the sets bundled with the app, Fluent Emoji (MIT, its licence beside the files)
in ``stickers/fluent/`` here. A layer names a bundled one ``sticker:<set>/<name>``."""

from __future__ import annotations

import re
from dataclasses import dataclass
from importlib.resources import files
from pathlib import Path
from typing import Final

from etsy_listings.core.workspace.workspace import Workspace

PREFIX: Final = "sticker:"
_NAME = re.compile(r"^[a-z0-9_]+$")


@dataclass(frozen=True)
class Sticker:
    src: str
    """What a layer stores."""
    label: str
    uploaded: bool = False
    """The seller's own."""

    @classmethod
    def of_upload(cls, workspace: Workspace, path: Path) -> Sticker:
        return cls(workspace.relative_path(path), path.stem, uploaded=True)


def _root() -> Path:
    return Path(str(files("etsy_listings.core.layers").joinpath("stickers")))


def stickers(workspace: Workspace) -> list[Sticker]:
    """The seller's own by name, then every bundled one by set then name."""
    return [Sticker.of_upload(workspace, path) for path in workspace.sticker_files()] + [
        Sticker(f"{PREFIX}{folder.name}/{svg.stem}", svg.stem.replace("_", " "))
        for folder in sorted(p for p in _root().iterdir() if p.is_dir())
        for svg in sorted(folder.glob("*.svg"))
        if _NAME.match(svg.stem)
    ]


def sticker_src_file(src: str) -> Path | None:
    """The bundled SVG a layer's ``sticker:<set>/<name>`` draws, or ``None`` for another kind of
    src or a sticker that doesn't ship."""
    collection, _, name = src.removeprefix(PREFIX).partition("/")
    if not (src.startswith(PREFIX) and _NAME.match(collection) and _NAME.match(name)):
        return None
    path = _root() / collection / f"{name}.svg"
    return path if path.is_file() else None
