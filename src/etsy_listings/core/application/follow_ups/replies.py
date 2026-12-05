"""Buyer replies to the delivered check-in: taken from the extension's captures, then read by
the shop's AI providers in the ``follow_up_replies`` job. The seller can always read a reply
differently; theirs is final."""

from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import Final, Protocol

from etsy_listings.core.ai import run_task
from etsy_listings.core.ai.models import RunBudget
from etsy_listings.core.ai.providers import AiProvider
from etsy_listings.core.ai.reply_reading import (
    ReplyReading,
    build_reply_reading_task,
    decode_reply_reading,
)
from etsy_listings.core.application.follow_ups.messages import draft
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.config.follow_ups import FollowUpsSettings
from etsy_listings.core.follow_ups.model import FollowUp, Reply
from etsy_listings.core.follow_ups.progress import MAX_READ_ATTEMPTS, open_reply
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

_MINUTE: Final = timedelta(minutes=1)
"""Etsy shows message times to the minute, so a reply sent in the check-in's minute reads as
that minute's start."""


def capture_replies(
    workspace: Workspace,
    receipt: int,
    messages: Sequence[CapturedMessage],
    *,
    at: datetime,
    conversation_id: int | None = None,
) -> list[str] | None:
    """The buyer messages new to the follow-up since its check-in went out, recorded, and the
    conversation they came from remembered; ``None`` when the app doesn't follow this receipt
    up."""
    store = FollowUpStore(workspace)
    with store.lock(receipt):
        found = store.load(receipt)
        if found is None:
            return None
        update: dict[str, object] = {}
        if conversation_id is not None and conversation_id != found.conversation_id:
            update["conversation_id"] = conversation_id
        new = _new_replies(found, messages, at)
        if new:
            update["replies"] = [*found.replies, *new]
        if update:
            store.save(found.model_copy(update=update))
        return [reply.message_id for reply in new]


def _new_replies(f: FollowUp, messages: Sequence[CapturedMessage], at: datetime) -> list[Reply]:
    sent = f.message("delivered").sent_at
    if sent is None:
        return []
    known = {reply.message_id for reply in f.replies}
    return [
        Reply(message_id=m.id, text=m.text.strip(), at=_aware(m.at) or at)
        for m in messages
        if m.sender == "buyer"
        and m.id not in known
        and m.text.strip()
        and (_aware(m.at) or at) >= sent - _MINUTE
    ]


def _aware(at: datetime | None) -> datetime | None:
    return at.replace(tzinfo=UTC) if at is not None and at.tzinfo is None else at


class ReplyReader(Protocol):
    def read(self, check_in: str, replies: Sequence[str]) -> ReplyReading: ...


class NoReaderError(RuntimeError):
    pass


class AiReplyReader:
    """Reads through the providers Admin → AI providers turns on, in their order."""

    def __init__(self, providers: Callable[[], Sequence[AiProvider]]) -> None:
        self._providers = providers

    def read(self, check_in: str, replies: Sequence[str]) -> ReplyReading:
        providers = self._providers()
        if not providers:
            raise NoReaderError("no AI provider is turned on (Admin → AI providers)")
        task = build_reply_reading_task(check_in, replies)
        return run_task(task, decode_reply_reading, providers, budget=RunBudget.starting_now())


def read_replies(workspace: Workspace, reader: ReplyReader, settings: FollowUpsSettings) -> int:
    """Reads each open reply not read yet, one follow-up at a time; a reading that fails is
    tried again next run, up to ``MAX_READ_ATTEMPTS``, then waits on the seller. Answers how
    many it read."""
    store = FollowUpStore(workspace)
    read = 0
    for found in store.all():
        reply = open_reply(found)
        if reply is None or reply.reading is not None or reply.read_attempts >= MAX_READ_ATTEMPTS:
            continue
        outcome = _read(workspace, reader, settings, found)
        store.update(found.receipt, partial(_apply, message_id=reply.message_id, outcome=outcome))
        read += isinstance(outcome, ReplyReading)
    return read


def _read(
    workspace: Workspace, reader: ReplyReader, settings: FollowUpsSettings, found: FollowUp
) -> ReplyReading | str:
    sent = found.message("delivered").sent_at
    replies = [r.text for r in found.replies if sent is None or r.at >= sent - _MINUTE]
    try:
        return reader.read(draft(workspace, found, "delivered", settings), replies)
    except Exception as exc:
        logger.exception("follow-up %s: reading the reply failed", found.receipt)
        return str(exc) or type(exc).__name__


def _apply(found: FollowUp, *, message_id: str, outcome: ReplyReading | str) -> FollowUp:
    replies = [
        _with_outcome(reply, outcome) if reply.message_id == message_id else reply
        for reply in found.replies
    ]
    return found.model_copy(update={"replies": replies})


def _with_outcome(reply: Reply, outcome: ReplyReading | str) -> Reply:
    if reply.reading is not None:
        return reply
    if isinstance(outcome, str):
        return reply.model_copy(
            update={"read_attempts": reply.read_attempts + 1, "read_error": outcome}
        )
    return reply.model_copy(
        update={
            "reading": outcome.reading,
            "read_by": "ai",
            "note": outcome.note or None,
            "read_attempts": reply.read_attempts + 1,
            "read_error": None,
        }
    )
