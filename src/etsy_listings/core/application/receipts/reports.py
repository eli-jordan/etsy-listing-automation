"""What the extension reports from the buyer's Etsy conversation, taken to the receipt: every
message goes into the receipt's conversation once, by Etsy message id, a sent message also
settles the record whose kind it is, and only the record that owns the phase acts on a buyer's
reply (the custom order classifies it, the follow-up reads it)."""

from __future__ import annotations

from datetime import datetime, timedelta

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.application.follow_ups import actions as follow_up_actions
from etsy_listings.core.application.follow_ups.replies import capture_replies
from etsy_listings.core.application.orders import buyer_replies, proofs
from etsy_listings.core.application.orders.buyer_replies import (
    Captured,
    CapturedMessage,
    ReplyRuns,
    message_entry,
)
from etsy_listings.core.application.orders.proofs import Sent, SentMessage
from etsy_listings.core.application.receipts.panel import PanelKind
from etsy_listings.core.application.receipts.receipt import load
from etsy_listings.core.config.custom_designs import as_buyer_message_kind
from etsy_listings.core.config.follow_ups import FollowUpKind, as_follow_up_kind
from etsy_listings.core.conversations.model import Message, aware
from etsy_listings.core.conversations.model import Sent as SendEntry
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.follow_ups.model import SentOrSkipped
from etsy_listings.core.workspace.workspace import Workspace

_NOTHING_SENT = Sent(status=None, proof=None, duplicate=False)


class SentReport(BaseModel):
    """A message the extension saw the seller send."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    receipt: int
    message_id: str = Field(min_length=1)
    """Etsy's id for the sent message: the same message is applied once."""
    kind: PanelKind | None
    """The template the panel filled, or ``None`` for the seller's own words."""
    text: str
    at: datetime | None = None
    """When Etsy shows it sent."""


def record_sent(workspace: Workspace, report: SentReport, *, now: datetime) -> Sent | None:
    """A follow-up's message marks the follow-up sent; a custom order's message, or the
    seller's own words, goes on the custom order. Either way the conversation records it once.
    ``None`` when the workspace keeps no record of the receipt."""
    found = load(workspace, report.receipt)
    if found is None:
        return None
    follow_kind = as_follow_up_kind(report.kind)
    if follow_kind is None and found.order is not None:
        custom = SentMessage(
            receipt=report.receipt,
            message_id=report.message_id,
            kind=as_buyer_message_kind(report.kind),
            text=report.text,
            at=report.at,
        )
        return proofs.record_sent(workspace, custom, at=now)
    if follow_kind is not None and found.follow_up is not None:
        _follow_up_sent(workspace, report, follow_kind, now=now)
    else:
        ConversationStore(workspace).append(report.receipt, _message(report, now))
    return _NOTHING_SENT


def _message(report: SentReport, now: datetime) -> Message:
    return Message(
        message_id=report.message_id,
        sender="seller",
        text=report.text,
        at=aware(report.at or now),
        recorded_at=now,
    )


def _follow_up_sent(
    workspace: Workspace, report: SentReport, kind: FollowUpKind, *, now: datetime
) -> None:
    message = _message(report, now)
    send = SendEntry(
        at=message.at, recorded_at=now, kind=kind, message_id=report.message_id, how="extension"
    )
    ConversationStore(workspace).append(report.receipt, message, send)
    sent = SentOrSkipped(sent_at=message.at, message_id=report.message_id)
    follow_up_actions.mark_sent(workspace, report.receipt, kind, sent)


def record_captured(  # noqa: PLR0913 -- the conversation as captured, and the runs a reply asks for
    workspace: Workspace,
    receipt: int,
    messages: list[CapturedMessage],
    runs: ReplyRuns,
    *,
    at: datetime,
    conversation_id: int | None = None,
) -> Captured | None:
    """The messages new to the receipt's conversation, recorded once each by Etsy message id.
    ``None`` when the workspace keeps no record of the receipt."""
    found = load(workspace, receipt)
    if found is None:
        return None
    record = found.order or found.follow_up
    assert record is not None
    messages = _place_undated(messages, ordered_at=record.ordered_at)
    follows = found.phase == "follow_ups"
    if found.order is not None:
        classifier = None if follows else runs
        captured = buyer_replies.capture(workspace, receipt, messages, classifier, at=at)
    else:
        captured = _recorded(workspace, receipt, messages, at=at)
    captured_ids = {m.id for m in messages}
    conversation = ConversationStore(workspace).load(receipt)
    said = [m for m in conversation.buyer_messages() if follows and m.message_id in captured_ids]
    capture_replies(workspace, receipt, said, conversation_id=conversation_id)
    return captured


def _place_undated(
    messages: list[CapturedMessage], *, ordered_at: datetime
) -> list[CapturedMessage]:
    first_dated = next((aware(m.at) for m in messages if m.at is not None), None)
    if first_dated is None:
        return messages
    # Etsy sometimes omits a timestamp. Keep its thread order when merging with order events.
    position = min(aware(ordered_at), first_dated - timedelta(microseconds=1))
    placed: list[CapturedMessage] = []
    for message in messages:
        if message.at is None:
            placed.append(message.model_copy(update={"at": position}))
        else:
            position = aware(message.at)
            placed.append(message)
    return placed


def _recorded(
    workspace: Workspace, receipt: int, messages: list[CapturedMessage], *, at: datetime
) -> Captured:
    """A receipt with no custom order: the messages are only recorded."""
    store = ConversationStore(workspace)
    with store.lock(receipt):
        before = store.load(receipt)
        written = store.append(receipt, *(message_entry(m, at) for m in messages))
    recorded = [e.message_id for e in written if isinstance(e, Message)]
    duplicates = [m.id for m in messages if before.known(m.id)]
    return Captured(recorded=recorded, duplicates=duplicates, classify_run=None)
