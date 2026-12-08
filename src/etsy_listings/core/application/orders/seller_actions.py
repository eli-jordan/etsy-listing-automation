"""What the seller does to an order from the order page (interactions, *The order page*): the
order's own mockup and **Make it anyway** on an extra revision request. *Not right?* is a
buyer reply's (``buyer_replies``). Status changes go through ``transitions`` only.
"""

from __future__ import annotations

from datetime import datetime

from etsy_listings.core.application.orders.buyer_replies import change_notes
from etsy_listings.core.application.orders.design_runs import request_run
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import Changed
from etsy_listings.core.orders.model import CustomPart, OrderMockup, new_event
from etsy_listings.core.orders.runs import RunRecord
from etsy_listings.core.orders.store import OrderStore


class MockupLockedError(ConflictError):
    def __init__(self, order: CustomPart) -> None:
        super().__init__(f"order {order.receipt}'s mockup is locked while it is {order.status}")


class UnknownTemplateError(RefusedError):
    def __init__(self, template: str) -> None:
        super().__init__(f"mockup template {template!r} does not exist in this workspace")


def set_mockup(
    store: OrderStore, receipt: int, mockup: OrderMockup | None, *, at: datetime
) -> CustomPart:
    """This order's own mockup template and position, or ``None`` to use the listing's
    ``proof_mockup`` again (*Reset to listing*). A silent ``changed`` event lets the order's
    other open pages reload without a timeline entry for every nudge."""
    if mockup is not None and mockup.template not in store.workspace.template_names():
        raise UnknownTemplateError(mockup.template)

    def change(order: CustomPart) -> CustomPart:
        if transitions.locks_mockup(order):
            raise MockupLockedError(order)
        return order.model_copy(update={"mockup": mockup})

    with store.lock(receipt):
        before = store.require_custom(receipt)
        after = store.update_custom(receipt, change)
        if after.mockup != before.mockup:
            store.append(receipt, new_event(Changed(what="mockup"), at))
        return after


def make_extra_revision(store: OrderStore, receipt: int, *, at: datetime) -> RunRecord:
    """**Make it anyway** on an extra revision request: the edit run an automatic revision would
    have started, on the same change notes."""
    with store.lock(receipt):
        order = store.require_custom(receipt)
        if order.status != "extra_revision_requested":
            raise transitions.TransitionRefusedError(
                receipt, "make_it_anyway", order.status, "no extra revision is waiting"
            )
        notes = change_notes(ConversationStore(store.workspace).load(receipt))
        return request_run(store.workspace, receipt, job="edit", notes=notes, at=at)
