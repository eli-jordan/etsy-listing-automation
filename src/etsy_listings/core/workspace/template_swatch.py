"""The garment's shade on a colour-matrix template's photo, sampled where the design prints."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Collection
from contextlib import suppress
from functools import cache
from pathlib import Path
from typing import NamedTuple

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.errors import MissingError, UserFacingError
from etsy_listings.core.render.config import BoundingBox, ColourMatrixTemplate
from etsy_listings.core.render.io import load_template_base
from etsy_listings.core.render.swatch import sample_swatch
from etsy_listings.core.render.types import RGB
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace

ColourHex = Callable[[str, str], str | None]
"""``(template, colour)`` → the garment's shade on that template's photo, or ``None``."""

_HEX_LENGTH = 7
_SWATCH_CACHE: BoundedCache[_SwatchKey, str] = BoundedCache(4096)


def _load_swatch(workspace: Workspace, path_key: str, file_stamp: str) -> str | None:
    def query(conn: sqlite3.Connection) -> str | None:
        row = conn.execute(
            "SELECT hex FROM template_swatches WHERE path_key = ? AND file_stamp = ?",
            (path_key, file_stamp),
        ).fetchone()
        if row is None:
            return None
        saved = str(row[0])
        return saved if len(saved) == _HEX_LENGTH and saved.startswith("#") else None

    with suppress(OSError, sqlite3.Error):
        return cache_db(workspace).read_with_recovery(query)
    return None


def _load_swatches(workspace: Workspace, keys: list[_SwatchKey]) -> dict[_SwatchKey, str]:
    if not keys:
        return {}
    wanted = {key.path_key: key for key in keys}

    def query(conn: sqlite3.Connection) -> list[tuple[str, str, str]]:
        marks = ",".join("?" * len(wanted))
        return conn.execute(
            f"SELECT path_key, file_stamp, hex FROM template_swatches WHERE path_key IN ({marks})",
            list(wanted),
        ).fetchall()

    rows: list[tuple[str, str, str]] = []
    with suppress(OSError, sqlite3.Error):
        rows = cache_db(workspace).read_with_recovery(query)
    found: dict[_SwatchKey, str] = {}
    for path_key, file_stamp, saved in rows:
        key = wanted[path_key]
        if file_stamp == key.file_stamp and len(saved) == _HEX_LENGTH and saved.startswith("#"):
            found[key] = saved
            _SWATCH_CACHE.put(key, saved)
    return found


def _save_swatch(workspace: Workspace, path_key: str, file_stamp: str, value: str) -> None:
    def persist(conn: sqlite3.Connection) -> None:
        conn.execute(
            "INSERT OR REPLACE INTO template_swatches (path_key, file_stamp, hex) VALUES (?, ?, ?)",
            (path_key, file_stamp, value),
        )

    with suppress(OSError, sqlite3.Error):
        cache_db(workspace).write_with_recovery(persist)


def _cached_swatch(
    workspace: Workspace,
    path_key: str,
    file_stamp: str,
    compute: Callable[[], str],
) -> str:
    saved = _load_swatch(workspace, path_key, file_stamp)
    if saved is not None:
        return saved
    value = compute()
    _save_swatch(workspace, path_key, file_stamp, value)
    return value


def _colour_matrix(workspace: Workspace, name: str) -> ColourMatrixTemplate:
    config = template_state(workspace, name).require()
    if not isinstance(config, ColourMatrixTemplate):
        raise MissingError(f"{name!r} is not a colour-matrix template")
    return config


class _SwatchKey(NamedTuple):
    path_key: str
    version: tuple[int | str, ...]
    box: tuple[tuple[float, float], ...]

    @classmethod
    def of(cls, path: Path, config: ColourMatrixTemplate) -> _SwatchKey:
        resolved = path.resolve()
        box = tuple((p.x, p.y) for p in config.bounding_box)
        return cls(str(resolved).casefold(), file_version(resolved), box)

    @property
    def file_stamp(self) -> str:
        return repr((self.version, self.box))


def template_swatch(
    workspace: Workspace,
    name: str,
    colour: str,
    *,
    photo: Callable[[Path], RGB] = load_template_base,
) -> str:
    """The shade, memoised in memory and in ``cache.db`` when ``photo`` is the real loader."""
    config = _colour_matrix(workspace, name)
    scene = workspace.scene_photo(name, colour)
    if not scene.path.is_file():
        raise MissingError(f"no photo for {name!r} colour {colour!r}")
    if photo is not load_template_base:
        return _sample_hex(photo(scene.path), config.bounding_box)
    key = _SwatchKey.of(scene.path, config)
    return _SWATCH_CACHE.get_or_compute(
        key,
        lambda: _cached_swatch(
            workspace,
            key.path_key,
            key.file_stamp,
            lambda: _sample_hex(photo(scene.path), config.bounding_box),
        ),
    )


def template_swatches(
    workspace: Workspace, name: str, colours: Collection[str] | None = None
) -> dict[str, str]:
    """Each colour's shade (every photo's when ``colours`` is ``None``), reading the template
    and listing its photos once and the persisted shades in one query; a colour without a
    readable photo is left out."""
    config = _colour_matrix(workspace, name)
    keys: dict[str, tuple[Path, _SwatchKey]] = {}
    for colour, path in workspace.template_base_images(name, colours).items():
        with suppress(OSError):
            keys[colour] = (path, _SwatchKey.of(path, config))
    found = {colour: _SWATCH_CACHE.get(key) for colour, (_, key) in keys.items()}
    missing = [key for colour, (_, key) in keys.items() if found[colour] is None]
    saved = _load_swatches(workspace, missing)
    for colour, (path, key) in keys.items():
        if found[colour] is None:
            found[colour] = saved.get(key) or _sample_and_save(workspace, path, key, config)
    return {colour: hex_colour for colour, hex_colour in found.items() if hex_colour is not None}


def _sample_and_save(
    workspace: Workspace, path: Path, key: _SwatchKey, config: ColourMatrixTemplate
) -> str | None:
    try:
        value = _sample_hex(load_template_base(path), config.bounding_box)
    except (OSError, ValueError):
        return None
    _save_swatch(workspace, key.path_key, key.file_stamp, value)
    _SWATCH_CACHE.put(key, value)
    return value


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
