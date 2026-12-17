"""The list thumbnail every router serves: size, transparency and caching.

Subject: ``server.api.files.thumbnail_response``.
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

from PIL import Image

from etsy_listings.server.api import files as files_api
from etsy_listings.server.api.files import THUMBNAIL_MAX, thumbnail_response


def _design(path: Path, colour: tuple[int, int, int, int] = (200, 30, 30, 255)) -> Path:
    image = Image.new("RGBA", (800, 400), (0, 0, 0, 0))
    image.paste(colour, (300, 100, 500, 300))
    image.save(path)
    return path


def _decoded(source: Path) -> Image.Image:
    return Image.open(BytesIO(bytes(thumbnail_response(source).body)))


def test_a_thumbnail_fits_the_longest_edge_cap(tmp_path: Path) -> None:
    assert max(_decoded(_design(tmp_path / "design.png")).size) == THUMBNAIL_MAX


def test_a_transparent_background_stays_transparent_rather_than_black(tmp_path: Path) -> None:
    thumbnail = _decoded(_design(tmp_path / "design.png"))

    assert thumbnail.mode == "RGBA"
    assert thumbnail.getpixel((0, 0))[3] == 0


def test_a_thumbnail_is_revalidated_so_a_replaced_file_shows_without_a_hard_refresh(
    tmp_path: Path,
) -> None:
    response = thumbnail_response(_design(tmp_path / "design.png"))

    assert response.headers["cache-control"] == "no-cache"


def test_thumbnail_answers_304_for_matching_etag_and_invalidates_when_source_changes(
    tmp_path: Path,
) -> None:
    source = _design(tmp_path / "design.png", (200, 30, 30, 255))
    first = thumbnail_response(source)
    etag = first.headers["etag"]

    not_modified = thumbnail_response(source, if_none_match=etag)
    assert not_modified.status_code == 304
    assert not_modified.headers["etag"] == etag

    _design(source, (30, 200, 30, 255))
    refreshed = thumbnail_response(source, if_none_match=etag)
    assert refreshed.status_code == 200
    assert refreshed.headers["etag"] != etag
    assert refreshed.body != first.body


def test_thumbnail_reuses_disk_cache_after_memory_eviction(tmp_path: Path) -> None:
    source = _design(tmp_path / "design.png")
    cache_dir = tmp_path / "thumb-cache"
    first = thumbnail_response(source, cache_dir=cache_dir)
    cached_files = list(cache_dir.glob("*.png"))
    assert len(cached_files) == 1

    files_api._THUMBNAIL_CACHE.clear()
    second = thumbnail_response(source, cache_dir=cache_dir)
    assert second.status_code == 200
    assert second.body == first.body
    assert second.headers["etag"] == first.headers["etag"]
