"""Orders on disk (ADR-0063, ADR-0070), on the batch record-store pattern
(``core/batches/records.py``): a pydantic snapshot with a schema version,
written atomically under a per-order lock, beside an append-only event log.

Every paid receipt has an order. ``load``, ``require``, ``all``, ``save``, ``update`` and
``upsert`` read and write the whole order; the follow-ups read it as ``FollowUp.of``.
``load_custom``, ``require_custom``, ``all_custom``, ``update_custom``, ``create_custom`` and
``commit_custom`` read and write a custom order's ``custom`` part, so a regular order is never
among them. Both write under the order's one lock. A custom-part write can carry ``shared``
updates to the order's own fields (its parcels, ``shipped_at``, Printify's ids), so a
transition writes both at once (plan P2).

The lock is per process, like the batch stores' and ``core/workspace/locks.py``'s:
the UI server is the only writer (ADR-0065), so it does not reach the CLI.
"""

from __future__ import annotations

import json
import logging
import threading
from collections.abc import Callable, Iterator, Mapping, Sequence, Set
from contextlib import contextmanager

from pydantic import ValidationError

from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.orders.events import StatusChanged
from etsy_listings.core.orders.facts import facts
from etsy_listings.core.orders.model import SCHEMA, CustomPart, Event, Order, ReceiptFields
from etsy_listings.core.workspace import jsonl
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

_log = logging.getLogger(__name__)

_GUARD = threading.Lock()
_LOCKS: dict[str, threading.RLock] = {}


class OrderNotFoundError(MissingError):
    def __init__(self, receipt: int, *, custom: bool = True) -> None:
        super().__init__(f"no custom order {receipt}" if custom else f"no order {receipt}")
        self.receipt = receipt


class UnreadableOrderError(RefusedError):
    def __init__(self, receipt: int) -> None:
        super().__init__(
            f".state/orders/{receipt}/order.json doesn't read as schema {SCHEMA}, so it is left as "
            "it is; a workspace from before 2026-12-08 needs the migrations of the release "
            "tagged workspace-migrations-final"
        )
        self.receipt = receipt


