"""A custom order and its events (technical design, *Orders › Model*; ADR-0063).

``Order`` is the snapshot in ``order.json``; ``Event`` is one line of
``events.jsonl``. Only ``transitions`` changes ``status``.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Final, Literal, get_args, overload

from pydantic import BaseModel, ConfigDict, Field, JsonValue

from etsy_listings.core.config.template_positions import BoxPosition, PlacementPositions
from etsy_listings.core.orders.events import EventBody, EventKind, read_body

SCHEMA = 1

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


class Tracking(_Frozen):
    """A tracking number pushed to Etsy, recorded so it is pushed once (*Idempotency*)."""

    number: str
    carrier: str
    at: datetime | None = None
    """When it was pushed; the order closes on its own 60 days after the last push when no
    delivery is reported (``retention.CLOSE_UNREPORTED_AFTER``)."""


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


class Order(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    schema_version: int = Field(SCHEMA, alias="schema")
    receipt: int
    listing: str
    ordered_at: datetime
    buyer_first_name: str | None = None
    variant: Variant
    quantity: int = Field(1, ge=1)
    """Shirts of this design the buyer paid for: the custom listing sells more than one."""
    ship_by: datetime | None = None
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
    printify_order_id: str | None = None
    printify_order_label: str | None = None
    """Printify's own number for the order (``app_order_id``, ``28877318.6``): what its order
    list shows and searches by."""
    printify_create_started: datetime | None = None
    """When the app asked Printify to create the order. Set before the call, so a run after a
    timeout or a crash looks the order up by external id before creating it (*Idempotency*)."""
    printify_cancel_needed: bool = False
    """Cancelled on Etsy while Printify may hold its order on hold; fulfilment cancels it
    there (plan PR 17)."""
    tracking: list[Tracking] = []
    deadlines: Deadlines | None = None
    blocked_reason: BlockedReason | None = None
    buyer_data_deleted_at: datetime | None = None
    """When the retention job deleted the buyer's photo, the versions and the proofs, and the
    order's Printify product, 90 days after delivery (ADR-0063)."""

    def version(self, version_id: str) -> Version | None:
        return next((v for v in self.versions if v.id == version_id), None)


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
