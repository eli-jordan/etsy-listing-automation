"""Buyer replies, from capture to the order moving on (design.md, *Reply*, *Revise*; technical
design, *Jobs*, *Idempotency*).

The extension captures a buyer's messages into the receipt's conversation once each, by Etsy
message id. New buyer messages on an order waiting on the buyer queue one classify run, and the
reply stays unread until it ends. A reading, the classify run's or the seller's (*Not right?*),
applies the reply transition: approval approves the latest proof, changes queue an edit while
the revision limits allow, a question waits on the seller, and a note is only logged. The
conversation is append-only, so every reading is a new entry and the latest one is how the
message reads.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal, Protocol, get_args

from pydantic import BaseModel, ConfigDict, Field, JsonValue

from etsy_listings.core.application.orders.messages import draft
from etsy_listings.core.application.orders.proofs import PROOF_KINDS, SentMessage, record_sent
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.conversations.conversation import Conversation, alike
from etsy_listings.core.conversations.model import CustomRead, Message, aware
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.errors import ConflictError, MissingError
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import Classification, Warned
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.model import CustomPart, new_event
from etsy_listings.core.orders.runs import ACTIVE, RunState, order_runs, output_text
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace


class ReplyRuns(Protocol):
    """The design runs a reply asks for: one classify run to read new buyer messages, and the
    edit a change request starts."""

    def classify(self, receipt: int, *, messages: list[str], notes: str, at: datetime) -> str:
        """Queue the classify run; its id."""
        ...

    def edit(self, receipt: int, *, notes: str, at: datetime) -> None: ...


class CapturedMessage(BaseModel):
    """One message the extension read from the buyer's Etsy conversation."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    """Etsy's message id: the key a capture is deduplicated by."""
    sender: Literal["buyer", "seller"]
    text: str
    at: datetime | None = None
    """When Etsy says it was sent; the capture's time when the page doesn't show one."""
    attachments: list[str] = Field(default_factory=list, max_length=10)
    """The images the message carries, as Etsy's image URLs: the extension downloads the ones
    the app asks for and posts them to ``/api/extension/attachments``."""


class WantedAttachment(BaseModel):
    message_id: str
    url: str


class Captured(BaseModel):
    recorded: list[str]
    """Message ids new to the order, in the order given."""
    duplicates: list[str]
    """Message ids the order already had: ignored."""
    classify_run: str | None
    history_verified: bool | None = None
    """The classify run the new buyer messages queued, if any."""
    attachments: list[WantedAttachment] = []
    """The buyer's attachments the app hasn't saved yet: the extension downloads each and
    posts it. One a download missed is asked for again at the next capture."""


def message_entry(message: CapturedMessage, at: datetime) -> Message:
    """The conversation's entry for a captured message; ``at`` is the capture's time."""
    return Message(
        message_id=message.id,
        sender=message.sender,
        text=message.text,
        attachments=[*message.attachments],
        at=aware(message.at or at),
        recorded_at=at,
    )


def capture(
    workspace: Workspace,
    receipt: int,
    messages: list[CapturedMessage],
    runs: ReplyRuns | None,
    *,
    at: datetime,
) -> Captured:
    """Record the messages the conversation lacks, in the thread's order; new buyer messages on
    an order waiting on the buyer queue one classify run that reads them together. With no
    ``runs`` the messages are only recorded: another record reads the buyer's replies.

    A new seller message that is the order's proof message, sent while the order could send a
    proof, is recorded as that proof's send, as ``/sent`` would have recorded it: a capture
    can be the first the app hears of a send, together with the buyer's reply to it."""
    store = OrderStore(workspace)
    conversations = ConversationStore(workspace)
    with store.lock(receipt):
        store.require(receipt)
        before = conversations.load(receipt)
        fresh = _fresh(messages, before)
        replies: list[CapturedMessage] = []
        for message in fresh:
            if message.sender == "buyer":
                replies.append(message)
            elif _record_as_proof(workspace, store.require(receipt), message, at=at):
                replies = []
                continue
            conversations.append(receipt, message_entry(message, at))
        order = store.require(receipt)
        run = None
        if replies and runs is not None and transitions.allows(order, "reply_classified"):
            run = _classify(receipt, replies, runs, at=at)
        missing = missing_attachments(conversations.load(receipt), OrderLog(store.events(receipt)))
        return Captured(
            recorded=[m.id for m in fresh],
            duplicates=[m.id for m in messages if before.known(m.id)],
            classify_run=run,
            attachments=[WantedAttachment(message_id=m, url=url) for m, url in missing],
        )


