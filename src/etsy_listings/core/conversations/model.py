"""What each line of ``.state/conversations/<receipt>.jsonl`` says: one typed entry a line, each
carrying the schema it was written in (ADR-0069)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.config.follow_ups import FollowUpKind

SCHEMA = 1

CustomReading = Literal["approval", "changes", "question", "note"]
"""How a reply to a custom order's proof reads (interactions, *Timeline*): Approval, Changes
requested, Question, Note (no reply needed)."""

FollowUpReading = Literal["happy", "unhappy", "question", "unclear"]
"""How a reply to the delivered check-in reads. Only ``happy`` leads to a review request."""

Vocabulary = Literal["custom", "follow_up"]
"""Which record read the reply: the custom order before it ships, the follow-up after."""

Sender = Literal["buyer", "seller"]
ReadBy = Literal["ai", "seller"]
SentHow = Literal["extension", "marked", "recognised", "ai", "seller"]
"""How the app learned of a send: the extension saw the seller press Send and the panel's kind
held, the seller marked it sent by hand, the classifier gave the message its kind from its
words (``receipts.sent``), a T3 Code turn named it, or the seller said what it was."""

SentKind = BuyerMessageKind | FollowUpKind
"""The message the app drafted: a custom order's, or a follow-up any order gets."""

CHECKOUT_NOTE: Final = "checkout"
"""The ``message_id`` of the note the buyer left at checkout, which has no Etsy message id."""


def new_entry_id() -> str:
    return uuid.uuid4().hex


def aware(at: datetime) -> datetime:
    """Etsy's times may come without a zone; they are UTC."""
    return at.replace(tzinfo=UTC) if at.tzinfo is None else at


class _Entry(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    schema_version: int = Field(SCHEMA, alias="schema")
    id: str = Field(default_factory=new_entry_id)
    at: datetime
    """When it happened: Etsy's send time for a message, else when the app learned of it."""
    recorded_at: datetime
    """When the app wrote it, which orders the entry against the order log's lines."""


class Message(_Entry):
    """One Etsy message, either way, recorded once by its id."""

    type: Literal["message"] = "message"
    message_id: str = Field(min_length=1)
    """Etsy's id for the message, or :data:`CHECKOUT_NOTE`."""
    sender: Sender
    text: str
    attachments: list[str] = []
    """Etsy's image URLs for the photos the message carries."""
    at_checkout: bool = False
    sent: str | None = None
    """The :class:`Sent` entry this message is, when the send was recorded by hand before the
    extension read the message on Etsy."""


class Sent(_Entry):
    """A send the app recorded: the message it drafted, and how it learned it went."""

    type: Literal["sent"] = "sent"
    kind: SentKind | None
    """``None`` for the seller's own words."""
    message_id: str | None = None
    """Etsy's id for the message, when the extension saw it go."""
    text: str | None = None
    """The message as drafted, for a send marked by hand; Etsy's words are its message's."""
    how: SentHow
    proof: int | None = None
    """``n`` of the ``.state/orders/<receipt>/proofs/<n>/`` a sent proof recorded."""
    versions: list[str] = []
    """The custom order's versions the message carried."""
    replaces: str | None = None
    """The send this one corrects: the seller re-tagged the message (*Not right?*)."""


class _Read(_Entry):
    type: Literal["reading"] = "reading"
    messages: list[str] = Field(min_length=1)
    """The ``message_id`` of each buyer message it reads, together."""
    by: ReadBy
    note: str | None = None
    """The reader's few words on why it reads so, or the seller's re-run line."""


class CustomRead(_Read):
    """A custom order's reading: a reading turn's, or the seller's *Not right?*."""

    vocabulary: Literal["custom"] = "custom"
    value: CustomReading
    action: str | None = None
    """What the reading did to the order, as the timeline says it."""
    summary: str | None = None
    change_notes: str | None = None
    """A change request's notes, which its edit (or **Make it anyway**) works from."""
    previous: CustomReading | None = None
    """How the message read before the seller's re-run."""


class FollowUpRead(_Read):
    """A follow-up's reading of a reply to the check-in: the T3 Code turn's, or the seller's."""

    vocabulary: Literal["follow_up"] = "follow_up"
    value: FollowUpReading


Read = Annotated[CustomRead | FollowUpRead, Field(discriminator="vocabulary")]


class Redacted(_Entry):
    """The retention job emptied every entry's words before this line (ADR-0063)."""

    type: Literal["redacted"] = "redacted"


class ThreadOrder(_Entry):
    """The message order observed on Etsy and the dates Etsy exposed."""

    type: Literal["thread_order"] = "thread_order"
    conversation_id: int | None = None
    message_ids: list[str]
    times: dict[str, datetime | None]
    verified: bool = False


Entry = Annotated[Message | Sent | Read | Redacted | ThreadOrder, Field(discriminator="type")]

ENTRY: Final[TypeAdapter[Entry]] = TypeAdapter(Entry)
