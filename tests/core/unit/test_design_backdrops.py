from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.application.design_backdrops import design_backdrop
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace


def _design(path: Path, colour: tuple[int, int, int, int]) -> Path:
    image = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    image.paste(colour, (16, 16, 48, 48))
    image.save(path)
    return path


@pytest.mark.parametrize(
    ("colour", "backdrop"),
    [((20, 20, 30, 255), "light"), ((240, 235, 220, 255), "dark"), ((0, 0, 0, 0), "dark")],
)
def test_a_design_gets_the_backdrop_its_visible_pixels_read_against(
    workspace: Workspace, tmp_path: Path, colour: tuple[int, int, int, int], backdrop: str
) -> None:
    assert design_backdrop(workspace, _design(tmp_path / "art.png", colour)) == backdrop


def test_the_answer_is_kept_by_the_design_bytes_so_a_copy_is_not_measured_again(
    workspace: Workspace, tmp_path: Path
) -> None:
    design_backdrop(workspace, _design(tmp_path / "dark.png", (20, 20, 30, 255)))
    [record] = workspace.cache(layout.DESIGN_BACKDROPS_DIR).iterdir()
    record.write_text("dark", encoding="ascii")

    copy = tmp_path / "copy.png"
    copy.write_bytes((tmp_path / "dark.png").read_bytes())

    assert design_backdrop(workspace, copy) == "dark"


def test_a_file_that_is_not_an_image_has_no_backdrop(workspace: Workspace, tmp_path: Path) -> None:
    broken = tmp_path / "broken.png"
    broken.write_bytes(b"not a png")

    assert design_backdrop(workspace, broken) is None
    assert design_backdrop(workspace, tmp_path / "missing.png") is None
