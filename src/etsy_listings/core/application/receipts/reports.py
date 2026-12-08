"""What the extension reports from the buyer's Etsy conversation, taken to the receipt: every
message goes into the receipt's conversation once, by Etsy message id, a sent message also
settles the record whose kind it is, and only the record that owns the phase acts on a buyer's
reply (the custom order classifies it, the follow-up reads it). In the follow-ups phase, a
seller message with no kind that reads alike an unsent follow-up's draft is that follow-up sent,
wherever the seller sent it from."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.application.follow_ups import actions as follow_up_actions
from etsy_listings.core.application.follow_ups.messages import recognise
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
from etsy_listings.core.application.receipts.receipt import Receipt, load
from etsy_listings.core.config.custom_designs import as_buyer_message_kind
from etsy_listings.core.config.follow_ups import FollowUpKind, as_follow_up_kind
from etsy_listings.core.conversations.model import Message, SentHow, ThreadOrder, aware
from etsy_listings.core.conversations.model import Sent as SendEntry
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.follow_ups.model import SentOrSkipped
from etsy_listings.core.follow_ups.store import FollowUpStore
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
    how: SentHow = "extension"
    if report.kind is None and (recognised := _recognised(workspace, found, report.text)):
        follow_kind, how = recognised, "recognised"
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
        _follow_up_sent(workspace, report, follow_kind, now=now, how=how)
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


def _recognised(workspace: Workspace, found: Receipt, text: str) -> FollowUpKind | None:
    if found.phase != "follow_ups" or found.follow_up is None:
        return None
    return recognise(workspace, found.follow_up, text)


def _follow_up_sent(
    workspace: Workspace,
    report: SentReport,
    kind: FollowUpKind,
    *,
    now: datetime,
    how: SentHow = "extension",
) -> None:
    message = _message(report, now)
    send = SendEntry(
        at=message.at, recorded_at=now, kind=kind, message_id=report.message_id, how=how
    )
    ConversationStore(workspace).append(report.receipt, message, send)
    sent = SentOrSkipped(sent_at=message.at, message_id=report.message_id)
    follow_up_actions.mark_sent(workspace, report.receipt, kind, sent)


def _recognise_sends(
    workspace: Workspace,
    found: Receipt,
    messages: list[CapturedMessage],
    captured: Captured,
    *,
    at: datetime,
) -> None:
    """The seller's messages new to the conversation, in the follow-ups phase: each one that
    reads alike an unsent follow-up's draft is that follow-up, sent when Etsy shows. A send the
    extension reported, or the seller marked, is known or settled already."""
    if found.phase != "follow_ups" or found.follow_up is None:
        return
    new = set(captured.recorded)
    store = FollowUpStore(workspace)
    conversations = ConversationStore(workspace)
    for m in (m for m in messages if m.sender == "seller" and m.id in new):
        kind = recognise(workspace, store.require(found.receipt), m.text)
        if kind is None:
            continue
        when = aware(m.at or at)
        send = SendEntry(at=when, recorded_at=at, kind=kind, message_id=m.id, how="recognised")
        conversations.append(found.receipt, send)
        sent = SentOrSkipped(sent_at=when, message_id=m.id)
        follow_up_actions.mark_sent(workspace, found.receipt, kind, sent)


def record_captured(  # noqa: PLR0913 -- the conversation as captured, and the runs a reply asks for
    workspace: Workspace,
    receipt: int,
    messages: list[CapturedMessage],
    runs: ReplyRuns,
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
    captured = _capture(workspace, found, messages, runs, at=at)
    _recognise_sends(workspace, found, messages, captured, at=at)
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
    runs: ReplyRuns,
    *,
    at: datetime,
) -> Captured:
    if found.order is None:
        return _recorded(workspace, found.receipt, messages, at=at)
    classifier = runs if found.phase == "custom" else None
    return buyer_replies.capture(workspace, found.receipt, messages, classifier, at=at)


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
