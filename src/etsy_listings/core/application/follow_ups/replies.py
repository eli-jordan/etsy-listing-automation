"""Buyer replies to the delivered check-in, taken from the extension's captures once the receipt's
conversation holds them. The ``follow_up_replies`` job then has them read in T3 Code
(``receipts/readings``)."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Final

from etsy_listings.core.conversations.model import Message, ThreadOrder
from etsy_listings.core.follow_ups.model import FollowUp, ReplyTurn
from etsy_listings.core.orders.store import OrderStore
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
    observation: ThreadOrder | None = None,
) -> list[str] | None:
    """The buyer messages the follow-up points at as replies to its check-in, from ``messages``
    as the conversation recorded them, and the conversation they came from remembered; ``None``
    when the app doesn't follow this receipt up."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        order = store.load(receipt)
        if order is None:
            return None
        found = FollowUp.of(order)
        update: dict[str, object] = {}
        if conversation_id is not None and conversation_id != found.conversation_id:
            update["conversation_id"] = conversation_id
        before = found.turns("follow_up")
        kept, new = _replies(found, messages, observation)
        if kept != before or new:
            custom = found.turns("custom")
            update["replies"] = [*custom, *kept, *(ReplyTurn(message_id=m) for m in new)]
        if before and before[-1] not in kept:
            update["handled_at"] = None
        if update:
            store.save(found.model_copy(update=update).onto(order))
        return new


def _replies(
    f: FollowUp, messages: Sequence[Message], observation: ThreadOrder | None
) -> tuple[list[ReplyTurn], list[str]]:
    sent = f.message("delivered").sent_at
    if sent is None:
        return f.turns("follow_up"), []
    before_check_in = _before_check_in(f, observation)
    kept = [
        reply for reply in f.turns("follow_up") if reply.message_id not in (before_check_in or ())
    ]
    known = {reply.message_id for reply in kept}
    new = [
        m.message_id
        for m in messages
        if m.sender == "buyer"
        and m.message_id not in known
        and m.text.strip()
        and _is_reply(m, sent, observation, before_check_in)
    ]
    return kept, new


def _before_check_in(f: FollowUp, observation: ThreadOrder | None) -> set[str] | None:
    check_in = f.message("delivered").message_id
    if check_in is None or observation is None or check_in not in observation.message_ids:
        return None
    return set(observation.message_ids[: observation.message_ids.index(check_in)])


def _is_reply(
    message: Message,
    sent: datetime,
    observation: ThreadOrder | None,
    before_check_in: set[str] | None,
) -> bool:
    if before_check_in is not None:
        return message.message_id not in before_check_in
    sent_at = message.at if observation is None else observation.times.get(message.message_id)
    return sent_at is not None and sent_at >= sent - _MINUTE
