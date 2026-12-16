"""An order and its events (technical design, *Orders › Model*; ADR-0063, ADR-0070).

``Order`` is the snapshot in ``order.json``, one per paid receipt: what every order has at
the top level, the follow-up's state in ``follow_up`` and, for a custom order, the design
state in ``custom`` (``CustomPart``). ``Event`` is one line of ``events.jsonl``. Only
``transitions`` changes the custom part's ``status``.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable, Iterable
from datetime import datetime
from html import unescape
from typing import Final, Literal, Self, get_args, overload

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    SerializationInfo,
    field_serializer,
    model_validator,
)

from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.config.template_positions import BoxPosition, PlacementPositions
from etsy_listings.core.orders.events import EventBody, EventKind, read_body

SCHEMA = 2
"""Schema 1 was a custom order alone, rewritten by a retired migration (ADR-0070, ADR-0073)."""

Status = Literal[
    "paid",
    "photo_check",
    "needs_photo",
    "generating",
    "awaiting_review",
    "proof_ready",
    "proof_sent",
    "changes_requested",
    "question",
    "awaiting_seller",
    "extra_revision_requested",
    "silent",
    "reminder_sent",
    "approved",
    "finishing",
    "on_hold_in_printify",
    "in_production",
    "shipped",
    "closed",
    "cancelled",
    "blocked",
]
"""design.md, *Order states*. The seller sees the shorter list ``presentation`` maps these to."""

STATUSES: Final[tuple[Status, ...]] = get_args(Status)

VersionRole = Literal["candidate", "sent", "approved"]

BlockCause = Literal["t3_not_running", "provider", "run_failed", "print_file", "printify"]
"""Why an order is blocked: T3 Code isn't running, no provider can run the model (credits
or auth), a design run failed or passed its time limit (plan PR 8), the print file failed
a step (plan PR 16), or Printify refused the upload or the order (plan PR 17)."""


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Variant(_Frozen):
    colour: str
    size: str


class Version(_Frozen):
    """A design the agent added to the order: ``versions/<id>.png``."""

    id: str
    model: str
    made_at: datetime
    verdict: str | None = None
    warning: str | None = None
    """A check the version failed after the agent's retries; passed checks are never stored."""
    role: VersionRole = "candidate"


class OrderMockup(_Frozen):
    """This order's own mockup; ``None`` on the order uses the listing's ``proof_mockup``."""

    template: str = Field(min_length=1)
    position: BoxPosition | PlacementPositions | None = None


class ProofSent(_Frozen):
    at: datetime
    version: str


class Deadlines(_Frozen):
    """The reply clock a sent proof starts (P5): the reminder is drafted at ``reminder`` and
    the latest proof counts as approved at ``print_anyway``."""

    reminder: datetime
    print_anyway: datetime


class BlockedReason(_Frozen):
    cause: BlockCause
    detail: str
    resume: Status
    """The status the order was in when it was blocked; a retry returns it there."""
    problems: list[str] = []
    """``print_file`` only: the print checks the file failed, which **Print anyway** names
    before it sends the file to Printify as it is."""


class CustomPart(BaseModel):
    """A custom order's design state (ADR-0063), the ``custom`` part of its ``Order``.

    ``receipt`` is the order's, filled in when the order is read and not written twice. The
    buyer, dates, parcels and Printify's order are the order's own fields (plan P2)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    receipt: int
    listing: str
    variant: Variant
    quantity: int = Field(1, ge=1)
    """Shirts of this design the buyer paid for: the custom listing sells more than one."""
    answers: dict[str, str] = {}
    """Question id → the buyer's text, or a photo's path inside the order folder."""
    status: Status = "paid"
    versions: list[Version] = []
    current_version: str | None = None
    """The version the order page shows and the next proof uses."""
    mockup: OrderMockup | None = None
    revisions_used: int = 0
    """Revised proofs sent, counted against ``custom_designs.free_revisions``."""
    proofs_sent: list[ProofSent] = []
    photo_problem: str | None = None
    """The photo check's sentence when it failed; the photo request quotes it."""
    printify_create_started: datetime | None = None
    """When the app asked Printify to create the order. Set before the call, so a run after a
    timeout or a crash looks the order up by external id before creating it (*Idempotency*)."""
    printify_cancel_needed: bool = False
    """Cancelled on Etsy while Printify may hold its order on hold; fulfilment cancels it
    there (plan PR 17)."""
    deadlines: Deadlines | None = None
    blocked_reason: BlockedReason | None = None
    buyer_data_deleted_at: datetime | None = None
    """When the retention job deleted the buyer's photo, the versions and the proofs, and the
    order's Printify product, 90 days after delivery (ADR-0063)."""

    def version(self, version_id: str) -> Version | None:
        return next((v for v in self.versions if v.id == version_id), None)


