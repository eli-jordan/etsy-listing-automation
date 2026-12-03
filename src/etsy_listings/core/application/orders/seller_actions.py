"""What the seller does to an order from the order page that is not a design run
(interactions, *The order page*): the order's own mockup and "Not right?" on a
classified buyer message. Status changes go through ``transitions`` only.
"""

from __future__ import annotations

from datetime import datetime
from typing import Final

from pydantic import JsonValue

from etsy_listings.core.application.orders.design_runs import follow_up_reply
from etsy_listings.core.errors import ConflictError, MissingError, RefusedError
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.model import Event, Order, OrderMockup, Status, new_event
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.orders.transitions import Classification

DESIGN_SETTLED: Final[frozenset[Status]] = frozenset(
    {
        "approved",
        "finishing",
        "on_hold_in_printify",
        "in_production",
        "shipped",
        "closed",
        "cancelled",
    }
)
"""The buyer approved, or the order was cancelled: no design changes after this."""

MOCKUP_LOCKED: Final[frozenset[Status]] = DESIGN_SETTLED | frozenset({"blocked"})
"""interactions, *Design and versions* and *Blocked*: the Edit pills are hidden once the
buyer approved, and the Mockup dialog is locked while the order is blocked."""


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
        if order.status in MOCKUP_LOCKED:
            raise MockupLockedError(order)
        return order.model_copy(update={"mockup": mockup})

    with store.lock(receipt):
        before = store.require(receipt)
        after = store.update(receipt, change)
        if after.mockup != before.mockup:
            store.append(receipt, new_event("changed", at, what="mockup"))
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
        events = store.events(receipt)
        found = next((e for e in events if e.id == message), None)
        if found is None:
            raise MessageMissingError(receipt, message)
        if found.kind != "buyer_message":
            raise NotABuyerMessageError(found)
        settings = store.workspace.capture_settings().custom_designs
        note = f"Re-run as {_SHOWN[classification]}."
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
            text = found.payload.get("text")
            notes = text if isinstance(text, str) else ""
            follow_up_reply(store.workspace, order, classification, notes=notes, at=at)
        store.append(
            receipt,
            new_event(
                "app",
                at,
                reclassified=message,
                classification=classification,
                previous=_classification(found, events),
                note=note,
            ),
        )
        return store.require(receipt)


def _classification(message: Event, events: list[Event]) -> JsonValue:
    return latest_reading(message, events).get("classification")


def latest_reading(message: Event, events: list[Event]) -> dict[str, JsonValue]:
    """How a buyer message reads now: the seller's last re-run, else the classify run's
    reading (an ``app`` event naming its Etsy message id), else what the message records."""
    etsy_id = message.payload.get("message_id")
    readings = [
        e.payload
        for e in events
        if e.payload.get("reclassified") == message.id
        or (etsy_id is not None and _names(e.payload.get("classified"), etsy_id))
    ]
    return readings[-1] if readings else message.payload


def _names(classified: JsonValue, etsy_id: JsonValue) -> bool:
    return isinstance(classified, list) and etsy_id in classified
