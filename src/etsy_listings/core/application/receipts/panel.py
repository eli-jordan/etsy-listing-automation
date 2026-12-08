"""What the extension's panel on the buyer's Etsy conversation shows for a receipt
(interactions, *Etsy extension*): the message *Insert* fills, whether it carries the proof,
and the buyer's latest reply as the app read it. The receipt's phase picks the record, unless
the page's send button handed off a kind only the other record sends."""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime
from typing import Final, Literal

from pydantic import BaseModel

from etsy_listings.core.application.follow_ups import messages as follow_up_messages
from etsy_listings.core.application.follow_ups.views import view
from etsy_listings.core.application.orders import buyer_replies
from etsy_listings.core.application.orders import messages as order_messages
from etsy_listings.core.application.orders.proofs import PROOF_KINDS
from etsy_listings.core.application.receipts.receipt import Phase, Receipt, load
from etsy_listings.core.application.receipts.sendable import PanelKind, sendable
from etsy_listings.core.config.custom_designs import BuyerMessageKind, as_buyer_message_kind
from etsy_listings.core.config.follow_ups import FOLLOW_UP_TITLES, FollowUpKind, as_follow_up_kind
from etsy_listings.core.conversations.model import CustomReading, FollowUpReading
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.model import CustomPart, Status
from etsy_listings.core.orders.presentation import Group, present
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

PanelState = Literal["proof_ready", "message_ready", "reply_captured", "waiting"]

READ_IT: Final = "The app couldn't read it: say in the app whether they're happy."


class PanelMessage(BaseModel):
    kind: PanelKind
    text: str


class PanelReply(BaseModel):
    message_id: str | None
    text: str
    classification: CustomReading | FollowUpReading | None
    """In the custom order's vocabulary before shipping, the follow-up's after; ``None`` while
    the app reads it."""
    action: str | None


@dataclass(frozen=True)
class Proof:
    """The version *Insert proof* attaches, with its mockup."""

    order: CustomPart
    version: str


@dataclass(frozen=True)
class Panel:
    receipt: int
    source: Phase
    """The record it shows: the receipt's phase's, unless a hand-off named the other's kind."""
    status: Status | None
    """The custom order's status; ``None`` for a regular order."""
    label: str
    group: Group
    next: str
    state: PanelState
    message: PanelMessage | None
    proof: Proof | None
    reply: PanelReply | None


def panel(
    workspace: Workspace, receipt: int, requested: PanelKind | None, *, now: datetime
) -> Panel | None:
    """``requested`` is the kind a send button handed off. A follow-up kind shows the
    follow-up and a custom order's kind the custom order, whatever the phase, when the receipt
    has that record. ``None`` when the workspace has no order for the receipt."""
    found = load(workspace, receipt)
    if found is None:
        return None
    inserts = sendable(workspace, found).inserts(requested, now)
    if _shows_follow_up(found, requested):
        return _follow_up_panel(workspace, found, as_follow_up_kind(inserts), now)
    assert found.order is not None, "a receipt not shown by its follow-up has its custom order"
    return _custom_panel(workspace, found, found.order, as_buyer_message_kind(inserts))


def _shows_follow_up(found: Receipt, requested: PanelKind | None) -> bool:
    if as_follow_up_kind(requested) is not None:
        return True
    if as_buyer_message_kind(requested) is not None and found.order is not None:
        return False
    return found.phase == "follow_ups"


def _custom_panel(
    workspace: Workspace, found: Receipt, order: CustomPart, kind: BuyerMessageKind | None
) -> Panel:
    settings = workspace.capture_settings().custom_designs
    shared = OrderStore(workspace).require(order.receipt)
    presentation = present(
        order, settings, shop_currency=workspace.defaults.etsy.currency, shared=shared
    )
    version = transitions.proof_version(order) if kind in PROOF_KINDS else None
    name = shared.buyer_first_name
    text = (
        order_messages.draft(workspace, order, kind, settings, buyer_first_name=name)
        if kind
        else None
    )
    message = PanelMessage(kind=kind, text=text) if kind and text is not None else None
    latest = buyer_replies.latest_reply(found.conversation)
    return Panel(
        receipt=order.receipt,
        source="custom",
        status=order.status,
        label=presentation.label,
        group=presentation.group,
        next=presentation.next.title,
        state=_custom_state(message, latest),
        message=message,
        proof=Proof(order, version) if message and version else None,
        reply=_custom_reply(latest) if latest else None,
    )


def _custom_state(
    message: PanelMessage | None, latest: buyer_replies.LatestReply | None
) -> PanelState:
    if message is not None:
        return "proof_ready" if message.kind in PROOF_KINDS else "message_ready"
    if latest is not None and not latest.answered:
        return "reply_captured"
    return "waiting"


def _custom_reply(latest: buyer_replies.LatestReply) -> PanelReply:
    reading = latest.reading
    return PanelReply(
        message_id=latest.message.message_id,
        text=latest.message.text,
        classification=reading.classification if reading else None,
        action=reading.action if reading else None,
    )


def _follow_up_panel(
    workspace: Workspace, found: Receipt, kind: FollowUpKind | None, now: datetime
) -> Panel:
    """A message to send, else a reply the app couldn't read, else where the follow-ups
    stand."""
    f = found.follow_up
    settings = workspace.capture_settings().follow_ups
    shown = view(workspace, f, found.conversation, settings, now)
    progress = shown.progress
    blank = Panel(
        receipt=f.receipt,
        source="follow_ups",
        status=found.order.status if found.order else None,
        label=progress.label,
        group=progress.group,
        next=progress.label,
        state="waiting",
        message=None,
        proof=None,
        reply=None,
    )
    text = shown.message if kind == progress.due else None
    if kind is not None and kind != progress.due:
        text = follow_up_messages.draft(workspace, f, kind, settings)
    if kind is not None and text:
        title = FOLLOW_UP_TITLES[kind]
        return replace(
            blank,
            label=f"{title} ready",
            next=f"Send the {title.lower()}",
            state="message_ready",
            message=PanelMessage(kind=kind, text=text),
        )
    reply = shown.reply
    if progress.reply_action is None or reply is None:
        return blank
    read = PanelReply(
        message_id=reply.message_id, text=reply.text, classification=reply.reading, action=READ_IT
    )
    return replace(blank, state="reply_captured", reply=read)
