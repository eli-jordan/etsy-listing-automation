"""What the extension reports from the buyer's Etsy conversation, taken to the receipt's
conversation once per Etsy message id and to the record that owns the phase."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.application.orders import buyer_replies
from etsy_listings.core.application.orders.buyer_replies import (
    Captured,
    CapturedMessage,
    WantedAttachment,
    message_entry,
)
from etsy_listings.core.application.orders.proofs import Sent
from etsy_listings.core.application.receipts import outbox, sent, vocabularies
from etsy_listings.core.application.receipts.receipt import load
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.application.receipts.vocabularies import Capture
from etsy_listings.core.conversations.conversation import Conversation
from etsy_listings.core.conversations.model import ThreadOrder, aware
from etsy_listings.core.conversations.store import ConversationStore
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
    """The messages new to the receipt's conversation, recorded once each by Etsy message id,
    in one pass under the order's lock: each new seller message placed as a send report would
    (a capture can be the first the app hears of a send), or as the seller approved it, then the
    buyer messages the order's phase reads claimed as reading turns. ``None`` when the workspace
    keeps no record of the receipt."""
    times = {m.id: aware(m.at) if m.at is not None else None for m in messages}
    observation = ThreadOrder(
        at=at,
        recorded_at=at,
        conversation_id=conversation_id,
        message_ids=list(times),
        times=times,
        verified=history_complete,
    )
    store = OrderStore(workspace)
    with store.lock(receipt):
        if store.load(receipt) is None:
            return None
        captured, fresh = _record_locked(workspace, receipt, messages, at=at)
        conversations = ConversationStore(workspace)
        conversation = (
            conversations.observe(receipt, observation) if messages else conversations.load(receipt)
        )
        said = [m for m in conversation.buyer_messages() if m.message_id in times]
        _claim_locked(workspace, receipt, Capture(said, fresh, observation), conversation_id)
        wanted = _wanted_locked(workspace, receipt, conversation)
    thread = conversation.thread_order
    verified = thread.verified if thread else None
    return captured.model_copy(update={"history_verified": verified, "attachments": wanted})


def _record_locked(
    workspace: Workspace, receipt: int, messages: list[CapturedMessage], *, at: datetime
) -> tuple[Captured, list[str]]:
    """Each message the conversation lacks appended in the thread's order, and the new buyer
    messages after the last proof among them."""
    conversations = ConversationStore(workspace)
    before = conversations.load(receipt)
    fresh = buyer_replies.fresh(messages, before)
    replies: list[str] = []
    for m in fresh:
        conversations.append(receipt, message_entry(m, at))
        if m.sender == "buyer":
            replies.append(m.id)
            continue
        said = sent.SellerMessage(message_id=m.id, text=m.text, at=m.at)
        kind = outbox.approved_as(workspace, receipt, said, now=at)
        approved = kind is not None
        placed = sent.place(
            workspace, receipt, said, inserted=kind, reported=approved, at=at, approved=approved
        )
        if placed is not None and placed.proof is not None:
            replies = []
    captured = Captured(
        recorded=[m.id for m in fresh],
        duplicates=[m.id for m in messages if before.known(m.id)],
    )
    return captured, replies


def _claim_locked(
    workspace: Workspace, receipt: int, capture: Capture, conversation_id: int | None
) -> None:
    store = OrderStore(workspace)
    order = store.require(receipt)
    found = load(workspace, receipt)
    assert found is not None, "the order is there under its lock"
    claimed = vocabularies.claimed(found, capture)
    if conversation_id is not None:
        claimed = claimed.model_copy(update={"conversation_id": conversation_id})
    if (updated := claimed.onto(order)) != order:
        store.save(updated)


def _wanted_locked(
    workspace: Workspace, receipt: int, conversation: Conversation
) -> list[WantedAttachment]:
    """A custom order's attachments the app hasn't saved yet."""
    store = OrderStore(workspace)
    if store.load_custom(receipt) is None:
        return []
    log = OrderLog(store.events(receipt))
    missing = buyer_replies.missing_attachments(conversation, log)
    return [WantedAttachment(message_id=m, url=url) for m, url in missing]
