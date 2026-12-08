"""How an order's log reads on the order page's timeline (interactions, *Timeline*): who did
each thing, its title and detail, and the versions and photos it shows. The receipt's timeline
(``core/application/receipts/timeline.py``) adds the conversation. Every order has a log; a
regular order's holds only the facts ``core/orders/facts.py`` writes (ADR-0070)."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.conversations.model import FollowUpReading
from etsy_listings.core.orders.events import (
    AgentRunStep,
    AppNote,
    AttachmentSaved,
    Changed,
    Classification,
    Drafted,
    EventBody,
    FollowUpFact,
    OrderPlaced,
    RunProgress,
    StatusChanged,
    Warned,
)
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.model import CustomPart

Icon = Literal["buyer", "seller", "etsy", "app", "warning"]
EntryKind = Literal[
    "order", "buyer_message", "seller_message", "app", "agent_run", "warning", "status", "changed"
]
"""An order log line's kind, or a message either way."""


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class BuyerReading(_Frozen):
    """How a buyer message reads now in the custom order's vocabulary: the seller's last
    *Not right?*, else the reading turn's."""

    classification: Classification
    action: str | None
    """What the reading did to the order; ``None`` once the seller re-ran it."""


class MessageKind(_Frozen):
    """A kind a seller message may be tagged with, as the seller picks it."""

    kind: str
    """A message the app drafts, or ``own_words``."""
    label: str


PlacedBy = Literal["classifier", "ai", "seller"]


class SellerTag(_Frozen):
    """What the app took a seller message for, and the kinds *Not right?* offers instead."""

    kind: str
    label: str
    by: PlacedBy
    others: list[MessageKind]


class AskingCard(_Frozen):
    """*What was this message?* on the Next card: a seller message no T3 Code turn placed."""

    message_id: str
    text: str
    kinds: list[MessageKind]
    """One button each, the seller's own words last."""


class EntryPhoto(_Frozen):
    path: str
    """In the order folder, as the order's images route serves it."""
    alt: str


class TimelineEntry(_Frozen):
    id: str
    """The event's or the conversation entry's id; a message's is its ``message_id``, which
    *Not right?* names it by."""
    at: datetime
    time_known: bool = True
    kind: EntryKind
    who: str
    icon: Icon
    message: str | None = None
    """What the buyer or the seller wrote."""
    title: str | None = None
    title_link: str | None = None
    detail: str | None = None
    link: str | None = None
    """An agent run's T3 thread: *Open agent session*."""
    at_checkout: bool = False
    tag: str | None = None
    """The follow-up message a seller message is: "Shipped note", "Check-in", "Review request"."""
    versions: list[str] = []
    """Versions to show as thumbnails; none once retention deleted them."""
    photos: list[EntryPhoto] = []
    reading: BuyerReading | None = None
    reply_reading: FollowUpReading | None = None
    """How a reply to the check-in reads: only a happy one leads to a review request."""
    placed: SellerTag | None = None
    """A seller message the classifier, a T3 Code turn or the seller placed."""
    hidden: bool = False
    """Status changes show in the head and silent changes nowhere; a finished run's progress
    lines fold into its summary."""


_Draft = dict[str, object]


def timeline(
    order: CustomPart | None, log: OrderLog, *, buyer: str = "The buyer"
) -> list[TimelineEntry]:
    """Every event, oldest first, as its entry. ``order`` is the custom part, ``None`` for a
    regular order; ``buyer`` names who placed the order and left the review."""
    ended = log.ended_runs()
    deleted = order is not None and order.buyer_data_deleted_at is not None
    entries = []
    for logged in log:
        shown = _SHOWN.get(type(logged.body), _app)(logged.body)
        shown |= _who(logged.body, buyer)
        shown["hidden"] = _hidden(logged.body, ended)
        if deleted:
            shown |= {"versions": [], "photos": []}
        entries.append(
            TimelineEntry.model_validate(
                {"id": logged.event.id, "at": logged.event.at, "kind": logged.event.kind, **shown}
            )
        )
    return entries


_FACT_WHO: Final[dict[str, tuple[EntryKind, Icon]]] = {
    "ordered": ("order", "etsy"),
    "review": ("buyer_message", "buyer"),
    "review_chosen": ("seller_message", "seller"),
}
"""Who a fact was, as the order page showed it: the buyer ordered and reviewed, the seller chose
to ask early, and the app learned the rest."""


