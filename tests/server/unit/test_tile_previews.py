"""A scene's gallery tile is one picture, however its requests interleave."""

from __future__ import annotations

import threading
import time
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


def test_an_editor_and_a_tile_asked_at_once_encode_the_scene_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    identity = "sha256:single-flight"
    lookups: list[_Shrunk] = []
    encodes: list[_Shrunk] = []
    cached, encode = scene_responses._cached_shrunk, scene_responses._encode_shrunk_webp

    def looking(scope: str, wanted: str, scale: _Shrunk, cache_dir: Path | None) -> bytes | None:
        lookups.append(scale)
        return cached(scope, wanted, scale, cache_dir)

    def encoding(*args, scale: _Shrunk, **kwargs) -> bytes:
        encodes.append(scale)
        return encode(*args, scale=scale, **kwargs)

    def slow_png() -> bytes:
        deadline = time.monotonic() + 5
        while len(lookups) < 3 and time.monotonic() < deadline:
            time.sleep(0.01)
        return _scene_png()

    monkeypatch.setattr(scene_responses, "_cached_shrunk", looking)
    monkeypatch.setattr(scene_responses, "_encode_shrunk_webp", encoding)
    answers: dict[_Shrunk, bytes] = {}

    def ask(scale: _Shrunk) -> None:
        answers[scale] = scene_responses._shrunk_webp(identity, slow_png, tmp_path, scale=scale)

    editor = threading.Thread(target=ask, args=("editor",))
    editor.start()
    while not lookups:
        time.sleep(0.01)
    tile = threading.Thread(target=ask, args=("tile",))
    tile.start()
    editor.join(10)
    tile.join(10)

    assert encodes == ["editor"]
    stored = scene_responses.cached_webp_response(identity, scale="tile", cache_dir=tmp_path)
    assert stored is not None
    assert answers["tile"] == bytes(stored.body)
    assert answers["editor"] != answers["tile"]