SkipReason = Literal["seller", "late"]
"""Why a follow-up message was never sent: the seller skipped it, or the app learned of the
shipment or delivery too late for it to make sense (``SHIPPED_TOO_LATE``,
``DELIVERED_TOO_LATE``)."""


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
    pushed_at: datetime | None = None
    """When the app posted this number to Etsy (or found it there after a post it never
    recorded), so it is posted once (*Idempotency*); ``None`` for a parcel Etsy reported
    itself. A shipped custom order closes on its own 60 days after the last push when no
    delivery is reported (``retention.CLOSE_UNREPORTED_AFTER``)."""


class SentOrSkipped(_Frozen):
    sent_at: datetime | None = None
    message_id: str | None = None
    """Etsy's id for the sent message, when the extension saw it go; its words are the
    conversation's."""
    skipped: SkipReason | None = None

    @property
    def settled(self) -> bool:
        return self.sent_at is not None or self.skipped is not None


ReadingVocabulary = Literal["custom", "follow_up", "sent"]
"""Which words a message is read in (ADR-0069, ADR-0070): a buyer reply in a custom order's
before it ships (approval, changes, question, note) or the follow-up's after (happy, unhappy,
question, unclear); a seller message the classifier couldn't place, in the kinds it could be."""


MAX_READ_ATTEMPTS: Final = 3
"""Turns sent to read one message before it waits on the seller, in any vocabulary."""


class ReplyTurn(_Frozen):
    """A message the app reads, by its id in the conversation, and the T3 Code turns sent to
    read it (ADR-0070): a reply to a custom order's proof or to the follow-up's check-in, or a
    seller message the classifier couldn't place."""

    message_id: str
    vocabulary: ReadingVocabulary = "follow_up"
    read_attempts: int = 0
    read_error: str | None = None
    sent_at: datetime | None = None
    """When the reply went to a T3 Code thread to be read; the agent records its reading."""
    kinds: list[str] = []
    """A seller message's: the kinds it could be when it was sent, then the seller's own
    words, which the turn and the seller choose from."""


class Review(_Frozen):
    rating: int = Field(ge=1, le=5)
    text: str | None = None
    at: datetime


class FollowUpPart(_Frozen):
    """The follow-ups' own state on an order (order follow-ups spec, *Model*): each message
    sent or skipped and the review. The replies it reads are the order's (``replies``)."""

    messages: dict[FollowUpKind, SentOrSkipped] = {}
    review: Review | None = None
    review_request_queued_at: datetime | None = None
    handled_at: datetime | None = None
    """When the seller marked a reply that needed them as dealt with. Kept for orders marked
    before a reply that isn't happy closed the order by itself."""


class PrintifyShip(_Frozen):
    """What Printify last said of an order not yet shipped."""

    status: str | None
    """Printify's status; ``None`` when it has no order for the receipt."""
    ships_at: datetime | None = None
    """When it expects to ship the last item; ``None`` while an item has no estimate."""


class ShipByChange(_Frozen):
    """Etsy's ship-by date moved, which it allows once per order."""

    original: datetime
    to: datetime
    at: datetime


class ReceiptFields(BaseModel):
    """What every order has, whatever it sold: the order's own fields, which the follow-ups
    read too (``core/follow_ups/model.py`` ``FollowUp``)."""

    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    receipt: int
    ordered_at: datetime
    buyer_first_name: str | None = None
    """The buyer's Etsy account name once :attr:`buyer_name_looked_up`; the ship-to name until
    then, or when the account has none."""
    buyer_user_id: int | None = None
    buyer_name_looked_up: bool = False
    buyer_name: str | None = None
    """The buyer's whole name on their Etsy account, once looked up."""
    recipient_name: str | None = None
    """The name on the shipping address."""
    is_gift: bool | None = None
    """The buyer marked the order as a gift; ``None`` on an order taken in before this was read."""
    items: list[Item] = []
    ship_by: datetime | None = None
    """Etsy's expected ship date: the earliest of the receipt's items."""
    ship_by_change: ShipByChange | None = None
    ship_by_dismissed: datetime | None = None
    """The ship-by date the seller dismissed the late warning for; a later one warns again."""
    printify_ship: PrintifyShip | None = None
    """``None`` until the Printify sync has asked about the order."""
    conversation_id: int | None = None
    """The buyer's Etsy conversation, once the extension has read it: a phone opens it in the
    Sell on Etsy app."""
    shipped_at: datetime | None = None
    printify_approval_url: str | None = None
    printify_order_id: str | None = None
    printify_order_label: str | None = None
    """Printify's own number for the order (``app_order_id``, ``28877318.6``): what its order
    list shows and searches by."""
    parcels: list[Parcel] = []
    delivered_at: datetime | None = None
    cancelled_at: datetime | None = None
    replies: list[ReplyTurn] = []
    """The messages being read, in every vocabulary, in the order they came. Changed only
    through :meth:`with_turns_added`, :meth:`with_turns_replaced` and :meth:`with_turn`."""

    @property
    def due_to_ship(self) -> datetime | None:
        """The ship-by date that holds now: the one the seller moved it to while Etsy's API
        still answers with the original."""
        change = self.ship_by_change
        if change is None or (self.ship_by is not None and self.ship_by > change.original):
            return self.ship_by
        return change.to

    @property
    def for_someone_else(self) -> bool:
        """A gift, or an address under another name than the buyer's account. "Kat" buying for
        "Katherine Price" is one person."""
        if self.is_gift:
            return True
        if not self.buyer_name_looked_up or not self.buyer_first_name or not self.recipient_name:
            return False
        buyer = self.buyer_first_name.casefold()
        recipient = self.recipient_name.split()[0].casefold()
        return not (buyer.startswith(recipient) or recipient.startswith(buyer))

    def turns(self, vocabulary: ReadingVocabulary) -> list[ReplyTurn]:
        return [turn for turn in self.replies if turn.vocabulary == vocabulary]

    def with_turns_added(self, turns: Iterable[ReplyTurn]) -> Self:
        """Each turn for a message no turn reads yet, after the turns there are."""
        known = {turn.message_id for turn in self.replies}
        added: list[ReplyTurn] = []
        for turn in turns:
            if turn.message_id not in known:
                known.add(turn.message_id)
                added.append(turn)
        return self.model_copy(update={"replies": [*self.replies, *added]})

    def with_turns_replaced(self, vocabulary: ReadingVocabulary, turns: list[ReplyTurn]) -> Self:
        """``vocabulary``'s turns become ``turns``: a turn kept stays where it was, a new one
        goes last, and every other vocabulary's turns stay as they are."""
        if any(turn.vocabulary != vocabulary for turn in turns):
            raise ValueError(f"every turn replacing the {vocabulary} turns must be one")
        wanted = {turn.message_id: turn for turn in turns}
        kept = [_kept(turn, vocabulary, wanted) for turn in self.replies]
        had = {turn.message_id for turn in self.turns(vocabulary)}
        new = [turn for turn in wanted.values() if turn.message_id not in had]
        return self.model_copy(update={"replies": [*filter(None, kept), *new]})

    def with_turn(self, message_id: str, change: Callable[[ReplyTurn], ReplyTurn]) -> Self:
        replies = [change(r) if r.message_id == message_id else r for r in self.replies]
        return self.model_copy(update={"replies": replies})


