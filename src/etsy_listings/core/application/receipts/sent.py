"""Every seller message's kind, from one classifier on both ways the app hears of it (the
extension's send report and a conversation read), and the one way a kind moves the order
(ADR-0070)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal

from etsy_listings.core.application.follow_ups import actions as follow_up_actions
from etsy_listings.core.application.follow_ups import messages as follow_up_messages
from etsy_listings.core.application.orders import messages as order_messages
from etsy_listings.core.application.orders import proofs
from etsy_listings.core.application.orders.proofs import Sent, SentMessage
from etsy_listings.core.application.receipts.panel import PanelKind
from etsy_listings.core.application.receipts.receipt import Receipt, load
from etsy_listings.core.config.custom_designs import (
    BuyerMessageKind,
    CustomDesignsSettings,
    as_buyer_message_kind,
)
from etsy_listings.core.config.follow_ups import FOLLOW_UP_KINDS, as_follow_up_kind
from etsy_listings.core.conversations.conversation import SAME_MESSAGE, Conversation, similarity
from etsy_listings.core.conversations.model import Message, SentHow, aware
from etsy_listings.core.conversations.model import Sent as SendEntry
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.follow_ups.model import SentOrSkipped
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.model import CustomPart, Status
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

OwnWords = Literal["own_words"]
OWN_WORDS: Final[OwnWords] = "own_words"

Placed = PanelKind | OwnWords
"""A seller message's kind: a message the app drafts, or the seller's own words."""

BUYER_MEETS: Final[tuple[PanelKind, ...]] = (
    "photo-request",
    "proof",
    "reminder",
    "extra-revision-price",
    "revised-proof",
    "extra-revised-proof",
    "printing-notice",
    "shipped",
    "delivered",
    "review-request",
)
"""Every kind in the order a buyer meets them: two drafts the words read equally alike go to
the earlier."""


@dataclass(frozen=True)
class Candidate:
    kind: PanelKind
    draft: str | None
    """The message as the app drafts it for this order; ``None`` when its template can't be
    filled."""


@dataclass(frozen=True)
class SellerMessage:
    message_id: str
    text: str
    at: datetime | None
    """When Etsy shows it sent."""


def classify(text: str, candidates: list[Candidate], inserted: Candidate | None) -> Placed | None:
    """``text``'s kind (spec steps 1-2): ``inserted``, the panel's, while ``text`` reads alike
    its draft (or its draft can't be filled to check); else the candidate whose draft ``text``
    reads most alike, at or above the threshold; else the seller's own words when there is no
    candidate; else ``None``, undecided."""
    if inserted is not None and (inserted.draft is None or _alike(text, inserted.draft)):
        return inserted.kind
    scored = [
        (similarity(text, c.draft), -BUYER_MEETS.index(c.kind), c.kind)
        for c in candidates
        if c.draft is not None
    ]
    best = max(scored, default=None)
    if best is not None and best[0] >= SAME_MESSAGE:
        return best[2]
    return OWN_WORDS if not candidates else None


def _alike(text: str, drafted: str) -> bool:
    return similarity(text, drafted) >= SAME_MESSAGE


def candidates(workspace: Workspace, found: Receipt) -> list[Candidate]:
    """Each message the order could send now, with its draft: each follow-up not yet sent once
    the follow-up owns the phase, and each custom message the custom part's status allows."""
    kinds = [*_custom_kinds(workspace, found), *_follow_up_kinds(found)]
    drafted = [c for kind in kinds if (c := candidate(workspace, found, kind)) is not None]
    return [c for c in drafted if c.draft is not None]


def candidate(workspace: Workspace, found: Receipt, kind: PanelKind) -> Candidate | None:
    """``kind`` with its draft for this order; ``None`` for a custom message on an order with no
    custom part, which no panel inserts."""
    if (follow_up := as_follow_up_kind(kind)) is not None:
        follow_ups = workspace.capture_settings().follow_ups
        return Candidate(
            kind, follow_up_messages.draft(workspace, found.follow_up, follow_up, follow_ups)
        )
    custom = as_buyer_message_kind(kind)
    if custom is None or found.order is None:
        return None
    settings = workspace.capture_settings().custom_designs
    name = found.buyer_first_name
    return Candidate(
        kind, order_messages.draft(workspace, found.order, custom, settings, buyer_first_name=name)
    )


def _follow_up_kinds(found: Receipt) -> list[PanelKind]:
    if found.phase != "follow_ups":
        return []
    return [k for k in FOLLOW_UP_KINDS if found.follow_up.message(k).sent_at is None]


def _custom_kinds(workspace: Workspace, found: Receipt) -> list[PanelKind]:
    """The custom messages the status allows (spec, *could send now*)."""
    order = found.order
    if order is None:
        return []
    settings = workspace.capture_settings().custom_designs
    allowed: list[tuple[BuyerMessageKind, bool]] = [
        ("photo-request", order.status == "needs_photo"),
        (proof_kind(order, settings), transitions.allows(order, "proof_sent")),
        ("reminder", transitions.allows(order, "reminder_sent")),
        ("extra-revision-price", order.status == "extra_revision_requested"),
        ("printing-notice", _printing_notice_due(workspace, order, found.conversation)),
    ]
    return [kind for kind, allows in allowed if allows]


def proof_kind(order: CustomPart, settings: CustomDesignsSettings) -> BuyerMessageKind:
    """The proof message the next proof is: the first, a revision, or the first revision past
    the free ones (``presentation``'s pick card sends the same)."""
    if not order.proofs_sent:
        return "proof"
    first_extra = transitions.revisions(order, settings).next_is_first_extra
    return "extra-revised-proof" if first_extra else "revised-proof"


def _printing_notice_due(
    workspace: Workspace, order: CustomPart, conversation: Conversation
) -> bool:
    log = OrderLog(OrderStore(workspace).events(order.receipt))
    drafted = log.pending_draft(order.status, conversation)
    return drafted is not None and drafted.drafted == "printing-notice"


def linked(conversation: Conversation, message_id: str) -> bool:
    """A send already names the message: the extension reported it, the classifier applied
    it, or a send marked by hand was linked to it when it was read on Etsy."""
    message = conversation.message(message_id)
    if message is not None:
        return conversation.send_of(message) is not None
    return any(s.message_id == message_id for s in conversation.sends())


def undecided(conversation: Conversation) -> list[Message]:
    """The seller's messages no send names: recorded, moving nothing, waiting for a kind."""
    return [
        m
        for m in conversation.messages()
        if m.sender == "seller" and conversation.send_of(m) is None
    ]


def place(  # noqa: PLR0913 -- the message, and how the app heard of it
    workspace: Workspace,
    receipt: int,
    message: SellerMessage,
    *,
    inserted: PanelKind | None,
    reported: bool,
    at: datetime,
) -> Sent | None:
    """Classify the seller's ``message`` and apply its kind. ``inserted`` is what the panel
    put in, ``reported`` whether the extension saw the seller press Send (a conversation read
    didn't). ``None`` when the workspace has no order for the receipt."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        found = load(workspace, receipt)
        if found is None:
            return None
        if linked(found.conversation, message.message_id):
            return Sent(status=_status(found), proof=None, duplicate=True)
        put = candidate(workspace, found, inserted) if inserted is not None else None
        placed = classify(message.text, candidates(workspace, found), put)
        kept = reported and (placed == OWN_WORDS or (put is not None and placed == put.kind))
        how: SentHow = "extension" if kept else "recognised"
        return apply_sent(workspace, found, message, placed, how=how, at=at)


def apply_sent(  # noqa: PLR0913 -- the message, its kind, and how the app heard of it
    workspace: Workspace,
    found: Receipt,
    message: SellerMessage,
    placed: Placed | None,
    *,
    how: SentHow,
    at: datetime,
) -> Sent:
    """The one way a seller message's kind moves the order: a follow-up is marked sent at the
    time Etsy shows; a custom message, or the seller's own words on a custom order, moves the
    custom part as the transition table says (``proofs.record_sent``); own words on any other
    order are only recorded. An undecided message (``None``) is recorded and moves nothing."""
    receipt = found.receipt
    said = Message(
        message_id=message.message_id,
        sender="seller",
        text=message.text,
        at=aware(message.at or at),
        recorded_at=at,
    )
    conversations = ConversationStore(workspace)
    if placed is None:
        conversations.append(receipt, said)
        return Sent(status=_status(found), proof=None, duplicate=False)
    if (follow_up := as_follow_up_kind(placed)) is not None:
        send = SendEntry(
            at=said.at, recorded_at=at, kind=follow_up, message_id=said.message_id, how=how
        )
        conversations.append(receipt, said, send)
        sent = SentOrSkipped(sent_at=said.at, message_id=said.message_id)
        follow_up_actions.mark_sent(workspace, receipt, follow_up, sent)
        return Sent(status=None, proof=None, duplicate=False)
    kind = as_buyer_message_kind(placed)
    if found.order is not None:
        custom = SentMessage(
            receipt=receipt, message_id=said.message_id, kind=kind, text=said.text, at=message.at
        )
        return proofs.record_sent(workspace, custom, how=how, at=at)
    send = SendEntry(at=said.at, recorded_at=at, kind=kind, message_id=said.message_id, how=how)
    conversations.append(receipt, said, send)
    return Sent(status=None, proof=None, duplicate=False)


def _status(found: Receipt) -> Status | None:
    return found.order.status if found.order is not None else None
