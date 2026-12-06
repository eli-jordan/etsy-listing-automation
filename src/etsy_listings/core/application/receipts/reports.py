"""What the extension reports from the buyer's Etsy conversation, taken to the receipt's
records: a sent message goes to the record whose kind it is, and every captured message to the
custom order's log, while only the record that owns the phase acts on a buyer's reply (the
custom order classifies it, the follow-up reads it)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.application.follow_ups import actions as follow_up_actions
from etsy_listings.core.application.follow_ups.replies import capture_replies
from etsy_listings.core.application.orders import buyer_replies, proofs
from etsy_listings.core.application.orders.buyer_replies import (
    Captured,
    CapturedMessage,
    ReplyRuns,
)
from etsy_listings.core.application.orders.proofs import Sent, SentMessage
from etsy_listings.core.application.receipts.panel import PanelKind
from etsy_listings.core.application.receipts.receipt import load
from etsy_listings.core.config.custom_designs import as_buyer_message_kind
from etsy_listings.core.config.follow_ups import as_follow_up_kind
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
    seller's own words, goes on the custom order. A kind whose record the receipt lacks changes
    nothing. ``None`` when the workspace keeps no record of the receipt."""
    found = load(workspace, report.receipt)
    if found is None:
        return None
    follow_kind = as_follow_up_kind(report.kind)
    if follow_kind is not None:
        if found.follow_up is not None:
            sent = SentOrSkipped(
                sent_at=report.at or now, message_id=report.message_id, text=report.text
            )
            follow_up_actions.mark_sent(workspace, report.receipt, follow_kind, sent)
        return _NOTHING_SENT
    if found.order is None:
        return _NOTHING_SENT
    custom = SentMessage(
        receipt=report.receipt,
        message_id=report.message_id,
        kind=as_buyer_message_kind(report.kind),
        text=report.text,
        at=report.at,
    )
    return proofs.record_sent(workspace, custom, at=now)


def record_captured(  # noqa: PLR0913 -- the conversation as captured, and the runs a reply asks for
    workspace: Workspace,
    receipt: int,
    messages: list[CapturedMessage],
    runs: ReplyRuns,
    *,
    at: datetime,
    conversation_id: int | None = None,
) -> Captured | None:
    """The messages new to the receipt, recorded once each by Etsy message id: ``recorded``
    names those new to either record. ``None`` when the workspace keeps no record of the
    receipt."""
    found = load(workspace, receipt)
    if found is None:
        return None
    follows = found.phase == "follow_ups"
    read = capture_replies(
        workspace, receipt, messages if follows else [], at=at, conversation_id=conversation_id
    )
    followed = read or []
    if found.order is None:
        return Captured(recorded=followed, duplicates=[], classify_run=None)
    classifier = None if follows else runs
    captured = buyer_replies.capture(workspace, receipt, messages, classifier, at=at)
    extra = [m for m in followed if m not in captured.recorded]
    return captured.model_copy(update={"recorded": [*captured.recorded, *extra]})