class StatusWriteError(ValueError):
    """A write that would change ``status`` without its status event. Only
    ``transitions`` changes status, through :meth:`OrderStore.create_custom` and
    :meth:`OrderStore.commit_custom`."""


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
        """Every order folder, custom or regular."""
        return self._workspace.order_receipts()

    def all_custom(self) -> list[CustomPart]:
        """Every custom order's custom part: no sweep over these reaches a regular order."""
        return [order.custom for order in self.all() if order.custom is not None]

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
        with self.lock(receipt):
            before = self.require_custom(receipt)
            after = change(before)
            if after.status != before.status:
                raise StatusWriteError(
                    f"order {receipt}: status {before.status} -> {after.status} outside a "
                    f"transition"
                )
            self._save(after, shared)
            return after

    def create_custom(
        self,
        order: CustomPart,
        status_event: Event,
        later: Sequence[Event] = (),
        *,
        fields: ReceiptFields | None = None,
    ) -> bool:
        """Write the custom part, then its first status event and the ``later`` events in one
        append, only if the order has no custom part yet (*Idempotency*). The order the receipts
        job took in gains the part; with none yet, the order starts from the receipt's
        ``fields``, else from the receipt alone, ordered when ``status_event`` says. A folder a
        crash left without ``order.json`` is finished, not skipped. ``transitions.intake`` is
        the caller."""
        _check_status_event(order, status_event)
        with self.lock(order.receipt):
            found = self.load(order.receipt)
            if found is None and self._workspace.order_file(order.receipt).exists():
                return False
            if found is not None and found.custom is not None:
                return False
            if found is None:
                start = fields or ReceiptFields(receipt=order.receipt, ordered_at=status_event.at)
                self.save(Order.model_validate({**start.model_dump(), "custom": order}))
            else:
                self._save(order)
            self.append(order.receipt, status_event, *later)
            return True

    def commit_custom(
        self, order: CustomPart, status_event: Event, *, shared: Mapping[str, object] | None = None
    ) -> None:
        """Write a status change with the event that records it, and the order's ``shared``
        fields the change moves. Only ``transitions`` calls this, holding the order's lock."""
        _check_status_event(order, status_event)
        with self.lock(order.receipt):
            self._save(order, shared)
            self.append(order.receipt, status_event)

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
            raise OrderNotFoundError(receipt, custom=False)
        return order

    def update(self, receipt: int, change: Callable[[Order], Order]) -> Order:
        """The order rewritten with ``change`` applied, written only when it differs."""
        with self.lock(receipt):
            before = self.require(receipt)
            after = change(before)
            if after != before:
                self.save(after)
            return after

    def upsert(
        self, receipt: int, create: Callable[[], Order], change: Callable[[Order], Order]
    ) -> Order:
        """``change`` applied to the order, or to ``create()`` when there is none; written only
        when it differs, so a sync that learns nothing new writes nothing. An order that is
        there but doesn't read is refused, never written over."""
        with self.lock(receipt):
            before = self.load(receipt)
            if before is None and self._workspace.order_file(receipt).exists():
                raise UnreadableOrderError(receipt)
            after = change(before if before is not None else create())
            if after != before:
                self.save(after)
            return after

    def save(self, order: Order) -> None:
        """Write the whole order, and log each fact (``facts``) the write makes true. The caller
        holds :meth:`lock` around the read it changed, so a custom part written meanwhile is not
        lost."""
        with self.lock(order.receipt):
            before = self.load(order.receipt)
            known = {e.id for e in facts(before)} if before is not None else set()
            self.log_facts(order, skip=known)
            write_json_atomic(
                self._workspace.order_file(order.receipt),
                order.model_dump(mode="json", by_alias=True),
            )

    def log_facts(self, order: Order, *, skip: Set[str] = frozenset()) -> None:
        """Append each of the order's facts its log lacks. Before the snapshot is written, so a
        crash between the two leaves a fact the next save finds logged, never one it misses
        (ADR-0070, *Consequences*). ``skip`` names the facts the snapshot already held; the
        migration passes none."""
        new = [e for e in facts(order) if e.id not in skip]
        if not new:
            return
        logged = {e.id for e in self.events(order.receipt)}
        if missing := [e for e in new if e.id not in logged]:
            self.append(order.receipt, *missing)

    def append(self, receipt: int, event: Event, *more: Event) -> None:
        """One write for every event given, so a crash keeps all of them or none whole."""
        lines = (e.model_dump_json().encode("utf-8") for e in (event, *more))
        with self.lock(receipt):
            jsonl.append_lines(self._workspace.order_events_file(receipt), lines)

    def events(self, receipt: int) -> list[Event]:
        """Under the lock, so an append in progress never reads as torn."""
        with self.lock(receipt):
            lines = jsonl.read_lines(self._workspace.order_events_file(receipt))
        return [Event.model_validate_json(line) for line in lines]

    def _save(self, custom: CustomPart, shared: Mapping[str, object] | None = None) -> None:
        """The custom part, and the order's ``shared`` fields, into its order; revalidated, as
        ``model_copy`` would not check them."""
        with self.lock(custom.receipt):
            order = self.load(custom.receipt)
            if order is None:
                if self._workspace.order_file(custom.receipt).exists():
                    raise UnreadableOrderError(custom.receipt)
                raise OrderNotFoundError(custom.receipt)
            changed = order.model_copy(update={**(shared or {}), "custom": custom})
            self.save(Order.model_validate(changed.model_dump(by_alias=True)))


def _check_status_event(order: CustomPart, event: Event) -> None:
    body = event.body
    if not isinstance(body, StatusChanged) or body.to != order.status:
        raise StatusWriteError(
            f"order {order.receipt}: a {order.status} snapshot needs a status event to it"
        )
