"""What the seller does to a follow-up, from the order page or by sending on Etsy."""

from __future__ import annotations

from functools import partial

from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.follow_ups.model import FollowUp, Reading, SentOrSkipped
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.workspace.workspace import Workspace


class FollowUpRefusedError(RefusedError): ...


def mark_sent(
    workspace: Workspace, receipt: int, kind: FollowUpKind, sent: SentOrSkipped
) -> FollowUp:
    """The message went out: the extension saw the seller press Send, or the seller says so.
    Sent once; a second report of the same message changes nothing."""
    return FollowUpStore(workspace).update(receipt, partial(_sent, kind=kind, sent=sent))


def _sent(f: FollowUp, *, kind: FollowUpKind, sent: SentOrSkipped) -> FollowUp:
    if f.message(kind).sent_at is not None:
        return f
    return f.with_message(kind, sent)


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


def read_as(workspace: Workspace, receipt: int, reading: Reading) -> FollowUp:
    """The seller's reading of the latest reply, over the AI's."""
    return FollowUpStore(workspace).update(receipt, partial(_read_as, reading=reading))


def _read_as(f: FollowUp, *, reading: Reading) -> FollowUp:
    reply = f.latest_reply
    if reply is None:
        raise FollowUpRefusedError("The buyer hasn't replied yet.")
    read = reply.model_copy(update={"reading": reading, "read_by": "seller", "read_error": None})
    return f.model_copy(update={"replies": [*f.replies[:-1], read], "handled_at": None})