def missing_attachments(conversation: Conversation, log: OrderLog) -> list[tuple[str, str]]:
    """``(message id, url)`` of each attachment a buyer message carries that the order hasn't
    saved yet."""
    saved = log.saved_attachments()
    return [
        (m.message_id, url)
        for m in conversation.buyer_messages()
        for url in m.attachments
        if (m.message_id, url) not in saved
    ]


def _record_as_proof(
    workspace: Workspace, order: CustomPart, message: CapturedMessage, *, at: datetime
) -> bool:
    """Whether ``message`` was the proof's send, now recorded through ``/sent``'s path."""
    if not transitions.allows(order, "proof_sent"):
        return False
    settings = workspace.capture_settings().custom_designs
    for kind in sorted(PROOF_KINDS):
        drafted = draft(workspace, order, kind, settings)
        if drafted and alike(message.text, drafted):
            sent = SentMessage(
                receipt=order.receipt,
                message_id=message.id,
                kind=kind,
                text=message.text,
                at=message.at,
            )
            record_sent(workspace, sent, at=at)
            return True
    return False


def _fresh(messages: list[CapturedMessage], before: Conversation) -> list[CapturedMessage]:
    """The messages the conversation lacks, each once (the first time a capture names it)."""
    firsts = {m.id: m for m in reversed(messages)}
    return [m for m in messages if not before.known(m.id) and firsts[m.id] is m]


def _classify(
    receipt: int, from_buyer: list[CapturedMessage], runs: ReplyRuns, *, at: datetime
) -> str:
    """One classify run reads the new buyer messages together."""
    notes = "\n\n".join(m.text.strip() for m in from_buyer)
    return runs.classify(receipt, messages=[m.id for m in from_buyer], notes=notes, at=at)


_UNREAD: Final[frozenset[RunState]] = ACTIVE | {"blocked"}


def unread(workspace: Workspace, receipt: int) -> bool:
    """A buyer reply waits on its classify run (``blocked`` retries hourly), so nothing that
    answers for the buyer (the reply clock) may act before it is read."""
    return any(r.job == "classify" and r.state in _UNREAD for r in order_runs(workspace, receipt))


@dataclass(frozen=True)
class ClassifyEnded:
    """A classify run that ran to an end, as design runs hand it over: what it read and what
    it said."""

    run: str
    messages: list[str]
    """The Etsy ids of the buyer messages it read."""
    notes: str
    """The buyer's words it was given."""
    completed: bool
    output: JsonValue
    """What ``design finish`` said of the run: ``classification``, ``change_notes`` and
    ``summary``."""
    error: str | None


def classify_ended(
    workspace: Workspace, receipt: int, ended: ClassifyEnded, runs: ReplyRuns, *, at: datetime
) -> None:
    """The order waits on the buyer while its reply is read, so a classify run that fails
    leaves it there with a warning instead of blocking it."""
    classification = _classification(output_text(ended.output, "classification"))
    if ended.completed and classification is not None:
        reading = AgentReading(
            messages=ended.messages,
            classification=classification,
            notes=output_text(ended.output, "change_notes") or ended.notes,
            summary=output_text(ended.output, "summary"),
        )
        apply_reading(workspace, receipt, reading, runs, at=at)
        return
    detail = ended.error or "The run answered without a classification."
    warning = Warned(
        title="Couldn't read the buyer's message",
        detail=f"{detail} Read it on the timeline and act on it from the Next card.",
        run=ended.run,
    )
    OrderStore(workspace).append(receipt, new_event(warning, at))


