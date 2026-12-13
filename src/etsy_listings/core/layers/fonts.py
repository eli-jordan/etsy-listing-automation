"""The one resolver of the font files layers draw with (technical design, *Fonts*).

The render stage calls :func:`font_file` and hashes the bytes into the image's recipe, so a
font file whose bytes change re-renders the images that use it. PR 4 fetches missing files from
Google Fonts into the same cache; until then a font that isn't there is a clear refusal.
"""

from __future__ import annotations

import re
from pathlib import Path

from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.workspace.workspace import Workspace

_FAMILY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ]*$")


class FontMissingError(UserFacingError):
    def __init__(self, family: str, weight: int) -> None:
        super().__init__(f"The font {family} (weight {weight}) isn't in the font cache")


def font_file(workspace: Workspace, family: str, weight: int) -> Path:
    if _FAMILY.match(family):
        path = workspace.font_cache_dir() / f"{family.replace(' ', '-')}-{weight}.ttf"
        if path.is_file():
            return path
    raise FontMissingError(family, weight)
