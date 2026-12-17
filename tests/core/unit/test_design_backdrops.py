from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.application import design_backdrops
from etsy_listings.core.application.design_backdrops import design_backdrop, wait_for_measuring
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.workspace import Workspace


def _design(path: Path, colour: tuple[int, int, int, int]) -> Path:
    image = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    image.paste(colour, (16, 16, 48, 48))
    image.save(path)
    return path


def _measured(workspace: Workspace, path: Path) -> str | None:
    design_backdrop(workspace, path)
    wait_for_measuring()
    return design_backdrop(workspace, path)


@pytest.mark.parametrize(
    ("colour", "backdrop"),
    [((20, 20, 30, 255), "light"), ((240, 235, 220, 255), "dark"), ((0, 0, 0, 0), "dark")],
)
def test_a_design_gets_the_backdrop_its_visible_pixels_read_against(
    workspace: Workspace, tmp_path: Path, colour: tuple[int, int, int, int], backdrop: str
) -> None:
    assert _measured(workspace, _design(tmp_path / "art.png", colour)) == backdrop


def test_a_design_not_measured_yet_has_none_while_it_is_measured_off_the_request(
    workspace: Workspace, tmp_path: Path
) -> None:
    art = _design(tmp_path / "art.png", (20, 20, 30, 255))

    assert design_backdrop(workspace, art) is None
    wait_for_measuring()
    assert design_backdrop(workspace, art) == "light"


def test_the_answer_is_saved_so_a_restarted_server_does_not_measure_again(
    workspace: Workspace, tmp_path: Path
) -> None:
    art = _design(tmp_path / "art.png", (20, 20, 30, 255))
    _measured(workspace, art)
    assert not workspace.cache(layout.DESIGN_BACKDROPS_DIR).exists()
    with cache_db(workspace).write() as conn:
        updated = conn.execute(
            "UPDATE design_backdrops SET backdrop = 'dark' WHERE path_key = ?",
            (str(art.resolve()).casefold(),),
        ).rowcount
    assert updated == 1
    design_backdrops._BY_FILE.clear()  # a restart

    assert design_backdrop(workspace, art) == "dark"


def test_a_changed_design_is_measured_again(workspace: Workspace, tmp_path: Path) -> None:
    art = _design(tmp_path / "art.png", (20, 20, 30, 255))
    assert _measured(workspace, art) == "light"

    _design(art, (240, 235, 220, 255))
    design_backdrops._BY_FILE.clear()  # a restart

    assert design_backdrop(workspace, art) is None
    wait_for_measuring()
    assert design_backdrop(workspace, art) == "dark"


def test_a_file_that_is_not_an_image_has_no_backdrop(workspace: Workspace, tmp_path: Path) -> None:
    broken = tmp_path / "broken.png"
    broken.write_bytes(b"not a png")

    assert _measured(workspace, broken) is None
    assert design_backdrop(workspace, tmp_path / "missing.png") is None
