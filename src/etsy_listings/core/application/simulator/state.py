"""The simulator's records, one JSON file in the simulator workspace: the fake buyers'
conversations, the fake Etsy receipts and reviews, and the fake Printify orders.

The server's request threads and its timed jobs both write it, so every change runs under
one process-wide lock and is written atomically before the lock is released."""

from __future__ import annotations

import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel

from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic

FIRST_RECEIPT = 9_000_000_001
"""Far above any receipt id Etsy has issued to the shop, so a simulated order can never
share a folder, or an extension record, with a real one."""

Sender = Literal["buyer", "seller"]


class SimMessage(BaseModel):
    id: str
    sender: Sender
    text: str
    at: datetime
    files: list[str] = []
    """Upload names in the simulator's uploads folder, in the order they were attached."""


class SimConversation(BaseModel):
    receipt: int
    buyer: str
    place: str = ""
    unread: bool = False
    checkout_note: str | None = None
    created_at: datetime
    messages: list[SimMessage] = []


class RecordedTurn(BaseModel):
    """A message a pin week's agent would have had: the simulator starts no T3 thread for it."""

    at: datetime
    thread: str
    title: str | None = None
    """Set on the message that started the thread."""
    message: str


class SimRecords(BaseModel):
    conversations: list[SimConversation] = []
    receipts: list[dict[str, Any]] = []
    """Etsy receipts as the API returns them, for the fake receipt client."""
    printify_orders: list[dict[str, Any]] = []
    reviews: list[dict[str, Any]] = []
    """Etsy shop reviews as the API returns them, for the fake review client."""
    pinterest_turns: list[RecordedTurn] = []
    printify_next: int = 0
    next_receipt: int = FIRST_RECEIPT
    next_message: int = 1
    uploads: int = 0
    """How many uploads have been named; the next takes the next number."""

    def conversation(self, receipt: int) -> SimConversation | None:
        return next((c for c in self.conversations if c.receipt == receipt), None)


_LOCK = threading.RLock()


class SimulatorState:
    def __init__(self, root: Path) -> None:
        self.root = root

    @property
    def folder(self) -> Path:
        return self.root / layout.SIMULATOR_DIR

    @property
    def uploads(self) -> Path:
        return self.folder / layout.SIMULATOR_UPLOADS_DIR

    @property
    def path(self) -> Path:
        return self.folder / layout.SIMULATOR_STATE_FILE

    def read(self) -> SimRecords:
        with _LOCK:
            return self._read_locked()

    @contextmanager
    def change(self) -> Iterator[SimRecords]:
        """The records to change in place; written when the block ends without an error."""
        with _LOCK:
            records = self._read_locked()
            yield records
            write_json_atomic(self.path, records.model_dump(mode="json"))

    def apply[T](self, change: Callable[[SimRecords], T]) -> T:
        with self.change() as records:
            return change(records)

    def save_upload(self, data: bytes, suffix: str) -> str:
        """The upload's name, unique in the uploads folder."""
        with self.change() as records:
            records.uploads += 1
            name = f"{records.uploads:05d}{suffix}"
        self.uploads.mkdir(parents=True, exist_ok=True)
        (self.uploads / name).write_bytes(data)
        return name

    def upload_path(self, name: str) -> Path | None:
        """The file for an upload name, or None for anything that isn't one."""
        if not name or Path(name).name != name or name.startswith("."):
            return None
        path = self.uploads / name
        return path if path.is_file() else None

    def _read_locked(self) -> SimRecords:
        try:
            return SimRecords.model_validate_json(read_bytes_retrying(self.path))
        except FileNotFoundError:
            return SimRecords()
