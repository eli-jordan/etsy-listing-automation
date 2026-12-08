"""Follow-ups on disk: the follow-ups' view of each order (ADR-0070). A follow-up reads an
order's shared fields and its ``follow_up`` part and writes them back into
``orders/<receipt>/order.json``, leaving a custom order's ``custom`` part as it is, under the
order's one lock (``OrderStore.lock``), which is per process; the UI server is the only writer
(ADR-0065)."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Final

from etsy_listings.core.errors import MissingError
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.orders.model import FollowUpPart, Order, ReceiptFields
from etsy_listings.core.orders.store import OrderStore, UnreadableOrderError
from etsy_listings.core.workspace.workspace import Workspace

_SHARED: Final = tuple(ReceiptFields.model_fields)
"""The order's own fields a follow-up reads: the receipt, its buyer, items, parcels and dates."""
_PART: Final = tuple(FollowUpPart.model_fields)


class FollowUpNotFoundError(MissingError):
    def __init__(self, receipt: int) -> None:
        super().__init__(f"no follow-up for order {receipt}")
        self.receipt = receipt


def follow_up_of(order: Order) -> FollowUp | None:
    """``None`` until the follow-ups sync takes the receipt in."""
    if order.follow_up is None:
        return None
    fields = {name: getattr(order, name) for name in _SHARED}
    part = {name: getattr(order.follow_up, name) for name in _PART}
    return FollowUp(**fields, **part)


def _onto(follow_up: FollowUp, order: Order | None) -> Order:
    shared = {name: getattr(follow_up, name) for name in _SHARED}
    part = FollowUpPart(**{name: getattr(follow_up, name) for name in _PART})
    if order is None:
        return Order(**shared, follow_up=part)
    return order.model_copy(update={**shared, "follow_up": part})


@dataclass(frozen=True)
class FollowUpStore:
    workspace: Workspace

    @property
    def _orders(self) -> OrderStore:
        return OrderStore(self.workspace)

    @contextmanager
    def lock(self, receipt: int) -> Iterator[None]:
        """The order's lock, re-entrant, so an update holding it can save and a custom order's
        transition can run inside it."""
        with self._orders.lock(receipt):
            yield

    def receipts(self) -> list[int]:
        return [found.receipt for found in self.all()]

    def all(self) -> list[FollowUp]:
        orders = self._orders.all_orders()
        return [found for order in orders if (found := follow_up_of(order)) is not None]

    def load(self, receipt: int) -> FollowUp | None:
        """``None`` for no order or one the follow-ups haven't taken in, and for an order that
        doesn't read, which is logged."""
        order = self._orders.load_order(receipt)
        return follow_up_of(order) if order is not None else None

    def require(self, receipt: int) -> FollowUp:
        found = self.load(receipt)
        if found is None:
            raise FollowUpNotFoundError(receipt)
        return found

    def save(self, follow_up: FollowUp) -> None:
        with self.lock(follow_up.receipt):
            self._save_locked(follow_up)

    def update(self, receipt: int, change: Callable[[FollowUp], FollowUp]) -> FollowUp:
        with self.lock(receipt):
            after = change(self.require(receipt))
            self._save_locked(after)
            return after

    def upsert(
        self, receipt: int, create: Callable[[], FollowUp], change: Callable[[FollowUp], FollowUp]
    ) -> FollowUp:
        """``change`` applied to the follow-up, or to ``create()`` when there is none; written
        only when it differs, so a sync that learns nothing new writes nothing. An order that is
        there but doesn't read is refused, never written over."""
        with self.lock(receipt):
            order = self._readable(receipt)
            before = follow_up_of(order) if order is not None else None
            after = change(before if before is not None else create())
            if after != before:
                self._save_locked(after)
            return after

    def _readable(self, receipt: int) -> Order | None:
        order = self._orders.load_order(receipt)
        if order is None and self.workspace.order_file(receipt).exists():
            raise UnreadableOrderError(receipt)
        return order

    def _save_locked(self, follow_up: FollowUp) -> None:
        """Reads the order again, so a custom part a transition wrote inside the change is
        kept."""
        order = self._readable(follow_up.receipt)
        self._orders.save_order(_onto(follow_up, order))
