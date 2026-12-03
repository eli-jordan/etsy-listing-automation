"""Custom orders on disk (ADR-0063), on the batch record-store pattern
(``core/batches/records.py``): a pydantic snapshot with a schema version,
written atomically under a per-order lock, beside an append-only event log.

The lock is per process, like the batch stores' and ``core/workspace/locks.py``'s:
the UI server is the only writer (ADR-0065), so it does not reach the CLI.
"""

from __future__ import annotations

import json
import logging
import threading
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from typing import BinaryIO, Final

from pydantic import ValidationError

from etsy_listings.core.errors import MissingError
from etsy_listings.core.orders.events import StatusChanged
from etsy_listings.core.orders.model import SCHEMA, Event, Order
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

_GUARD = threading.Lock()
_LOCKS: dict[str, threading.RLock] = {}

_NEWLINE: Final = b"\n"


class OrderNotFoundError(MissingError):
    def __init__(self, receipt: int) -> None:
        super().__init__(f"no custom order {receipt}")
        self.receipt = receipt


class StatusWriteError(ValueError):
    """A write that would change ``status`` without its status event. Only
    ``transitions`` changes status, through :meth:`OrderStore.create` and
    :meth:`OrderStore.commit`."""


class OrderStore:
    def __init__(self, workspace: Workspace) -> None:
        self._workspace = workspace

    @property
    def workspace(self) -> Workspace:
        return self._workspace

    @contextmanager
    def lock(self, receipt: int) -> Iterator[None]:
        """The order's lock. Re-entrant, so a transition holding it can append its event."""
        key = str(self._workspace.order_dir(receipt).absolute()).casefold()
        with _GUARD:
            lock = _LOCKS.setdefault(key, threading.RLock())
        with lock:
            yield

    def receipts(self) -> list[int]:
        return self._workspace.order_receipts()

    def all(self) -> list[Order]:
        return [order for receipt in self.receipts() if (order := self.load(receipt))]

    def load(self, receipt: int) -> Order | None:
        """``None`` for no snapshot, and for one that doesn't read, which is logged: every job
        and page skips it."""
        try:
            raw = json.loads(read_bytes_retrying(self._workspace.order_file(receipt)))
        except FileNotFoundError:
            return None
        except (OSError, ValueError) as exc:
            _log.warning("order %s: its order.json doesn't read: %s", receipt, exc)
            return None
        if not isinstance(raw, dict) or raw.get("schema") != SCHEMA:
            _log.warning("order %s: its order.json isn't schema %s", receipt, SCHEMA)
            return None
        try:
            return Order.model_validate(raw)
        except ValidationError as exc:
            _log.warning("order %s: its order.json doesn't validate: %s", receipt, exc)
            return None

    def require(self, receipt: int) -> Order:
        order = self.load(receipt)
        if order is None:
            raise OrderNotFoundError(receipt)
        return order

    def update(self, receipt: int, change: Callable[[Order], Order]) -> Order:
        """Rewrite the snapshot with ``change`` applied, refusing a change of status."""
        with self.lock(receipt):
            before = self.require(receipt)
            after = change(before)
            if after.status != before.status:
                raise StatusWriteError(
                    f"order {receipt}: status {before.status} -> {after.status} outside a "
                    f"transition"
                )
            self._save(after)
            return after

    def create(self, order: Order, status_event: Event, later: Sequence[Event] = ()) -> bool:
        """Write the order, then its first status event and the ``later`` events in one
        append, only if it has no snapshot yet (*Idempotency*). A folder a crash left without
        ``order.json`` is finished, not skipped. ``transitions.intake`` is the caller."""
        _check_status_event(order, status_event)
        with self.lock(order.receipt):
            if self._workspace.order_file(order.receipt).exists():
                return False
            self._save(order)
            self.append(order.receipt, status_event, *later)
            return True

    def commit(self, order: Order, status_event: Event) -> None:
        """Write a status change with the event that records it. Only ``transitions`` calls
        this, holding the order's lock."""
        _check_status_event(order, status_event)
        with self.lock(order.receipt):
            self._save(order)
            self.append(order.receipt, status_event)

    def append(self, receipt: int, event: Event, *more: Event) -> None:
        """One write for every event given, so a crash keeps all of them or none whole."""
        lines = b"".join(e.model_dump_json().encode("utf-8") + _NEWLINE for e in (event, *more))
        events_file = self._workspace.order_events_file(receipt)
        with self.lock(receipt), events_file.open("a+b") as stream:
            _drop_torn_tail(stream)
            stream.write(lines)

    def events(self, receipt: int) -> list[Event]:
        """Under the lock, so an append in progress never reads as torn; only a crash leaves
        a torn last line."""
        try:
            with self.lock(receipt):
                data = read_bytes_retrying(self._workspace.order_events_file(receipt))
        except FileNotFoundError:
            return []
        lines = data.split(_NEWLINE)
        complete, tail = lines[:-1], lines[-1]
        if tail:
            _log.warning("order %s: skipping a torn last line in its events", receipt)
        return [Event.model_validate_json(line) for line in complete if line.strip()]

    def _save(self, order: Order) -> None:
        write_json_atomic(
            self._workspace.order_file(order.receipt),
            order.model_dump(mode="json", by_alias=True),
        )


def _check_status_event(order: Order, event: Event) -> None:
    body = event.body
    if not isinstance(body, StatusChanged) or body.to != order.status:
        raise StatusWriteError(
            f"order {order.receipt}: a {order.status} snapshot needs a status event to it"
        )


def _drop_torn_tail(stream: BinaryIO) -> None:
    """A crash mid-append leaves a last line with no newline. It never held a whole event, so
    it is cut before the next append rather than left in the middle of the log."""
    size = stream.seek(0, 2)
    if size == 0:
        return
    stream.seek(size - 1)
    if stream.read(1) == _NEWLINE:
        return
    stream.seek(0)
    data = stream.read()
    stream.truncate(data.rfind(_NEWLINE) + 1)
    stream.seek(0, 2)
