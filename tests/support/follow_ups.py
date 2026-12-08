"""Tests read and write an order's follow-up view (``FollowUp``) through ``OrderStore``, as the
app does since ADR-0070 removed the follow-up store: ``FollowUps`` keeps the tests' arrange and
assert lines short."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from etsy_listings.core.follow_ups import FollowUp, on_follow_up
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace


@dataclass(frozen=True)
class FollowUps:
    workspace: Workspace

    @property
    def orders(self) -> OrderStore:
        return OrderStore(self.workspace)

    def receipts(self) -> list[int]:
        return self.orders.receipts()

    def load(self, receipt: int) -> FollowUp | None:
        order = self.orders.load(receipt)
        return FollowUp.of(order) if order is not None else None

    def require(self, receipt: int) -> FollowUp:
        return FollowUp.of(self.orders.require(receipt))

    def save(self, follow_up: FollowUp) -> None:
        """Onto the order there is, its custom part kept, or as a new regular order."""
        with self.orders.lock(follow_up.receipt):
            self.orders.save(follow_up.onto(self.orders.load(follow_up.receipt)))

    def update(self, receipt: int, change: Callable[[FollowUp], FollowUp]) -> FollowUp:
        return FollowUp.of(self.orders.update(receipt, on_follow_up(change)))
