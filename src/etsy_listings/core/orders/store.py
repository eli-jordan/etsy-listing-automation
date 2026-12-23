"""Orders in ``.state/state.db`` (ADR-0063, ADR-0070, ADR-0078): each paid receipt's validated
pydantic snapshot in ``orders`` and its append-only event log in ``order_events`` with 1-based
monotonic ``seq`` assigned inside ``BEGIN IMMEDIATE``. Binary attachment folders stay on disk
under ``.state/orders/<receipt>/{photo,versions,proofs,print,runs}/``.

Every paid receipt has an order. ``load``, ``require``, ``all``, ``save``, ``update`` and
``upsert`` read and write the whole order; the follow-ups read it as ``FollowUp.of``.
``load_custom``, ``require_custom``, ``all_custom``, ``update_custom``, ``create_custom`` and
``commit_custom`` read and write a custom order's ``custom`` part, so a regular order is never
among them. Both write under the order's one lock. A custom-part write can carry ``shared``
updates to the order's own fields (its parcels, ``shipped_at``, Printify's ids), so a
transition writes both at once.
"""

from __future__ import annotations

import json
import logging
import sqlite3
from collections.abc import Callable, Iterator, Mapping, Sequence, Set
from contextlib import contextmanager
from datetime import UTC, datetime

from pydantic import ValidationError

from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.orders.events import StatusChanged
from etsy_listings.core.orders.facts import facts
from etsy_listings.core.orders.mockup_watch import tell_if_changed
from etsy_listings.core.orders.model import SCHEMA, CustomPart, Event, Order, ReceiptFields
from etsy_listings.core.workspace.locks import keyed_lock
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)


class OrderNotFoundError(MissingError):
    def __init__(self, receipt: int, *, custom: bool = True) -> None:
        super().__init__(f"no custom order {receipt}" if custom else f"no order {receipt}")
        self.receipt = receipt


class UnreadableOrderError(RefusedError):
    def __init__(self, receipt: int) -> None:
        super().__init__(
            f"order {receipt} in state.db doesn't read as schema {SCHEMA}, so it is left as "
            "it is; a workspace from before 2026-12-08 needs the migrations of the release "
            "tagged workspace-migrations-final"
        )
        self.receipt = receipt


class StatusWriteError(ValueError):
    """A write that would change ``status`` without its status event. Only
    ``transitions`` changes status, through :meth:`OrderStore.create_custom` and
    :meth:`OrderStore.commit_custom`."""


def _parse_order(receipt: int, payload_json: str) -> Order | None:
    try:
        raw = json.loads(payload_json)
    except ValueError as exc:
        _log.warning("order %s: its stored snapshot doesn't read: %s", receipt, exc)
        return None
    if not isinstance(raw, dict) or raw.get("schema") != SCHEMA:
        _log.warning("order %s: its stored snapshot isn't schema %s", receipt, SCHEMA)
        return None
    try:
        return Order.model_validate(raw)
    except ValidationError as exc:
        _log.warning("order %s: its stored snapshot doesn't validate: %s", receipt, exc)
        return None


def _read_order_row(conn: sqlite3.Connection, receipt: int) -> tuple[bool, Order | None]:
    row = conn.execute("SELECT payload_json FROM orders WHERE receipt = ?", (receipt,)).fetchone()
    if row is None:
        return False, None
    return True, _parse_order(receipt, str(row[0]))


def _write_order(conn: sqlite3.Connection, order: Order) -> None:
    conn.execute(
        "INSERT INTO orders (receipt, has_custom, updated_at, payload_json) "
        "VALUES (?, ?, ?, ?) "
        "ON CONFLICT(receipt) DO UPDATE SET "
        "has_custom = excluded.has_custom, "
        "updated_at = excluded.updated_at, "
        "payload_json = excluded.payload_json",
        (
            order.receipt,
            1 if order.custom is not None else 0,
            datetime.now(UTC).isoformat(),
            order.model_dump_json(by_alias=True),
        ),
    )


def _read_events_after(
    conn: sqlite3.Connection, receipt: int, after_seq: int
) -> list[tuple[int, Event]]:
    rows = conn.execute(
        "SELECT seq, payload_json FROM order_events WHERE receipt = ? AND seq > ? ORDER BY seq",
        (receipt, after_seq),
    ).fetchall()
    return [(int(seq), Event.model_validate_json(str(payload))) for seq, payload in rows]


