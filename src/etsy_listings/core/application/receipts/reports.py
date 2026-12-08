"""What the extension reports from the buyer's Etsy conversation, taken to the receipt's
conversation once per Etsy message id and to the record that owns the phase."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.application.follow_ups.replies import capture_replies
from etsy_listings.core.application.orders import buyer_replies
from etsy_listings.core.application.orders.buyer_replies import (
    Captured,
    CapturedMessage,
    WantedAttachment,
    message_entry,
)
from etsy_listings.core.application.orders.proofs import Sent
from etsy_listings.core.application.receipts import sent
from etsy_listings.core.application.receipts.panel import PanelKind
from etsy_listings.core.application.receipts.receipt import Receipt, load
from etsy_listings.core.conversations.model import ThreadOrder, aware
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace


class SentReport(BaseModel):
    """A message the extension saw the seller send."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    receipt: int
    message_id: str = Field(min_length=1)
    """Etsy's id for the sent message: the same message is applied once."""
    kind: PanelKind | None
    """The template the panel inserted, checked against the words; ``None`` when it inserted
    none."""
    text: str
    at: datetime | None = None
    """When Etsy shows it sent."""


def record_sent(workspace: Workspace, report: SentReport, *, now: datetime) -> Sent | None:
    """The message gets its kind and is applied by ``sent`` (ADR-0070): the panel's kind is
    checked against the words, not trusted. The conversation records it once. ``None`` when
    the workspace keeps no record of the receipt."""
    said = sent.SellerMessage(message_id=report.message_id, text=report.text, at=report.at)
    return sent.place(workspace, report.receipt, said, inserted=report.kind, reported=True, at=now)


def record_captured(  # noqa: PLR0913 -- the conversation as captured, and how it was read
    workspace: Workspace,
    receipt: int,
    messages: list[CapturedMessage],
    *,
    at: datetime,
    conversation_id: int | None = None,
    history_complete: bool = False,
) -> Captured | None:
    """The messages new to the receipt's conversation, recorded once each by Etsy message id.
    ``None`` when the workspace keeps no record of the receipt."""
    found = load(workspace, receipt)
    if found is None:
        return None
    captured = _capture(workspace, found, messages, at=at)
    times = {m.id: aware(m.at) if m.at is not None else None for m in messages}
    observation = ThreadOrder(
        at=at,
        recorded_at=at,
        conversation_id=conversation_id,
        message_ids=list(times),
        times=times,
        verified=history_complete,
    )
    store = ConversationStore(workspace)
    conversation = store.observe(receipt, observation) if messages else store.load(receipt)
    said = [m for m in conversation.buyer_messages() if m.message_id in times]
    capture_replies(
        workspace,
        receipt,
        said if found.phase == "follow_ups" else [],
        conversation_id=conversation_id,
        observation=observation if found.phase == "follow_ups" else None,
    )
    thread = conversation.thread_order
    return captured.model_copy(update={"history_verified": thread.verified if thread else None})


def _capture(
    workspace: Workspace,
    found: Receipt,
    messages: list[CapturedMessage],
    *,
    at: datetime,
) -> Captured:
    """Record the messages the conversation lacks, in the thread's order, placing each new
    seller message as a send report would: a capture can be the first the app hears of a send.
    Buyer messages after the last proof, on a custom order waiting on the buyer, become
    reading turns."""
    receipt = found.receipt
    store = OrderStore(workspace)
    conversations = ConversationStore(workspace)
    with store.lock(receipt):
        before = conversations.load(receipt)
        fresh = buyer_replies.fresh(messages, before)
        replies: list[CapturedMessage] = []
        for m in fresh:
            conversations.append(receipt, message_entry(m, at))
            if m.sender == "buyer":
                replies.append(m)
                continue
            said = sent.SellerMessage(message_id=m.id, text=m.text, at=m.at)
            placed = sent.place(workspace, receipt, said, inserted=None, reported=False, at=at)
            if placed is not None and placed.proof is not None:
                replies = []
        captured = Captured(
            recorded=[m.id for m in fresh],
            duplicates=[m.id for m in messages if before.known(m.id)],
        )
        if found.order is None:
            return captured
        custom = store.require_custom(receipt)
        if replies and found.phase == "custom" and transitions.allows(custom, "reply_classified"):
            buyer_replies.to_read(store, receipt, replies)
        log = OrderLog(store.events(receipt))
        missing = buyer_replies.missing_attachments(conversations.load(receipt), log)
        wanted = [WantedAttachment(message_id=m, url=url) for m, url in missing]
        return captured.model_copy(update={"attachments": wanted})
