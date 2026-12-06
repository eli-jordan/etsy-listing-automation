"""Buyer replies to the delivered check-in, taken from the extension's captures. The
``follow_up_replies`` job then has them read in T3 Code (``reading_turns``)."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Final

from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.follow_ups.model import FollowUp, Reply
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
