"""A receipt's one timeline, oldest first (interactions, *Timeline*; order follow-ups spec, *Order
page*): its order's log, which holds what happened to it (ADR-0070), and its conversation, each
message once by its id, with the send it was and how it reads. The pages only lay it out."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from etsy_listings.core.application.orders.buyer_replies import reading_of
from etsy_listings.core.application.receipts import sent
from etsy_listings.core.application.receipts.receipt import Receipt
from etsy_listings.core.config.follow_ups import FOLLOW_UP_TITLES, as_follow_up_kind
from etsy_listings.core.conversations.model import CustomRead, Message, Sent
from etsy_listings.core.follow_ups.tracking import carrier_tracking_url
from etsy_listings.core.orders.events import tracking_sent_note
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.runs import order_thread
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.orders.timeline import (
    AskingCard,
    BuyerReading,
    MessageKind,
    PlacedBy,
    SellerTag,
    TimelineEntry,
    timeline,
)
from etsy_listings.core.workspace.workspace import Workspace

TAGS: Final = {
    "ship-by-extended": "New ship-by date",
    "shipped": "Shipped note",
    "delivered": "Check-in",
    "review-request": "Review request",
}
"""The follow-up message a seller message is, as its tag reads."""

REDACTED: Final = "Words deleted with the buyer's data"

_PLACED_BY: Final[dict[str, PlacedBy]] = {
    "recognised": "classifier",
    "ai": "ai",
    "seller": "seller",
}


@dataclass(frozen=True)
class _Context:
    workspace: Workspace
    found: Receipt
    buyer: str
    thread_link: str | None
    replies: frozenset[str]
    """The message ids the follow-up reads as replies to its check-in."""
    designs_deleted: bool


def receipt_timeline(workspace: Workspace, found: Receipt) -> list[TimelineEntry]:
    context = _Context(
        workspace=workspace,
        found=found,
        buyer=found.buyer_first_name
        or ("The buyer" if found.custom else f"Order #{found.receipt}"),
        thread_link=order_thread_link(workspace, found),
        replies=frozenset(t.message_id for t in found.follow_up.turns("follow_up")),
        designs_deleted=found.order is not None and found.order.buyer_data_deleted_at is not None,
    )
    entries = [(event.at, event) for event in _order_entries(workspace, context)]
    entries.extend(_conversation_entries(context))
    return [entry for _, entry in sorted(entries, key=lambda pair: pair[0])]


def asking_card(found: Receipt) -> AskingCard | None:
    asking = found.asking
    if asking is None:
        return None
    kinds = [sent.as_placed(k) for k in asking.kinds]
    shown = [MessageKind(kind=k, label=sent.label(k)) for k in kinds]
    return AskingCard(message_id=asking.message_id, text=asking.text, kinds=shown)


def order_thread_link(workspace: Workspace, found: Receipt) -> str | None:
    """The order's one T3 Code thread, where every reading of the order's messages happens;
    shown once the buyer has replied to the check-in, the reading the follow-up page waits on."""
    f = found.follow_up
    thread = order_thread(workspace, f.receipt) if f.turns("follow_up") else None
    return thread.link if thread else None


def _order_entries(workspace: Workspace, context: _Context) -> Iterator[TimelineEntry]:
    found = context.found
    log = OrderLog(OrderStore(workspace).events(found.receipt))
    links = {
        tracking_sent_note(p.number, p.carrier): url
        for p in found.follow_up.parcels
        if (url := p.url or carrier_tracking_url(p.carrier, p.number))
    }
    for entry in timeline(found.order, log, buyer=context.buyer):
        url = links.get(entry.title) if entry.kind == "app" and entry.title else None
        yield entry.model_copy(update={"title_link": url}) if url else entry


def _conversation_entries(context: _Context) -> Iterator[tuple[datetime, TimelineEntry]]:
    conversation = context.found.conversation
    yield from _message_entries(context)
    for send in conversation.unmatched_sends():
        yield send.at, _unmatched(send, context)
    for reading in conversation.custom_readings():
        if reading.by == "seller" and reading.note:
            yield reading.at, _rerun(reading)


def _message_entries(context: _Context) -> Iterator[tuple[datetime, TimelineEntry]]:
    found = context.found
    conversation = found.conversation
    messages = conversation.messages()
    if conversation.thread_order is None:
        yield from ((message.at, _message(message, context)) for message in messages)
        return
    record = found.follow_up
    times = [conversation.message_time(message) for message in messages]
    first_known = next((at for at in times if at is not None), record.ordered_at)
    position = min(record.ordered_at, first_known)
    for message, at in zip(messages, times, strict=True):
        position = max(position, at) if at is not None else position
        shown = _message(message, context).model_copy(
            update={"at": at or position, "time_known": at is not None}
        )
        yield position, shown


def _message(m: Message, context: _Context) -> TimelineEntry:
    return (_buyer if m.sender == "buyer" else _seller)(m, context)


def _words(text: str, context: _Context) -> dict[str, object]:
    if text:
        return {"message": text}
    return {"title": REDACTED} if context.found.conversation.redacted else {}


def _buyer(m: Message, context: _Context) -> TimelineEntry:
    conversation = context.found.conversation
    custom = reading_of(conversation, m.message_id)
    followed = conversation.follow_up_reading(m.message_id)
    shown: dict[str, object] = {
        "id": m.message_id,
        "at": m.at,
        "kind": "buyer_message",
        "who": context.buyer,
        "icon": "buyer",
        "at_checkout": m.at_checkout,
        **_words(m.text, context),
    }
    if custom is not None:
        shown["reading"] = BuyerReading(classification=custom.classification, action=custom.action)
    if followed is not None and m.message_id in context.replies:
        shown |= {"reply_reading": followed.value, "detail": followed.note}
    if m.message_id in context.replies and context.thread_link:
        shown["link"] = context.thread_link
    return TimelineEntry.model_validate(shown)


def _seller(m: Message, context: _Context) -> TimelineEntry:
    send = context.found.conversation.send_of(m)
    shown: dict[str, object] = {
        "id": m.message_id,
        "at": m.at,
        "kind": "seller_message",
        "who": "You",
        "icon": "seller",
        **_words(m.text, context),
    }
    placed = _placed(m, send, context) if send is not None else None
    return TimelineEntry.model_validate(shown | _sent(send, context) | {"placed": placed})


def _placed(m: Message, send: Sent, context: _Context) -> SellerTag | None:
    """The tag *Not right?* corrects: the classifier's, a turn's or the seller's own."""
    by = _PLACED_BY.get(send.how)
    if by is None:
        return None
    kind = sent.as_placed(send.kind)
    choices = sent.choices(context.workspace, context.found, m.message_id)
    others = [MessageKind(kind=k, label=sent.label(k)) for k in choices if k != kind]
    return SellerTag(kind=kind, label=sent.label(kind), by=by, others=others)


def _unmatched(send: Sent, context: _Context) -> TimelineEntry:
    """A send marked by hand that the extension hasn't read on Etsy: its drafted words."""
    kind = as_follow_up_kind(send.kind)
    words: dict[str, object] = {"message": send.text} if send.text else {}
    if not words:
        title = FOLLOW_UP_TITLES[kind] if kind else "Message"
        words = {"title": f"{title} message sent"}
    shown: dict[str, object] = {
        "id": send.id,
        "at": send.at,
        "kind": "seller_message",
        "who": "You",
        "icon": "seller",
        **words,
    }
    return TimelineEntry.model_validate(shown | _sent(send, context))


def _sent(send: Sent | None, context: _Context) -> dict[str, object]:
    if send is None:
        return {}
    kind = as_follow_up_kind(send.kind)
    tag = {"tag": TAGS[kind]} if kind else {}
    return tag | {"versions": [] if context.designs_deleted else send.versions}


def _rerun(read: CustomRead) -> TimelineEntry:
    """The seller's *Not right?* is a line of its own; the reading shows under the message."""
    return TimelineEntry(id=read.id, at=read.at, kind="app", who="App", icon="app", title=read.note)
