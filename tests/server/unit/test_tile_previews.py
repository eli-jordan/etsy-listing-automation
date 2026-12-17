"""A scene's gallery tile is one picture, however its requests interleave."""

from __future__ import annotations

from io import BytesIO
from pathlib import Path
from typing import Literal

import pytest
from PIL import Image, ImageDraw

from etsy_listings.server.api import scene_responses

IDENTITY = "sha256:tile-race"
_Shrunk = Literal["tile", "editor"]


def _scene_png() -> bytes:
    scene = Image.new("RGB", (1500, 1800), (60, 90, 70))
    draw = ImageDraw.Draw(scene)
    for line in range(40):
        draw.text((200, 100 + line * 40), "Meet Hello Rocky " * 6, fill=(250, 240, 230))
    buffer = BytesIO()
    scene.save(buffer, "PNG")
    return buffer.getvalue()


def _tile_now(cache_dir: Path) -> bytes | None:
    found = scene_responses.cached_webp_response(IDENTITY, scale="tile", cache_dir=cache_dir)
    return None if found is None else bytes(found.body)


def test_a_request_while_the_previews_are_stored_gets_the_same_tile(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = scene_responses._store_cached_webp
    between: list[bytes | None] = []

    def store_then_ask(
        scope: str, identity: str, scale: _Shrunk, data: bytes, cache_dir: Path | None
    ) -> None:
        store(scope, identity, scale, data, cache_dir)
        if len(between) < 2:
            between.append(None)
            between[-1] = _tile_now(tmp_path)

    monkeypatch.setattr(scene_responses, "_store_cached_webp", store_then_ask)
    tile = scene_responses._shrunk_webp(IDENTITY, _scene_png, tmp_path, scale="tile")

    assert [seen for seen in between if seen is not None and seen != tile] == []
    assert _tile_now(tmp_path) == tile


def test_a_request_that_missed_the_tile_just_before_it_was_stored_gets_the_same_tile(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    read = scene_responses._read_cached_webp
    stored: list[bytes] = []

    def miss_then_store(
        scope: str, identity: str, scale: _Shrunk, cache_dir: Path | None
    ) -> bytes | None:
        found = read(scope, identity, scale, cache_dir)
        if not stored:
            stored.append(b"")
            stored[0] = scene_responses._shrunk_webp(IDENTITY, _scene_png, tmp_path, scale="tile")
        return found

    monkeypatch.setattr(scene_responses, "_read_cached_webp", miss_then_store)

    assert _tile_now(tmp_path) == stored[0]
