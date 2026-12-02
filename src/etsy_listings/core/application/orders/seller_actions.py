"""What the seller does to an order from the order page that is not a design run
(interactions, *The order page*): the order's own mockup and "Not right?" on a
classified buyer message. Status changes go through ``transitions`` only.
"""

from __future__ import annotations

from typing import Final

from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.orders.model import Order, OrderMockup, Status
from etsy_listings.core.orders.store import OrderStore

MOCKUP_LOCKED: Final[frozenset[Status]] = frozenset(
    {
        "approved",
        "finishing",
        "on_hold_in_printify",
        "in_production",
        "shipped",
        "closed",
        "cancelled",
        "blocked",
    }
)
"""interactions, *Design and versions* and *Blocked*: the Edit pills are hidden once the
buyer approved, and the Mockup dialog is locked while the order is blocked."""


class MockupLockedError(ConflictError):
    def __init__(self, order: Order) -> None:
        super().__init__(f"order {order.receipt}'s mockup is locked while it is {order.status}")


class UnknownTemplateError(RefusedError):
    def __init__(self, template: str) -> None:
        super().__init__(f"mockup template {template!r} does not exist in this workspace")


def set_mockup(store: OrderStore, receipt: int, mockup: OrderMockup | None) -> Order:
    """This order's own mockup template and position, or ``None`` to use the listing's
    ``proof_mockup`` again (*Reset to listing*)."""
    if mockup is not None and mockup.template not in store.workspace.template_names():
        raise UnknownTemplateError(mockup.template)

    def change(order: Order) -> Order:
        if order.status in MOCKUP_LOCKED:
            raise MockupLockedError(order)
        return order.model_copy(update={"mockup": mockup})

    return store.update(receipt, change)