@dataclass(frozen=True)
class AgentReading:
    """A classify run's reading of the buyer messages it names by Etsy message id."""

    messages: list[str]
    classification: Classification
    notes: str
    """What a change request's edit works from."""
    summary: str | None


@dataclass(frozen=True)
class SellerReading:
    """*Not right?*: the seller's reading of one buyer message, named by its message id."""

    message: str
    classification: Classification


@dataclass(frozen=True)
class Reading:
    """How a buyer message reads now."""

    classification: Classification
    action: str | None
    """What the reading did to the order; ``None`` for the seller's re-run, whose note is its
    own timeline line."""
    by_seller: bool


def reading_of(conversation: Conversation, message_id: str) -> Reading | None:
    """The latest custom reading of the message: the seller's last re-run, else the classify
    run's."""
    read = conversation.custom_reading(message_id)
    if read is None:
        return None
    by_seller = read.by == "seller"
    return Reading(read.value, None if by_seller else read.action or None, by_seller=by_seller)


class NotABuyerMessageError(ConflictError):
    def __init__(self, message: Message) -> None:
        super().__init__(f"message {message.message_id} is the seller's, not the buyer's")


class MessageMissingError(MissingError):
    def __init__(self, receipt: int, message: str) -> None:
        super().__init__(f"order {receipt} has no message {message!r}")


_SHOWN: Final[dict[Classification, str]] = {
    "approval": "Approval",
    "changes": "Changes requested",
    "question": "Question",
    "note": "Note, no reply needed",
}
"""interactions, *Timeline*: the classification chips."""


def apply_reading(
    workspace: Workspace,
    receipt: int,
    reading: AgentReading | SellerReading,
    runs: ReplyRuns,
    *,
    at: datetime,
) -> CustomPart:
    """The reply transition as the reading says, then what follows it (an edit run on a change
    request the revision limits allow). Once the order has moved past waiting on the reply,
    only the reading is recorded and the order stays where it is. Buyer messages are never
    rewritten: the reading is its own conversation entry, which the timeline shows under
    them."""
    store = OrderStore(workspace)
    with store.lock(receipt):
        read = (
            _read_by_seller(store, receipt, reading, runs, at=at)
            if isinstance(reading, SellerReading)
            else _agent_read(
                reading, _reply(store, receipt, reading, reading.notes, runs, at=at), at
            )
        )
        ConversationStore(workspace).append(receipt, read)
        return store.require(receipt)


def _read_by_seller(
    store: OrderStore, receipt: int, reading: SellerReading, runs: ReplyRuns, *, at: datetime
) -> CustomRead:
    conversation = ConversationStore(store.workspace).load(receipt)
    message = _buyer_message(conversation, receipt, reading.message)
    before = reading_of(conversation, message.message_id)
    notes = message.text
    moved = _reply(store, receipt, reading, notes, runs, at=at)
    return _seller_read(reading, message, before, moved, notes, at=at)


@dataclass(frozen=True)
class _Moved:
    """The reply transition's outcome: what followed it, or the status that refused it."""

    action: str | None
    refused_in: str | None


def _reply(  # noqa: PLR0913 -- the reply, its reading and the runs it may ask for
    store: OrderStore,
    receipt: int,
    reading: AgentReading | SellerReading,
    notes: str,
    runs: ReplyRuns,
    *,
    at: datetime,
) -> _Moved:
    classification = reading.classification
    settings = store.workspace.capture_settings().custom_designs
    try:
        order = transitions.reply_classified(
            store, receipt, classification=classification, at=at, settings=settings
        )
    except transitions.TransitionRefusedError:
        return _Moved(None, store.require(receipt).status.replace("_", " "))
    return _Moved(_follow_up(order, classification, notes, runs, settings, at=at), None)