def _append_events(conn: sqlite3.Connection, receipt: int, events: Sequence[Event]) -> None:
    if not events:
        return
    row = conn.execute(
        "SELECT COALESCE(MAX(seq), 0) FROM order_events WHERE receipt = ?",
        (receipt,),
    ).fetchone()
    next_seq = int(row[0]) + 1
    conn.executemany(
        "INSERT INTO order_events (receipt, seq, at, payload_json) VALUES (?, ?, ?, ?)",
        [
            (receipt, seq, event.at.isoformat(), event.model_dump_json())
            for seq, event in enumerate(events, start=next_seq)
        ],
    )


def _log_missing_facts(
    conn: sqlite3.Connection, order: Order, *, skip: Set[str] = frozenset()
) -> None:
    new = [event for event in facts(order) if event.id not in skip]
    if not new:
        return
    logged = {event.id for _, event in _read_events_after(conn, order.receipt, 0)}
    if missing := [event for event in new if event.id not in logged]:
        _append_events(conn, order.receipt, missing)


def _save_order_in_tx(conn: sqlite3.Connection, order: Order, before: Order | None) -> None:
    known = {event.id for event in facts(before)} if before is not None else set()
    _write_order(conn, order)
    _log_missing_facts(conn, order, skip=known)


def _save_custom_in_tx(
    conn: sqlite3.Connection, custom: CustomPart, shared: Mapping[str, object] | None = None
) -> None:
    exists, order = _read_order_row(conn, custom.receipt)
    if order is None:
        if exists:
            raise UnreadableOrderError(custom.receipt)
        raise OrderNotFoundError(custom.receipt)
    changed = order.model_copy(update={**(shared or {}), "custom": custom})
    validated = Order.model_validate(changed.model_dump(by_alias=True))
    _save_order_in_tx(conn, validated, order)


