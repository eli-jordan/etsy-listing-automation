"""What the seller does to an order from the order page (interactions, *The order page*): the
order's own mockup, "Not right?" on a classified buyer message, and **Make it anyway** on an
extra revision request. Status changes go through ``transitions`` only, and message events are
never rewritten: every change is a new event.
"""

from __future__ import annotations

from datetime import datetime
from typing import Final

from etsy_listings.core.application.orders.design_runs import follow_up_reply, request_run
from etsy_listings.core.errors import ConflictError, MissingError, RefusedError
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import Changed, Classification, ReplyReclassified
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.model import Event, Order, OrderMockup, new_event
from etsy_listings.core.orders.runs import RunRecord
from etsy_listings.core.orders.store import OrderStore


class MockupLockedError(ConflictError):
    def __init__(self, order: Order) -> None:
        super().__init__(f"order {order.receipt}'s mockup is locked while it is {order.status}")


class UnknownTemplateError(RefusedError):
    def __init__(self, template: str) -> None:
        super().__init__(f"mockup template {template!r} does not exist in this workspace")


def set_mockup(
    store: OrderStore, receipt: int, mockup: OrderMockup | None, *, at: datetime
) -> Order:
    """This order's own mockup template and position, or ``None`` to use the listing's
    ``proof_mockup`` again (*Reset to listing*). A silent ``changed`` event lets the order's
    other open pages reload without a timeline entry for every nudge."""
    if mockup is not None and mockup.template not in store.workspace.template_names():
        raise UnknownTemplateError(mockup.template)

    def change(order: Order) -> Order:
        if transitions.locks_mockup(order):
            raise MockupLockedError(order)
        return order.model_copy(update={"mockup": mockup})

    with store.lock(receipt):
        before = store.require(receipt)
        after = store.update(receipt, change)
        if after.mockup != before.mockup:
            store.append(receipt, new_event(Changed(what="mockup"), at))
        return after


_SHOWN: Final[dict[Classification, str]] = {
    "approval": "Approval",
    "changes": "Changes requested",
    "question": "Question",
    "note": "Note, no reply needed",
}
"""interactions, *Timeline*: the classification chips."""


class NotABuyerMessageError(ConflictError):
    def __init__(self, event: Event) -> None:
        super().__init__(f"event {event.id} is a {event.kind}, not a buyer message")


class MessageMissingError(MissingError):
    def __init__(self, receipt: int, message: str) -> None:
        super().__init__(f"order {receipt} has no message {message!r}")


def reclassify(
    store: OrderStore,
    receipt: int,
    message: str,
    classification: Classification,
    *,
    at: datetime,
) -> Order:
    """*Not right?*: re-run the reply transition as the seller classified the buyer's message,
    not the agent (technical design, *Jobs*). The log is append-only, so the new
    classification is an ``app`` event naming the message; the timeline shows the latest."""
    with store.lock(receipt):
        log = OrderLog(store.events(receipt))
        found = log.buyer_message(message)
        if found is None:
            other = next((e for e in log.events if e.id == message), None)
            if other is None:
                raise MessageMissingError(receipt, message)
            raise NotABuyerMessageError(other)
        settings = store.workspace.capture_settings().custom_designs
        note = f"Re-run as {_SHOWN[classification]}."
        notes = found.body.text
        before = log.reading(found)
        try:
            order = transitions.reply_classified(
                store, receipt, classification=classification, at=at, settings=settings
            )
        except transitions.TransitionRefusedError:
            # The order has moved past waiting on this reply: the reading is corrected on the
            # timeline, and the order stays where it is.
            status = store.require(receipt).status.replace("_", " ")
            note = f"Marked as {_SHOWN[classification]}. Nothing changed: the order is {status}."
        else:
            follow_up_reply(store.workspace, order, classification, notes=notes, at=at)
        previous = before.classification if before else None
        rerun = (
            ReplyReclassified(
                reclassified=message,
                classification=classification,
                previous=previous,
                note=note,
                change_notes=notes,
            )
            if classification == "changes"
            else ReplyReclassified(
                reclassified=message, classification=classification, previous=previous, note=note
            )
        )
        store.append(receipt, new_event(rerun, at))
        return store.require(receipt)


def make_extra_revision(store: OrderStore, receipt: int, *, at: datetime) -> RunRecord:
    """**Make it anyway** on an extra revision request: the edit run an automatic revision would
    have started, on the same change notes."""
    with store.lock(receipt):
        order = store.require(receipt)
        if order.status != "extra_revision_requested":
            raise transitions.TransitionRefusedError(
                receipt, "make_it_anyway", order.status, "no extra revision is waiting"
            )
        notes = OrderLog(store.events(receipt)).change_notes()
        return request_run(store.workspace, receipt, job="edit", notes=notes, at=at)