def _follow_up(  # noqa: PLR0913 -- the order, its reading and the runs it may ask for
    order: CustomPart,
    classification: Classification,
    notes: str,
    runs: ReplyRuns,
    settings: CustomDesignsSettings,
    *,
    at: datetime,
) -> str:
    """What a reply the transition table applied does next, as the timeline says it: a change
    request the revision limits allow queues the edit run (design.md, *Revise*)."""
    if classification == "changes" and order.status == "changes_requested":
        runs.edit(order.receipt, notes=notes, at=at)
        left = transitions.revisions(order, settings)
        free = left.free
        cost = f"of {free} free" if left.next_is_free else f"past the {free} free, at no extra cost"
        return f"Revision {left.next} {cost}: the design agent edits it"
    return {
        "approval": "Approved: the proof the buyer last saw goes to print",
        "changes": "An extra revision: waiting on you to reply with the price or make it",
        "question": "Waiting on your answer on Etsy",
        "note": "Logged; no reply needed",
    }[classification]


def _agent_read(reading: AgentReading, moved: _Moved, at: datetime) -> CustomRead:
    return CustomRead(
        at=at,
        recorded_at=at,
        messages=reading.messages,
        by="ai",
        value=reading.classification,
        summary=reading.summary,
        action=moved.action or f"Nothing changed: the order is {moved.refused_in}",
        change_notes=reading.notes if reading.classification == "changes" else None,
    )


def _seller_read(  # noqa: PLR0913 -- the reading, its message, how it read and what it did
    reading: SellerReading,
    message: Message,
    before: Reading | None,
    moved: _Moved,
    notes: str,
    *,
    at: datetime,
) -> CustomRead:
    shown = _SHOWN[reading.classification]
    note = (
        f"Re-run as {shown}."
        if moved.refused_in is None
        else f"Marked as {shown}. Nothing changed: the order is {moved.refused_in}."
    )
    return CustomRead(
        at=at,
        recorded_at=at,
        messages=[message.message_id],
        by="seller",
        value=reading.classification,
        previous=before.classification if before else None,
        note=note,
        change_notes=notes if reading.classification == "changes" else None,
    )


def _buyer_message(conversation: Conversation, receipt: int, message_id: str) -> Message:
    found = conversation.message(message_id)
    if found is None:
        raise MessageMissingError(receipt, message_id)
    if found.sender != "buyer":
        raise NotABuyerMessageError(found)
    return found


@dataclass(frozen=True)
class LatestReply:
    message: Message
    reading: Reading | None
    """``None`` while the classify run reads it."""
    answered: bool
    """The seller wrote after it."""


def latest_reply(conversation: Conversation) -> LatestReply | None:
    """The buyer's latest message and how it reads now."""
    message = conversation.latest_buyer_message()
    if message is None:
        return None
    reading = reading_of(conversation, message.message_id)
    return LatestReply(message, reading, answered=not conversation.buyer_spoke_last())


def change_notes(conversation: Conversation) -> str:
    """The notes the latest change request's edit works from: what its reading kept, or, on a
    reading that kept none, the buyer's own words."""
    readings = conversation.custom_readings()
    latest = readings[-1] if readings else None
    if latest is None or latest.value != "changes":
        return ""
    if latest.change_notes is not None:
        return latest.change_notes
    read = [m.text for m in conversation.buyer_messages() if m.message_id in latest.messages]
    return "\n\n".join(read).strip()


def change_request(conversation: Conversation) -> str:
    """The buyer's latest message that reads as a change request."""
    asked = [
        m
        for m in conversation.buyer_messages()
        if (r := reading_of(conversation, m.message_id)) and r.classification == "changes"
    ]
    return asked[-1].text if asked else ""


def _classification(value: str | None) -> Classification | None:
    return next((c for c in get_args(Classification) if c == value), None)
