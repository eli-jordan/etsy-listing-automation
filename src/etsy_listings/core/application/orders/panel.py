"""What the extension's panel on the buyer's Etsy conversation shows for an order
(interactions, *Etsy extension*): the message *Insert* fills, whether it carries the proof,
and the buyer's latest reply as the app read it."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel

from etsy_listings.core.application.orders.messages import draft
from etsy_listings.core.application.orders.proofs import PROOF_KINDS
from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.model import Order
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
    log = OrderLog(store.events(receipt))
    settings = workspace.capture_settings().custom_designs
    presentation = present(order, settings, shop_currency=workspace.defaults.etsy.currency)
    primary = presentation.next.primary
    suggested = primary.message if primary else None
    drafted = log.pending_draft(order.status)
    kind = requested or (drafted.drafted if drafted else None) or suggested
    proof = order.current_version if kind in PROOF_KINDS else None
    if kind in PROOF_KINDS and proof is None:
        kind = None
    text = draft(workspace, order, kind, settings) if kind else None
    message = PanelMessage(kind=kind, text=text) if kind and text is not None else None
    reply = _latest_reply(log)
    return Panel(
        order=order,
        presentation=presentation,
        state=_state(message, reply, log),
        message=message,
        proof_version=proof if message else None,
        reply=reply,
    )


def _state(message: PanelMessage | None, reply: PanelReply | None, log: OrderLog) -> PanelState:
    if message is not None:
        return "proof_ready" if message.kind in PROOF_KINDS else "message_ready"
    if reply is not None and log.buyer_spoke_last():
        return "reply_captured"
    return "waiting"


def _latest_reply(log: OrderLog) -> PanelReply | None:
    """The buyer's latest message, with the latest reading of it."""
    message = log.latest_buyer_message()
    if message is None:
        return None
    reading = log.reading(message)
    return PanelReply(
        message_id=message.body.message_id,
        text=message.body.text,
        classification=reading.classification if reading else None,
        action=reading.action if reading else None,
    )