def _kept(
    turn: ReplyTurn, vocabulary: ReadingVocabulary, wanted: dict[str, ReplyTurn]
) -> ReplyTurn | None:
    if turn.vocabulary != vocabulary:
        return turn
    return wanted.get(turn.message_id)


class Order(ReceiptFields):
    """One paid receipt's record (ADR-0070). The one intake writes every order with its
    ``follow_up`` part; ``custom`` is ``None`` for an order with no custom listing on it."""

    schema_version: int = Field(SCHEMA, alias="schema")
    follow_up: FollowUpPart = FollowUpPart()
    custom: CustomPart | None = None

    @model_validator(mode="before")
    @classmethod
    def _custom_receipt(cls, data: object) -> object:
        """The custom part is written without the receipt and read with it. A ``null``
        follow-up part, as PR 3's builds wrote for a custom order not yet shipped, reads empty."""
        if not isinstance(data, dict):
            return data
        if "follow_up" in data and data["follow_up"] is None:
            data = {k: v for k, v in data.items() if k != "follow_up"}
        data = _turns_lifted(data)
        if isinstance(custom := data.get("custom"), dict):
            return {**data, "custom": {"receipt": data.get("receipt"), **custom}}
        return data

    @field_serializer("custom")
    def _custom_without_receipt(
        self, custom: CustomPart | None, info: SerializationInfo
    ) -> dict[str, object] | None:
        if custom is None:
            return None
        return custom.model_dump(mode=info.mode, by_alias=info.by_alias, exclude={"receipt"})


def _turns_lifted(data: dict[str, object]) -> dict[str, object]:
    """PR 3-5 kept the reply turns and the reading thread in the follow-up part: the turns are
    the order's now, and the thread is the order's one thread (ADR-0070)."""
    part = data.get("follow_up")
    if not isinstance(part, dict) or not {"replies", "thread"} & part.keys():
        return data
    kept = {k: v for k, v in part.items() if k not in ("replies", "thread")}
    return {"replies": part.get("replies") or [], **data, "follow_up": kept}


class Event(_Frozen):
    """One line of ``events.jsonl``, stored as written; :attr:`body` reads its payload as the
    kind's typed variant (``events``)."""

    id: str
    at: datetime
    kind: EventKind
    payload: dict[str, JsonValue] = {}

    @property
    def body(self) -> EventBody:
        return read_body(self.kind, self.payload)


@overload
def new_event(body: EventBody, at: datetime) -> Event: ...
@overload
def new_event(body: EventKind, at: datetime, **payload: JsonValue) -> Event: ...
def new_event(body: EventBody | EventKind, at: datetime, **payload: JsonValue) -> Event:
    """A new line from its typed variant. A bare kind and payload write the payload as given:
    how tests and seeders write the shapes earlier versions left in the log."""
    if isinstance(body, EventBody):
        return Event(id=uuid.uuid4().hex, at=at, kind=body.kind, payload=body.payload())
    return Event(id=uuid.uuid4().hex, at=at, kind=body, payload=payload)
