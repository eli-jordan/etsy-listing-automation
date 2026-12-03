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

from etsy_listings.core.application.orders.design_runs import request_classify
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import BuyerMessage, SellerMessage
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.model import Event, new_event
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
    attachments: list[str] = Field(default_factory=list, max_length=10)
    """The images the message carries, as Etsy's image URLs: the extension downloads the ones
    the app asks for and posts them to ``/api/extension/attachments``."""


class WantedAttachment(BaseModel):
    message_id: str
    url: str


class Captured(BaseModel):
    recorded: list[str]
    """Message ids new to the order, in the order given."""
    duplicates: list[str]
    """Message ids the order already had: ignored."""
    classify_run: str | None
    """The classify run the new buyer messages queued, if any."""
    attachments: list[WantedAttachment] = []
    """The buyer's attachments the app hasn't saved yet: the extension downloads each and
    posts it. One a download missed is asked for again at the next capture."""


def capture_messages(
    workspace: Workspace, receipt: int, messages: list[CapturedMessage], *, at: datetime
) -> Captured:
    """Record the messages the order lacks; new buyer messages on an order waiting on the
    buyer queue one classify run that reads them together."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        order = store.require(receipt)
        known = OrderLog(store.events(receipt)).known_message_ids()
        firsts = {m.id: m for m in reversed(messages)}
        fresh = [m for m in messages if m.id not in known and firsts[m.id] is m]
        for message in fresh:
            store.append(receipt, _message_event(message, at))
        from_buyer = [m for m in fresh if m.sender == "buyer"]
        run = None
        if from_buyer and transitions.allows(order, "reply_classified"):
            run = request_classify(
                workspace,
                receipt,
                messages=[m.id for m in from_buyer],
                notes="\n\n".join(m.text.strip() for m in from_buyer),
                at=at,
            ).id
        missing = [
            WantedAttachment(message_id=message_id, url=url)
            for message_id, url in OrderLog(store.events(receipt)).missing_attachments()
        ]
        return Captured(
            recorded=[m.id for m in fresh],
            duplicates=[m.id for m in messages if m.id in known],
            classify_run=run,
            attachments=missing,
        )


def _message_event(message: CapturedMessage, at: datetime) -> Event:
    when = message.at or at
    if message.sender == "seller":
        return new_event(SellerMessage(message_id=message.id, text=message.text), when)
    if message.attachments:
        attached = [*message.attachments]
        body = BuyerMessage(message_id=message.id, text=message.text, attachments=attached)
        return new_event(body, when)
    return new_event(BuyerMessage(message_id=message.id, text=message.text), when)
