"""Append-only JSON Lines files: an order's log, a receipt's conversation and the backup history.
Callers hold the record's lock around both calls, so a read never sees an append in progress."""

from __future__ import annotations

import logging
from collections.abc import Iterable
from pathlib import Path
from typing import BinaryIO, Final

from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_bytes_atomic

_log = logging.getLogger(__name__)

NEWLINE: Final = b"\n"


def append_lines(path: Path, lines: Iterable[bytes]) -> None:
    """One write for every line given, so a crash keeps all of them or none whole."""
    data = b"".join(line + NEWLINE for line in lines)
    if not data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as stream:
        _drop_torn_tail(stream)
        stream.write(data)


def read_lines(path: Path) -> list[bytes]:
    """The file's complete lines, blank ones left out; ``[]`` for no file. Only a crash leaves
    a torn last line, which is skipped."""
    try:
        data = read_bytes_retrying(path)
    except FileNotFoundError:
        return []
    lines = data.split(NEWLINE)
    complete, tail = lines[:-1], lines[-1]
    if tail:
        _log.warning("%s: skipping a torn last line", path)
    return [line for line in complete if line.strip()]


def replace_lines(path: Path, lines: Iterable[bytes]) -> None:
    """The whole file rewritten atomically: only a one-off migration or the retention job's
    redaction rewrites an append-only file."""
    write_bytes_atomic(path, b"".join(line + NEWLINE for line in lines))


def _drop_torn_tail(stream: BinaryIO) -> None:
    """A crash mid-append leaves a last line with no newline. It never held a whole record, so
    it is cut before the next append rather than left in the middle of the file."""
    size = stream.seek(0, 2)
    if size == 0:
        return
    stream.seek(size - 1)
    if stream.read(1) == NEWLINE:
        return
    stream.seek(0)
    data = stream.read()
    stream.truncate(data.rfind(NEWLINE) + 1)
    stream.seek(0, 2)