def _who(body: EventBody, buyer: str) -> _Draft:
    if isinstance(body, FollowUpFact):
        kind, icon = _FACT_WHO.get(body.fact, ("status", "app"))
        who = {"etsy": buyer, "buyer": buyer, "seller": "You"}.get(icon, "App")
        return {"kind": kind, "who": who, "icon": icon}
    if isinstance(body, OrderPlaced):
        return {"who": "Etsy", "icon": "etsy"}
    return {"who": "App", "icon": "warning" if isinstance(body, Warned) else "app"}


def _hidden(body: EventBody, ended: set[str]) -> bool:
    if isinstance(body, StatusChanged | Changed):
        return True
    return isinstance(body, RunProgress) and body.run in ended


def _text(value: object) -> str | None:
    return value if isinstance(value, str) and value else None


def _plural(count: int, one: str) -> str:
    return f"{count} {one}{'' if count == 1 else 's'}"


def _placed(body: EventBody) -> _Draft:
    assert isinstance(body, OrderPlaced)
    photos = [_plural(body.photos, "photo")] if body.photos is not None else []
    facts = [f for f in (_text(body.colour), _text(body.size), *photos) if f]
    return {"title": _text(body.title) or "Order placed", "detail": " · ".join(facts) or None}


def _agent_run(body: EventBody) -> _Draft:
    assert isinstance(body, AgentRunStep)
    spend = [f"${body.spend:.2f}"] if body.spend is not None else []
    said = [s for s in (_text(body.summary) or _text(body.error), *spend) if s]
    return {
        "title": _run_title(body),
        "detail": " · ".join(said) or None,
        "versions": body.versions,
        "link": _text(body.link),
    }


_OUTCOME_TITLES: Final = {
    "interactive": "Design session opened in T3 Code",
    "asking": "Design agent run stopped to ask a question",
}


def _run_title(run: AgentRunStep) -> str:
    if run.outcome in _OUTCOME_TITLES:
        return _OUTCOME_TITLES[run.outcome]
    if run.job == "session":
        return f"Design session in T3 Code · {_plural(len(run.versions), 'version')}"
    if run.job == "classify":
        if run.outcome == "completed":
            return "Design agent read the buyer's message"
        return "Design agent couldn't read the buyer's message"
    if run.outcome not in ("completed", "finished", ""):
        return "Design agent run failed"
    return f"Design agent run · {_plural(len(run.versions), 'version')}"


def _warned(body: EventBody) -> _Draft:
    assert isinstance(body, Warned)
    return {"title": _text(body.title), "detail": _text(body.detail)}


def _progress(body: EventBody) -> _Draft:
    assert isinstance(body, RunProgress)
    return {"title": _text(body.step), "versions": [body.version] if body.version else []}


def _drafted(body: EventBody) -> _Draft:
    assert isinstance(body, Drafted)
    return {"title": _text(body.title), "detail": _text(body.detail)}


def _attachment(body: EventBody) -> _Draft:
    assert isinstance(body, AttachmentSaved)
    photos = [EntryPhoto(path=body.photo, alt="The photo the buyer sent")]
    if body.replaced:
        photos.append(EntryPhoto(path=body.replaced, alt="The photo it replaced"))
    return {"title": _text(body.note), "photos": photos}


def _fact(body: EventBody) -> _Draft:
    assert isinstance(body, FollowUpFact)
    return {"title": body.title, "detail": body.detail}


def _note(body: EventBody) -> _Draft:
    assert isinstance(body, AppNote)
    photos = [EntryPhoto(path=image.path, alt=image.alt) for image in body.images or []]
    title = _text(body.title) or _text(body.note)
    return {"title": title, "detail": _text(body.detail), "photos": photos}


def _app(body: EventBody) -> _Draft:
    """A line no variant reads, or one the timeline hides: what its payload says."""
    said = body.model_extra or {}
    title = _text(said.get("title")) or _text(said.get("step")) or _text(said.get("note"))
    return {"title": title, "detail": _text(said.get("detail"))}


_SHOWN: Final[dict[type[EventBody], Callable[[EventBody], _Draft]]] = {
    OrderPlaced: _placed,
    AgentRunStep: _agent_run,
    Warned: _warned,
    RunProgress: _progress,
    Drafted: _drafted,
    AttachmentSaved: _attachment,
    AppNote: _note,
    FollowUpFact: _fact,
}