class OrderStore:
    """Persists orders and their append-only events in ``state.db`` while keeping binary
    attachment folders under ``.state/orders/<receipt>/`` (ADR-0078, P5)."""

    def __init__(self, workspace: Workspace) -> None:
        self._workspace = workspace
        self._db = state_db(workspace)

    @property
    def workspace(self) -> Workspace:
        return self._workspace

    @contextmanager
    def lock(self, receipt: int) -> Iterator[None]:
        """The order's lock. Re-entrant, so a transition holding it can append its event."""
        with keyed_lock(str(self._workspace.order_dir(receipt).absolute()).casefold()):
            yield

    def receipts(self) -> list[int]:
        """Every stored receipt id, custom or regular, ascending."""
        with self._db.read() as conn:
            rows = conn.execute("SELECT receipt FROM orders ORDER BY receipt").fetchall()
        return [int(row[0]) for row in rows]

    def all_custom(self) -> list[CustomPart]:
        """Every custom order's custom part: queries ``WHERE has_custom = 1`` without scanning
        regular orders (ADR-0078)."""
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT receipt, payload_json FROM orders WHERE has_custom = 1 ORDER BY receipt"
            ).fetchall()
        found: list[CustomPart] = []
        for receipt, payload_json in rows:
            order = _parse_order(int(receipt), str(payload_json))
            if order is not None and order.custom is not None:
                found.append(order.custom)
        return found

    def load_custom(self, receipt: int) -> CustomPart | None:
        """The custom part; ``None`` for a regular order and as :meth:`load` says."""
        order = self.load(receipt)
        return order.custom if order is not None else None

    def require_custom(self, receipt: int) -> CustomPart:
        order = self.load_custom(receipt)
        if order is None:
            raise OrderNotFoundError(receipt)
        return order

    def update_custom(
        self,
        receipt: int,
        change: Callable[[CustomPart], CustomPart],
        *,
        shared: Mapping[str, object] | None = None,
    ) -> CustomPart:
        """Rewrite the custom part with ``change`` applied, and the order's ``shared`` fields,
        refusing a change of status."""
        with self.lock(receipt), self._db.write() as conn:
            exists, order = _read_order_row(conn, receipt)
            if order is None and exists:
                raise UnreadableOrderError(receipt)
            if order is None or order.custom is None:
                raise OrderNotFoundError(receipt)
            before = order.custom
            after = change(before)
            if after.status != before.status:
                raise StatusWriteError(
                    f"order {receipt}: status {before.status} -> {after.status} outside a "
                    f"transition"
                )
            _save_custom_in_tx(conn, after, shared)
        # Past the transaction, so whoever is told reads the order as saved.
        tell_if_changed(self._workspace, before, after)
        return after

    def create_custom(
        self,
        order: CustomPart,
        status_event: Event,
        later: Sequence[Event] = (),
        *,
        fields: ReceiptFields | None = None,
    ) -> bool:
        """Write the custom part, its first status event and the ``later`` events in one
        transaction, only if the order has no custom part yet. ``transitions.intake`` is
        the caller."""
        _check_status_event(order, status_event)
        with self.lock(order.receipt), self._db.write() as conn:
            exists, found = _read_order_row(conn, order.receipt)
            if (exists and found is None) or (found is not None and found.custom is not None):
                return False
            if found is None:
                start = fields or ReceiptFields(receipt=order.receipt, ordered_at=status_event.at)
                created = Order.model_validate({**start.model_dump(), "custom": order})
                _save_order_in_tx(conn, created, None)
            else:
                _save_custom_in_tx(conn, order)
            _append_events(conn, order.receipt, (status_event, *later))
            return True

    def commit_custom(
        self, order: CustomPart, status_event: Event, *, shared: Mapping[str, object] | None = None
    ) -> None:
        """Write a status change with the event that records it, and the order's ``shared``
        fields the change moves. Only ``transitions`` calls this, holding the order's lock."""
        _check_status_event(order, status_event)
        with self.lock(order.receipt), self._db.write() as conn:
            _save_custom_in_tx(conn, order, shared)
            _append_events(conn, order.receipt, (status_event,))

    def all(self) -> list[Order]:
        with self._db.read() as conn:
            rows = conn.execute(
                "SELECT receipt, payload_json FROM orders ORDER BY receipt"
            ).fetchall()
        return [
            order
            for receipt, payload_json in rows
            if (order := _parse_order(int(receipt), str(payload_json))) is not None
        ]

    def load(self, receipt: int) -> Order | None:
        """``None`` for no snapshot, and for one that doesn't read, which is logged: every job
        and page skips it."""
        with self._db.read() as conn:
            _, order = _read_order_row(conn, receipt)
        return order

    def require(self, receipt: int) -> Order:
        order = self.load(receipt)
        if order is None:
            raise OrderNotFoundError(receipt, custom=False)
        return order

    def update(self, receipt: int, change: Callable[[Order], Order]) -> Order:
        """The order rewritten with ``change`` applied, written only when it differs."""
        with self.lock(receipt), self._db.write() as conn:
            _, before = _read_order_row(conn, receipt)
            if before is None:
                raise OrderNotFoundError(receipt, custom=False)
            after = change(before)
            if after != before:
                _save_order_in_tx(conn, after, before)
            return after

    def upsert(
        self, receipt: int, create: Callable[[], Order], change: Callable[[Order], Order]
    ) -> Order:
        """``change`` applied to the order, or to ``create()`` when there is none; written only
        when it differs, so a sync that learns nothing new writes nothing. An order that is
        there but doesn't read is refused, never written over."""
        with self.lock(receipt), self._db.write() as conn:
            exists, before = _read_order_row(conn, receipt)
            if before is None and exists:
                raise UnreadableOrderError(receipt)
            after = change(before if before is not None else create())
            if after != before:
                _save_order_in_tx(conn, after, before)
            return after

    def save(self, order: Order) -> None:
        """Write the whole order, and log each fact (``facts``) the write makes true in one
        transaction. The caller holds :meth:`lock` around the read it changed, so a custom part
        written meanwhile is not lost."""
        with self.lock(order.receipt), self._db.write() as conn:
            _, before = _read_order_row(conn, order.receipt)
            _save_order_in_tx(conn, order, before)

    def log_facts(self, order: Order, *, skip: Set[str] = frozenset()) -> None:
        """Append each of the order's facts its log lacks (ADR-0070, *Consequences*)."""
        with self.lock(order.receipt), self._db.write() as conn:
            _log_missing_facts(conn, order, skip=skip)

    def append(self, receipt: int, event: Event, *more: Event) -> None:
        """One transaction for every event given, assigning 1-based ``seq`` inside
        ``BEGIN IMMEDIATE`` (ADR-0078)."""
        with self.lock(receipt), self._db.write() as conn:
            _append_events(conn, receipt, (event, *more))

    def events_after(self, receipt: int, after_seq: int = 0) -> list[tuple[int, Event]]:
        """Events with ``seq > after_seq`` in ascending ``seq`` order for SSE replay (ADR-0078)."""
        with self._db.read() as conn:
            return _read_events_after(conn, receipt, after_seq)

    def events(self, receipt: int) -> list[Event]:
        """Every event for ``receipt`` in ascending ``seq`` order."""
        return [event for _, event in self.events_after(receipt, 0)]


def _check_status_event(order: CustomPart, event: Event) -> None:
    body = event.body
    if not isinstance(body, StatusChanged) or body.to != order.status:
        raise StatusWriteError(
            f"order {order.receipt}: a {order.status} snapshot needs a status event to it"
        )
