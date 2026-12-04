"""How an order's log reads on the order page's timeline (interactions, *Timeline*): who said
or did each thing, its title and detail, the versions and photos it shows, and how a buyer
message reads now. The page only lays the entries out."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.orders.events import (
    AgentRunStep,
    AppNote,
    AttachmentSaved,
    BuyerMessage,
    Changed,
    Classification,
    Drafted,
    EventBody,
    EventKind,
    OrderPlaced,
    ReplyRead,
    ReplyReclassified,
    RunProgress,
    SellerMessage,
    StatusChanged,
    Warned,
)
from etsy_listings.core.orders.log import Logged, OrderLog
from etsy_listings.core.orders.model import Order

Icon = Literal["buyer", "seller", "etsy", "app", "warning"]


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class BuyerReading(_Frozen):
    """How a buyer message reads now: the seller's last *Not right?*, else the classify run's
    reading."""

    classification: Classification
    action: str | None
    """What the reading did to the order; ``None`` once the seller re-ran it."""


class EntryPhoto(_Frozen):
    path: str
    """In the order folder, as the order's images route serves it."""
    alt: str


class TimelineEntry(_Frozen):
    id: str
    """The event's id: *Not right?* names a buyer message by it."""
    at: datetime
    kind: EventKind
    who: str
    icon: Icon
    message: str | None = None
    """What the buyer or the seller wrote."""
    title: str | None = None
    detail: str | None = None
    link: str | None = None
    """An agent run's T3 thread: *Open agent session*."""
    at_checkout: bool = False
    versions: list[str] = []
    """Versions to show as thumbnails; none once retention deleted them."""
    photos: list[EntryPhoto] = []
    reading: BuyerReading | None = None
    hidden: bool = False
    """Status changes show in the head and silent changes nowhere; a finished run's progress
    lines fold into its summary, and a classify run's reading shows under the message."""


_Draft = dict[str, object]


def timeline(order: Order, log: OrderLog) -> list[TimelineEntry]:
    """Every event, oldest first, as its entry."""
    ended = log.ended_runs()
    buyer = order.buyer_first_name or "The buyer"
    entries = []
    for logged in log:
        shown = _SHOWN.get(type(logged.body), _app)(logged.body)
        shown |= _who(logged.body, buyer)
        if isinstance(logged.body, BuyerMessage):
            shown["reading"] = _reading(log, Logged(logged.event, logged.body))
        shown["hidden"] = _hidden(logged.body, ended)
        if order.buyer_data_deleted_at is not None:
            shown |= {"versions": [], "photos": []}
        entries.append(
            TimelineEntry.model_validate(
                {"id": logged.event.id, "at": logged.event.at, "kind": logged.event.kind, **shown}
            )
        )
    return entries


def _who(body: EventBody, buyer: str) -> _Draft:
    if isinstance(body, BuyerMessage):
        return {"who": buyer, "icon": "buyer"}
    if isinstance(body, SellerMessage):
        return {"who": "You", "icon": "seller"}
    if isinstance(body, OrderPlaced):
        return {"who": "Etsy", "icon": "etsy"}
    return {"who": "App", "icon": "warning" if isinstance(body, Warned) else "app"}


def _reading(log: OrderLog, message: Logged[BuyerMessage]) -> BuyerReading | None:
    reading = log.reading(message)
    if reading is None:
        return None
    return BuyerReading(classification=reading.classification, action=reading.action)


def _hidden(body: EventBody, ended: set[str]) -> bool:
    if isinstance(body, StatusChanged | Changed | ReplyRead):
        return True
    return isinstance(body, RunProgress) and body.run in ended


def _text(value: object) -> str | None:
    return value if isinstance(value, str) and value else None


def _plural(count: int, one: str) -> str:
    return f"{count} {one}{'' if count == 1 else 's'}"


def _buyer_message(body: EventBody) -> _Draft:
    assert isinstance(body, BuyerMessage)
    return {"message": _text(body.text), "at_checkout": body.at_checkout}


def _seller_message(body: EventBody) -> _Draft:
    assert isinstance(body, SellerMessage)
    return {"message": _text(body.text), "versions": body.versions}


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


def _rerun(body: EventBody) -> _Draft:
    assert isinstance(body, ReplyReclassified)
    return {"title": _text(body.note)}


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
    BuyerMessage: _buyer_message,
    SellerMessage: _seller_message,
    OrderPlaced: _placed,
    AgentRunStep: _agent_run,
    Warned: _warned,
    RunProgress: _progress,
    Drafted: _drafted,
    AttachmentSaved: _attachment,
    ReplyReclassified: _rerun,
    AppNote: _note,
}
