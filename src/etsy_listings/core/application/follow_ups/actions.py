"""What the seller does to a follow-up, from the order page or by sending on Etsy."""

from __future__ import annotations

from datetime import datetime
from functools import partial

from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.conversations.model import FollowUpRead, Sent
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.follow_ups.model import FollowUp, Reading, SentOrSkipped
from etsy_listings.core.follow_ups.progress import progress
from etsy_listings.core.follow_ups.replies import replies
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.workspace.workspace import Workspace


class FollowUpRefusedError(RefusedError): ...


def mark_sent(
    workspace: Workspace, receipt: int, kind: FollowUpKind, sent: SentOrSkipped
) -> FollowUp:
    """The message went out: the extension saw the seller press Send, or the seller says so.
    Sent once; a second report of the same message changes nothing."""
    return FollowUpStore(workspace).update(receipt, partial(_sent, kind=kind, sent=sent))


def mark_sent_by_hand(
    workspace: Workspace, receipt: int, kind: FollowUpKind, *, text: str | None, at: datetime
) -> FollowUp:
    """**Mark as sent**: the seller sent it some other way than through the extension. The
    conversation keeps the message as drafted, until the extension reads it on Etsy."""
    store = FollowUpStore(workspace)
    with store.lock(receipt):
        before = store.require(receipt)
        if before.message(kind).sent_at is not None:
            return before
        marked = Sent(at=at, recorded_at=at, kind=kind, text=text, how="marked")
        ConversationStore(workspace).append(receipt, marked)
        return mark_sent(workspace, receipt, kind, SentOrSkipped(sent_at=at))


def _sent(f: FollowUp, *, kind: FollowUpKind, sent: SentOrSkipped) -> FollowUp:
    if f.message(kind).sent_at is not None:
        return f
    return f.with_message(kind, sent)


def prepare_review_request(workspace: Workspace, receipt: int, *, at: datetime) -> FollowUp:
    settings = workspace.capture_settings().follow_ups
    store = FollowUpStore(workspace)
    with store.lock(receipt):
        found = store.require(receipt)
        conversation = ConversationStore(workspace).load(receipt)
        shown = progress(found, replies(found, conversation), settings, at)
        if shown.due == "review-request":
            return found
        if not shown.can_prepare_review_request:
            raise FollowUpRefusedError("A review request is no longer available for this order.")
        queued = found.model_copy(update={"review_request_queued_at": at})
        store.save(queued)
        return queued


def skip(workspace: Workspace, receipt: int, kind: FollowUpKind) -> FollowUp:
    return FollowUpStore(workspace).update(receipt, partial(_skip, kind=kind))


def _skip(f: FollowUp, *, kind: FollowUpKind) -> FollowUp:
    if f.message(kind).sent_at is not None:
        raise FollowUpRefusedError("That message was already sent.")
    return f.with_message(kind, SentOrSkipped(skipped="seller"))


def unskip(workspace: Workspace, receipt: int, kind: FollowUpKind) -> FollowUp:
    """Undoes the seller's skip; a message skipped as too late stays skipped."""
    return FollowUpStore(workspace).update(receipt, partial(_unskip, kind=kind))


def _unskip(f: FollowUp, *, kind: FollowUpKind) -> FollowUp:
    if f.message(kind).skipped != "seller":
        return f
    return f.with_message(kind, SentOrSkipped())


def read_as(workspace: Workspace, receipt: int, reading: Reading, *, at: datetime) -> FollowUp:
    """The seller's reading of the latest reply, over the AI's."""
    store = FollowUpStore(workspace)
    conversations = ConversationStore(workspace)
    with store.lock(receipt):
        f = store.require(receipt)
        said = replies(f, conversations.load(receipt))
        if not said:
            raise FollowUpRefusedError("The buyer hasn't replied yet.")
        latest = said[-1].message_id
        read = FollowUpRead(at=at, recorded_at=at, messages=[latest], by="seller", value=reading)
        conversations.append(receipt, read)
        return store.update(receipt, partial(_read_as, message_id=latest))


def _read_as(f: FollowUp, *, message_id: str) -> FollowUp:
    cleared = f.with_turn(message_id, lambda t: t.model_copy(update={"read_error": None}))
    return cleared.model_copy(update={"handled_at": None})
