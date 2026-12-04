"""What each line of an order's ``events.jsonl`` says: one typed variant per kind (ADR-0063).

``Event.body`` reads a stored line's payload as one of these, and writers build one for
``new_event``. The log is append-only, so every variant reads what earlier versions wrote:
keys they stopped writing stay optional, and a key no variant names is kept, never refused.
"""

from __future__ import annotations

from typing import ClassVar, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, ValidationError

from etsy_listings.core.config.custom_designs import BuyerMessageKind

Classification = Literal["approval", "changes", "question", "note"]
"""interactions, *Timeline*: Approval, Changes requested, Question, Note (no reply needed)."""

EventKind = Literal[
    "order", "buyer_message", "seller_message", "app", "agent_run", "warning", "status", "changed"
]
"""``changed`` is silent: it tells the order's other open pages to reload (the mockup was
nudged, or a running design run's thread was found) and the timeline never shows it."""


class EventBody(BaseModel):
    """A payload, read. ``payload()`` is what is stored: only the keys the writer set, so a line
    is written as its writer meant it."""

    model_config = ConfigDict(extra="allow", frozen=True, populate_by_name=True)

    kind: ClassVar[EventKind]

    def payload(self) -> dict[str, JsonValue]:
        dumped: dict[str, JsonValue] = self.model_dump(
            mode="json", by_alias=True, exclude_unset=True
        )
        return dumped


class OrderPlaced(EventBody):
    """interactions, *Timeline*: Order placed shows the variant, photo count and answers."""

    kind: ClassVar[EventKind] = "order"
    title: str = "Order placed"
    colour: str | None = None
    size: str | None = None
    photos: int | None = None
    answers: dict[str, str] | None = None


class BuyerMessage(EventBody):
    """A message the buyer wrote on Etsy: one the extension captured (``message_id``), or the
    note they left at checkout."""

    kind: ClassVar[EventKind] = "buyer_message"
    text: str = ""
    message_id: str | None = None
    attachments: list[str] = []
    """Etsy's image URLs for the photos the message carries."""
    at_checkout: bool = False
    classification: Classification | None = None
    """Lines that recorded their reading on the message itself carry it here."""
    action: str | None = None


class SellerMessage(EventBody):
    """A message the seller sent on Etsy, as the extension saw it go."""

    kind: ClassVar[EventKind] = "seller_message"
    text: str = ""
    message_id: str | None = None
    message: BuyerMessageKind | None = None
    """The template the panel filled; ``None`` for the seller's own words."""
    proof: int | None = None
    """``n`` of the ``proofs/<n>/`` a sent proof recorded."""
    versions: list[str] = []


class AgentRunStep(EventBody):
    """A design run on the timeline: how it ended (``interactive`` for a session the seller
    opened), the thread to open, what it said and the versions it saved."""

    kind: ClassVar[EventKind] = "agent_run"
    run: str
    job: str
    outcome: str
    thread: str | None = None
    link: str | None = None
    summary: str | None = None
    spend: float | None = None
    versions: list[str] = []
    log: list[str] | None = None
    error: str | None = None


class Warned(EventBody):
    """Something the seller should know that changed nothing on its own."""

    kind: ClassVar[EventKind] = "warning"
    title: str
    detail: str | None = None
    run: str | None = None
    unmatched: list[str] | None = None
    """Intake: answers that match none of the listing's questions."""
    items: list[JsonValue] | None = None
    """Intake: the receipt's other custom items."""
    orders: list[JsonValue] | None = None
    """Printify: other orders found under the same external id."""


class StatusChanged(EventBody):
    """``transitions`` writes one with every status change, with the trigger's own detail
    (the job, the cause, the classification …) beside ``from``, ``to`` and ``trigger``."""

    kind: ClassVar[EventKind] = "status"
    from_status: str | None = Field(default=None, alias="from")
    to: str
    trigger: str = ""


class Changed(EventBody):
    """Silent: the order's other open pages reload, and the timeline hides it. ``mockup`` when
    the seller nudged the mockup; ``run`` when a running design run's agent thread was found,
    so **Open agent session** shows while it goes."""

    kind: ClassVar[EventKind] = "changed"
    what: Literal["mockup", "run"]
    run: str | None = None
    """The design run whose thread was found (``run``)."""


class RunProgress(EventBody):
    """A line a running design run logged, or a version it saved."""

    kind: ClassVar[EventKind] = "app"
    run: str
    step: str
    version: str | None = None


class Drafted(EventBody):
    """A message the deadlines job drafted for the seller to send (``text`` is ``None`` when
    its template couldn't be filled)."""

    kind: ClassVar[EventKind] = "app"
    drafted: BuyerMessageKind
    title: str
    detail: str
    text: str | None = None


class ReplyRead(EventBody):
    """A classify run's reading of the buyer messages it names by Etsy message id."""

    kind: ClassVar[EventKind] = "app"
    classified: list[str]
    classification: Classification
    summary: str | None = None
    action: str = ""
    change_notes: str | None = None
    """A change request's notes, which its edit (or **Make it anyway**) works from."""


class ReplyReclassified(EventBody):
    """*Not right?*: the seller's reading of one buyer message, named by its event id."""

    kind: ClassVar[EventKind] = "app"
    reclassified: str
    classification: Classification
    previous: Classification | None = None
    note: str = ""
    change_notes: str | None = None


class AttachmentSaved(EventBody):
    """A photo from a buyer message, saved into the order folder; ``replaced`` is the photo it
    took over from on an order that needed a clearer one."""

    kind: ClassVar[EventKind] = "app"
    photo: str
    message: str | None = None
    """The Etsy message id the photo came with, and its URL there."""
    attachment: str | None = None
    note: str = ""
    replaced: str | None = None


class NoteImage(BaseModel):
    model_config = ConfigDict(frozen=True)

    path: str
    """In the order folder, as the order's images route serves it."""
    alt: str


class AppNote(EventBody):
    """Anything else the app did: a note, or a titled step with its detail."""

    kind: ClassVar[EventKind] = "app"
    note: str | None = None
    title: str | None = None
    detail: str | None = None
    run: str | None = None
    problems: list[str] | None = None
    override: bool = False
    """**Print anyway**: the print file went to Printify without passing its checks."""
    images: list[NoteImage] | None = None
    """What the step made, such as the upscaled design and the print file, to look at."""


class Unreadable(EventBody):
    """A line no variant reads: shown as it is, and asked nothing."""

    kind: ClassVar[EventKind] = "app"


_BY_KIND: Final[dict[str, type[EventBody]]] = {
    "order": OrderPlaced,
    "buyer_message": BuyerMessage,
    "seller_message": SellerMessage,
    "agent_run": AgentRunStep,
    "warning": Warned,
    "status": StatusChanged,
    "changed": Changed,
}
_APP_BY_KEY: Final[tuple[tuple[str, type[EventBody]], ...]] = (
    ("step", RunProgress),
    ("drafted", Drafted),
    ("classified", ReplyRead),
    ("reclassified", ReplyReclassified),
    ("photo", AttachmentSaved),
)
"""An ``app`` line is told apart by the key only its variant writes."""


def read_body(kind: str, payload: dict[str, JsonValue]) -> EventBody:
    variant = _BY_KIND.get(kind) or next(
        (cls for key, cls in _APP_BY_KEY if key in payload), AppNote
    )
    try:
        return variant.model_validate(payload)
    except ValidationError:
        return Unreadable.model_validate(payload)
