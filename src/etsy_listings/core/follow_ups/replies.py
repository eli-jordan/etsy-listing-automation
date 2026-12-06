"""A follow-up's replies to the check-in as the app reads them: each message the follow-up points
at, with its words and time from the conversation, how it reads there, and the follow-up's own
reading turns."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from etsy_listings.core.conversations.conversation import Conversation
from etsy_listings.core.conversations.model import FollowUpReading, ReadBy
from etsy_listings.core.follow_ups.model import FollowUp, ReplyTurn


@dataclass(frozen=True)
class Reply:
    message_id: str
    text: str
    at: datetime
    reading: FollowUpReading | None
    read_by: ReadBy | None
    note: str | None
    """The reader's few words on why it reads so."""
    read_attempts: int
    read_error: str | None
    sent_at: datetime | None
    """When the reply went to a T3 Code thread to be read."""


def replies(f: FollowUp, conversation: Conversation) -> list[Reply]:
    """Oldest first; a pointer whose message the conversation lacks is left out."""
    found = [r for turn in f.replies if (r := _reply(turn, conversation)) is not None]
    if conversation.thread_order is None:
        return found
    by_id = {reply.message_id: reply for reply in found}
    return [
        by_id[message.message_id]
        for message in conversation.messages()
        if message.message_id in by_id
    ]


def _reply(turn: ReplyTurn, conversation: Conversation) -> Reply | None:
    message = conversation.message(turn.message_id)
    if message is None:
        return None
    read = conversation.follow_up_reading(turn.message_id)
    return Reply(
        message_id=turn.message_id,
        text=message.text,
        at=message.at,
        reading=read.value if read else None,
        read_by=read.by if read else None,
        note=read.note if read else None,
        read_attempts=turn.read_attempts,
        read_error=turn.read_error,
        sent_at=turn.sent_at,
    )
