"""One Etsy order's follow-ups: what the app knows of its shipping, delivery, the buyer's reply
and review, and which of the three messages went out (order follow-ups spec, *Model*).

``FollowUp`` is how the follow-ups read an order (ADR-0070): its shared fields and its
``follow_up`` part, which ``FollowUpStore`` reads from and writes to ``orders/<receipt>/
order.json``. Its parts' models are the order's (``core/orders/model.py``). The buyer's replies
and the messages' words are the receipt's conversation's (``core/conversations``), which the
follow-up points into by Etsy message id.
"""

from __future__ import annotations

from collections.abc import Callable

from pydantic import ConfigDict, Field

from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.conversations.model import FollowUpReading
from etsy_listings.core.orders.model import (
    FollowUpPart,
    Item,
    Parcel,
    ReadingThread,
    ReceiptFields,
    ReplyTurn,
    Review,
    SentOrSkipped,
    SkipReason,
)

SCHEMA = 2

Reading = FollowUpReading

__all__ = [
    "SCHEMA",
    "FollowUp",
    "Item",
    "Parcel",
    "Reading",
    "ReadingThread",
    "ReplyTurn",
    "Review",
    "SentOrSkipped",
    "SkipReason",
]


class FollowUp(ReceiptFields, FollowUpPart):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    schema_version: int = Field(SCHEMA, alias="schema")

    def message(self, kind: FollowUpKind) -> SentOrSkipped:
        return self.messages.get(kind) or SentOrSkipped()

    def with_message(self, kind: FollowUpKind, state: SentOrSkipped) -> FollowUp:
        return self.model_copy(update={"messages": {**self.messages, kind: state}})

    def with_turn(self, message_id: str, change: Callable[[ReplyTurn], ReplyTurn]) -> FollowUp:
        replies = [change(r) if r.message_id == message_id else r for r in self.replies]
        return self.model_copy(update={"replies": replies})

    @property
    def transaction_ids(self) -> frozenset[int]:
        return frozenset(item.transaction_id for item in self.items)
