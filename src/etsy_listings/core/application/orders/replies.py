"""Buyer replies, as the Chrome extension captures them (design.md, *Reply*, *Revise*;
technical design, *Jobs*, *Idempotency*).

A captured message is recorded once, by its Etsy message id. A new buyer message on an
order waiting on the buyer queues a ``classify`` run; the run's classification then
applies the reply transition: approval approves the latest proof, changes queue an
``edit`` run while free revisions are left, a question waits on the seller, and a note
is only logged.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.application.orders.design_runs import CLASSIFIABLE, request_classify
from etsy_listings.core.orders.model import EventKind, new_event
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace


class CapturedMessage(BaseModel):
    """One message the extension read from the buyer's Etsy conversation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    """Etsy's message id: the key a capture is deduplicated by."""
    sender: Literal["buyer", "seller"]
    text: str
    at: datetime | None = None
    """When Etsy says it was sent; the capture's time when the page doesn't show one."""


class Captured(BaseModel):
    recorded: list[str]
    """Message ids new to the order, in the order given."""
    duplicates: list[str]
    """Message ids the order already had: ignored."""
    classify_run: str | None
    """The classify run the new buyer messages queued, if any."""


def known_message_ids(store: OrderStore, receipt: int) -> set[str]:
    return {
        str(event.payload["message_id"])
        for event in store.events(receipt)
        if event.kind in ("buyer_message", "seller_message") and "message_id" in event.payload
    }


def capture_messages(
    workspace: Workspace, receipt: int, messages: list[CapturedMessage], *, at: datetime
) -> Captured:
    """Record the messages the order lacks; new buyer messages on an order waiting on the
    buyer queue one classify run that reads them together."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        order = store.require(receipt)
        known = known_message_ids(store, receipt)
        recorded: list[str] = []
        duplicates: list[str] = []
        from_buyer: list[CapturedMessage] = []
        for message in messages:
            if message.id in known:
                duplicates.append(message.id)
                continue
            known.add(message.id)
            recorded.append(message.id)
            kind: EventKind = "buyer_message" if message.sender == "buyer" else "seller_message"
            sent = message.at or at
            store.append(receipt, new_event(kind, sent, message_id=message.id, text=message.text))
            if message.sender == "buyer":
                from_buyer.append(message)
        run = None
        if from_buyer and order.status in CLASSIFIABLE:
            run = request_classify(
                workspace,
                receipt,
                messages=[m.id for m in from_buyer],
                notes="\n\n".join(m.text.strip() for m in from_buyer),
                at=at,
            ).id
        return Captured(recorded=recorded, duplicates=duplicates, classify_run=run)
