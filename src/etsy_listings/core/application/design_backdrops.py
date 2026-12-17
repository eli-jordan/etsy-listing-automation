"""The backdrop a list draws a design on: light behind a dark design, dark behind a light one."""

from __future__ import annotations

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from pathlib import Path
from typing import Literal

from PIL import Image

from etsy_listings.core.ai.viewable import mean_luminance
from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.sqlite import cache_db
from etsy_listings.core.workspace.workspace import Workspace

Backdrop = Literal["light", "dark"]

LIGHT_BELOW = 0.42 * 255
"""Mean luminance of a design's visible pixels under which it reads better on a light
backdrop."""

SAMPLE_EDGE = 32
"""The design is measured from a copy this many px square."""

_BY_FILE: BoundedCache[tuple[str | int, ...], Backdrop] = BoundedCache(4096)
"""Spares a list from reading every saved answer on every request."""

_SAVED: dict[str, Backdrop] = {"light": "light", "dark": "dark"}

_MEASURING: set[tuple[str | int, ...]] = set()
_MEASURER = ThreadPoolExecutor(max_workers=1, thread_name_prefix="design-backdrop")
"""A design is measured once, off the request: a print file can be 100M pixels, and a
shop's first list would otherwise wait on every one of them."""


def design_backdrop(workspace: Workspace, path: Path) -> Backdrop | None:
    """``None`` until the design has been measured (it is queued now), and for a file that
    cannot be read as an image."""
    try:
        resolved = path.resolve()
        version = file_version(resolved)
    except OSError:
        return None
    path_key = str(resolved).casefold()
    key = (path_key, *version)
    cached = _BY_FILE.get(key)
    if cached is not None:
        return cached
    file_stamp = repr(version)
    saved = _load_backdrop(workspace, path_key, file_stamp)
    if saved is not None:
        _BY_FILE.put(key, saved)
        return saved
    if key not in _MEASURING:
        _MEASURING.add(key)
        _MEASURER.submit(_measure, workspace, resolved, path_key, file_stamp, key)
    return None


def _load_backdrop(workspace: Workspace, path_key: str, file_stamp: str) -> Backdrop | None:
    def query(conn: sqlite3.Connection) -> Backdrop | None:
        row = conn.execute(
            "SELECT backdrop FROM design_backdrops WHERE path_key = ? AND file_stamp = ?",
            (path_key, file_stamp),
        ).fetchone()
        return _SAVED.get(row[0]) if row is not None else None

    with suppress(OSError, sqlite3.Error):
        return cache_db(workspace).read_with_recovery(query)
    return None


def _save_backdrop(
    workspace: Workspace, path_key: str, file_stamp: str, backdrop: Backdrop
) -> None:
    if not workspace.root.is_dir():
        return

    def persist(conn: sqlite3.Connection) -> None:
        conn.execute(
            "INSERT OR REPLACE INTO design_backdrops (path_key, file_stamp, backdrop) "
            "VALUES (?, ?, ?)",
            (path_key, file_stamp, backdrop),
        )

    cache_db(workspace).write_with_recovery(persist)


def _measure(
    workspace: Workspace,
    path: Path,
    path_key: str,
    file_stamp: str,
    key: tuple[str | int, ...],
) -> None:
    try:
        backdrop = measure_backdrop(path)
        _save_backdrop(workspace, path_key, file_stamp, backdrop)
        _BY_FILE.put(key, backdrop)
    except (OSError, ValueError, sqlite3.Error):
        pass  # not an image: it stays without a backdrop until the file changes
    finally:
        _MEASURING.discard(key)


def wait_for_measuring() -> None:
    """Returns once every design queued so far has been measured (for tests)."""
    _MEASURER.submit(lambda: None).result()


def measure_backdrop(path: Path) -> Backdrop:
    with Image.open(path) as image:
        small = image.convert("RGBA").resize((SAMPLE_EDGE, SAMPLE_EDGE))
    luma = mean_luminance(small)
    return "light" if luma is not None and luma < LIGHT_BELOW else "dark"
