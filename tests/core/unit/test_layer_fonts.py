"""The one font resolver (technical design, *Fonts*): PR 4 adds the download; until then a font
is found in the workspace's font cache or is a clear refusal."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.layers.fonts import FontMissingError, font_file
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import a_context


def _workspace(root: Path) -> Workspace:
    return a_context(root).workspace


def test_a_cached_font_is_found_by_family_and_weight(workspace_root: Path) -> None:
    workspace = _workspace(workspace_root)
    cached = workspace_root / ".cache" / "fonts" / "Bebas-Neue-700.ttf"
    cached.parent.mkdir(parents=True)
    cached.write_bytes(b"ttf")

    assert font_file(workspace, "Bebas Neue", 700) == cached


def test_a_missing_font_names_the_family_and_weight(workspace_root: Path) -> None:
    with pytest.raises(FontMissingError, match=r"Bebas Neue \(weight 400\)"):
        font_file(_workspace(workspace_root), "Bebas Neue", 400)


def test_a_family_cannot_name_a_path_outside_the_cache(workspace_root: Path) -> None:
    with pytest.raises(FontMissingError):
        font_file(_workspace(workspace_root), "../../secrets", 400)
