"""Buyer replies to the delivered check-in, taken from the extension's captures once the receipt's
conversation holds them. The ``follow_up_replies`` job then has them read in T3 Code
(``reading_turns``)."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import timedelta
from typing import Final

from etsy_listings.core.conversations.model import Message
from etsy_listings.core.follow_ups.model import FollowUp, ReplyTurn
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

_MINUTE: Final = timedelta(minutes=1)
"""Etsy shows message times to the minute, so a reply sent in the check-in's minute reads as
that minute's start."""


def capture_replies(
    workspace: Workspace,
    receipt: int,
    messages: Sequence[Message],
    *,
    conversation_id: int | None = None,
) -> list[str] | None:
    """The buyer messages the follow-up points at as replies to its check-in, from ``messages``
    as the conversation recorded them, and the conversation they came from remembered; ``None``
    when the app doesn't follow this receipt up."""
    store = FollowUpStore(workspace)
    with store.lock(receipt):
        found = store.load(receipt)
        if found is None:
            return None
        update: dict[str, object] = {}
        if conversation_id is not None and conversation_id != found.conversation_id:
            update["conversation_id"] = conversation_id
        new = _new_replies(found, messages)
        if new:
            update["replies"] = [*found.replies, *(ReplyTurn(message_id=m) for m in new)]
        if update:
            store.save(found.model_copy(update=update))
        return new


def _new_replies(f: FollowUp, messages: Sequence[Message]) -> list[str]:
    sent = f.message("delivered").sent_at
    if sent is None:
        return []
    known = {reply.message_id for reply in f.replies}
    return [
        m.message_id
        for m in messages
        if m.sender == "buyer"
        and m.message_id not in known
        and m.text.strip()
        and m.at >= sent - _MINUTE
    ]
