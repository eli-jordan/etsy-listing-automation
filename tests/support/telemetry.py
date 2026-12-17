"""Records the timings of a block into a database the test then queries."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from etsy_listings.core.telemetry import Recorder, recording


@dataclass(frozen=True)
class Timings:
    path: Path

    def query(self, sql: str) -> list[dict[str, Any]]:
        with closing(sqlite3.connect(self.path)) as db:
            db.row_factory = sqlite3.Row
            return [dict(row) for row in db.execute(sql)]


@contextmanager
def recorded(folder: Path, *, flush_seconds: float = 60.0) -> Iterator[Timings]:
    """Query the timings once the block has ended: stopping writes them."""
    path = folder / "telemetry.db"
    with recording(Recorder(path, app="test", version="v1", flush_seconds=flush_seconds)):
        yield Timings(path)
