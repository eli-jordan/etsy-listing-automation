"""What the extension's panel on the buyer's Etsy conversation shows for an order
(interactions, *Etsy extension*): the message *Insert* fills, whether it carries the proof,
and the buyer's latest reply as the app read it."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, JsonValue

from etsy_listings.core.application.orders.messages import draft, pending_draft
from etsy_listings.core.application.orders.proofs import PROOF_KINDS
from etsy_listings.core.application.orders.seller_actions import latest_reading
from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.orders.model import Event, Order
from etsy_listings.core.orders.presentation import Presentation, present
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

PanelState = Literal["proof_ready", "message_ready", "reply_captured", "waiting"]


class PanelMessage(BaseModel):
    kind: BuyerMessageKind
    text: str


class PanelReply(BaseModel):
    message_id: str | None
    text: str
    classification: str | None
    """``None`` while the classify run reads it."""
    action: str | None


@dataclass(frozen=True)
class Panel:
    order: Order
    presentation: Presentation
    state: PanelState
    message: PanelMessage | None
    proof_version: str | None
    """The version *Insert proof* attaches, with its mockup."""
    reply: PanelReply | None


def panel(workspace: Workspace, receipt: int, requested: BuyerMessageKind | None) -> Panel:
    """``requested`` is the kind the Next card's send button handed off, which wins over the
    one the status suggests; a drafted reminder or printing notice not yet sent comes next."""
    store = OrderStore(workspace)
    order = store.require(receipt)
    events = store.events(receipt)
    settings = workspace.capture_settings().custom_designs
    presentation = present(order, settings, shop_currency=workspace.defaults.etsy.currency)
    primary = presentation.next.primary
    suggested = primary.message if primary else None
    kind = requested or _drafted(order, events) or suggested
    proof = order.current_version if kind in PROOF_KINDS else None
    if kind in PROOF_KINDS and proof is None:
        kind = None
    text = draft(workspace, order, kind, settings) if kind else None
    message = PanelMessage(kind=kind, text=text) if kind and text is not None else None
    reply = _latest_reply(events)
    return Panel(
        order=order,
        presentation=presentation,
        state=_state(message, reply, events),
        message=message,
        proof_version=proof if message else None,
        reply=reply,
    )


def _drafted(order: Order, events: list[Event]) -> BuyerMessageKind | None:
    found = pending_draft(order, events)
    kind = found.payload.get("drafted") if found else None
    drafted: tuple[BuyerMessageKind, ...] = ("reminder", "printing-notice")
    return next((k for k in drafted if k == kind), None)


def _state(
    message: PanelMessage | None, reply: PanelReply | None, events: list[Event]
) -> PanelState:
    if message is not None:
        return "proof_ready" if message.kind in PROOF_KINDS else "message_ready"
    said = [e for e in events if e.kind in ("buyer_message", "seller_message")]
    if reply is not None and said and said[-1].kind == "buyer_message":
        return "reply_captured"
    return "waiting"


def _latest_reply(events: list[Event]) -> PanelReply | None:
    """The buyer's latest message, with the latest reading of it: the seller's re-run, else
    the classify run's."""
    buyer = [e for e in events if e.kind == "buyer_message"]
    if not buyer:
        return None
    message = buyer[-1]
    reading = latest_reading(message, events)
    return PanelReply(
        message_id=_text(message.payload.get("message_id")),
        text=_text(message.payload.get("text")) or "",
        classification=_text(reading.get("classification")),
        action=_text(reading.get("action")),
    )


def _text(value: JsonValue) -> str | None:
    return value if isinstance(value, str) else None
