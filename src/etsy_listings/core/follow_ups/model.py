"""One Etsy order's follow-ups: what the app knows of its shipping, delivery, the buyer's reply
and review, and which of the three messages went out (order follow-ups spec, *Model*).

``FollowUp`` is the snapshot in ``follow-ups/<receipt>.json``. The buyer's replies and the
messages' words are the receipt's conversation's (``core/conversations``), which the follow-up
points into by Etsy message id.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from html import unescape
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.conversations.model import FollowUpReading

SCHEMA = 2

Reading = FollowUpReading

SkipReason = Literal["seller", "late"]
"""Why a message was never sent: the seller skipped it, or the app learned of the shipment or
delivery too late for it to make sense (``SHIPPED_TOO_LATE``, ``DELIVERED_TOO_LATE``)."""


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Item(_Frozen):
    transaction_id: int
    listing_id: int | None = None
    listing: str | None = None
    """The workspace listing deployed as ``listing_id``, for the order's picture."""
    title: str = ""
    """Etsy sends this title HTML-escaped."""
    variant: str | None = None
    """The buyer's choices, as Etsy formats them: "Crimson · M"."""
    quantity: int = 1

    @property
    def display_title(self) -> str:
        return unescape(self.title)


class Parcel(_Frozen):
    number: str
    carrier: str = ""
    url: str | None = None
    """The carrier's tracking page, from Printify, else built from the carrier's name."""


class SentOrSkipped(_Frozen):
    sent_at: datetime | None = None
    message_id: str | None = None
    """Etsy's id for the sent message, when the extension saw it go; its words are the
    conversation's."""
    skipped: SkipReason | None = None

    @property
    def settled(self) -> bool:
        return self.sent_at is not None or self.skipped is not None


class ReplyTurn(_Frozen):
    """A buyer message after the check-in went out, by its id in the conversation, and the
    T3 Code turns sent to read it."""

    message_id: str
    read_attempts: int = 0
    read_error: str | None = None
    sent_at: datetime | None = None
    """When the reply went to a T3 Code thread to be read; the agent records its reading."""


class ReadingThread(_Frozen):
    """The T3 Code thread a regular order's replies are read in. A custom order's are read
    in its own design thread."""

    thread_id: str
    link: str | None = None


class Review(_Frozen):
    rating: int = Field(ge=1, le=5)
    text: str | None = None
    at: datetime


class FollowUp(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    schema_version: int = Field(SCHEMA, alias="schema")
    receipt: int
    ordered_at: datetime
    buyer_first_name: str | None = None
    buyer_user_id: int | None = None
    items: list[Item] = []
    ship_by: datetime | None = None
    """Etsy's expected ship date: the earliest of the receipt's items."""
    conversation_id: int | None = None
    """The buyer's Etsy conversation, once the extension has read it: a phone opens it in the
    Sell on Etsy app."""
    shipped_at: datetime | None = None
    printify_approval_url: str | None = None
    parcels: list[Parcel] = []
    delivered_at: datetime | None = None
    cancelled_at: datetime | None = None
    messages: dict[FollowUpKind, SentOrSkipped] = {}
    replies: list[ReplyTurn] = []
    review: Review | None = None
    review_request_queued_at: datetime | None = None
    thread: ReadingThread | None = None
    handled_at: datetime | None = None
    """When the seller marked a reply that needed them as dealt with. Kept for orders marked
    before a reply that isn't happy closed the order by itself."""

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
