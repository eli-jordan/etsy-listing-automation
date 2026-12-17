"""Queues events in memory and writes them to SQLite from one background thread."""

from __future__ import annotations

import itertools
import json
import logging
import secrets
import sqlite3
import threading
import time
from collections import deque
from collections.abc import Mapping
from contextlib import closing
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final, Literal, NamedTuple

from etsy_listings.core.telemetry.schema import INSERT, SCHEMA

logger = logging.getLogger(__name__)

Device = Literal["phone", "desktop", "extension", "other"]

FLUSH_SECONDS: Final = 2.0
QUEUE_LIMIT: Final = 20_000
KEEP_SECONDS: Final = 30 * 24 * 3600.0
PRUNE_EVERY_SECONDS: Final = 24 * 3600.0
MAX_DRIFT_SECONDS: Final = 0.05


class Event(NamedTuple):
    kind: str
    name: str
    started_at: float
    """Unix seconds."""
    duration_ms: float
    id: str
    trace_id: str
    """The id of the request, run or job this belongs to; a browser resource carries the id of
    the request that answered it."""
    parent_id: str | None = None
    session_id: str | None = None
    view_id: str | None = None
    device: Device | None = None
    attributes: Mapping[str, Any] = {}


@dataclass
class Recorder:
    path: Path
    app: str
    version: str
    flush_seconds: float = FLUSH_SECONDS
    id: str = field(default_factory=lambda: secrets.token_hex(4))
    _queue: deque[Event] = field(default_factory=deque, init=False, repr=False)
    _dropped: int = field(default=0, init=False)
    _stop: threading.Event = field(default_factory=threading.Event, init=False, repr=False)
    _thread: threading.Thread | None = field(default=None, init=False, repr=False)

    def __post_init__(self) -> None:
        self._ids = itertools.count(1)
        self._epoch = time.time() - time.perf_counter()

    def next_id(self) -> str:
        return f"{self.id}-{next(self._ids):x}"

    def wall(self, clock: float) -> float:
        """``time.perf_counter()``'s ``clock`` as Unix seconds. Windows steps ``time.time()``
        by about 15 ms, too coarse to order the spans of one request."""
        return self._epoch + clock

    def put(self, event: Event) -> None:
        if len(self._queue) >= QUEUE_LIMIT:
            self._dropped += 1
            return
        self._queue.append(event)

    def start(self) -> None:
        self._thread = threading.Thread(target=self._write, name="telemetry", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join()

    def _write(self) -> None:
        """Telemetry never takes the app down: a database that can't be opened or written
        costs the events, and a line in the log."""
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with closing(sqlite3.connect(self.path, timeout=10)) as db:
                self._prepare(db)
                self._write_until_stopped(db)
        except (OSError, sqlite3.Error):
            logger.warning("telemetry stopped: can't write %s", self.path, exc_info=True)

    def _prepare(self, db: sqlite3.Connection) -> None:
        db.execute("PRAGMA journal_mode = WAL")
        db.execute("PRAGMA synchronous = NORMAL")
        db.executescript(SCHEMA)
        db.execute(
            "INSERT INTO launch (id, started_at, app, version) VALUES (?, ?, ?, ?)",
            (self.id, time.time(), self.app, self.version),
        )
        db.commit()

    def _write_until_stopped(self, db: sqlite3.Connection) -> None:
        prune_at = 0.0
        stopping = False
        while not stopping:
            stopping = self._stop.wait(self.flush_seconds)
            self._correct_clock()
            try:
                self._flush(db)
                if time.monotonic() >= prune_at:
                    self._prune(db)
                    prune_at = time.monotonic() + PRUNE_EVERY_SECONDS
            except sqlite3.OperationalError:
                logger.warning("telemetry lost a batch of events", exc_info=True)
                db.rollback()

    def _correct_clock(self) -> None:
        epoch = time.time() - time.perf_counter()
        if abs(epoch - self._epoch) > MAX_DRIFT_SECONDS:
            self._epoch = epoch

    def _flush(self, db: sqlite3.Connection) -> None:
        events = [self._queue.popleft() for _ in range(len(self._queue))]
        if not events:
            return
        db.executemany(INSERT, [self._row(event) for event in events])
        if self._dropped:
            db.execute("UPDATE launch SET dropped = ? WHERE id = ?", (self._dropped, self.id))
        db.commit()

    def _row(self, event: Event) -> tuple[object, ...]:
        return (self.id, *event[:-1], json.dumps(event.attributes, default=str))

    def _prune(self, db: sqlite3.Connection) -> None:
        oldest = time.time() - KEEP_SECONDS
        db.execute("DELETE FROM event WHERE started_at < ?", (oldest,))
        db.execute(
            "DELETE FROM launch WHERE started_at < ? AND id <> ?"
            " AND NOT EXISTS (SELECT 1 FROM event WHERE launch_id = launch.id)",
            (oldest, self.id),
        )
        db.commit()
