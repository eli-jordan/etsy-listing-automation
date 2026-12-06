"""A receipt's one timeline, oldest first (interactions, *Timeline*; order follow-ups spec, *Order
page*): its custom order's log, what its follow-up knows happened, and its conversation, each
message once by its id, with the send it was and how it reads. The pages only lay it out."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from typing import Final

from etsy_listings.core.application.orders.buyer_replies import reading_of
from etsy_listings.core.application.receipts.receipt import Receipt
from etsy_listings.core.config.follow_ups import FOLLOW_UP_TITLES, as_follow_up_kind
from etsy_listings.core.conversations.model import CustomRead, Message, Sent
from etsy_listings.core.follow_ups.history import Fact, HistoryEntry, history
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.runs import order_thread
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.orders.timeline import BuyerReading, TimelineEntry, timeline
from etsy_listings.core.workspace.workspace import Workspace

TAGS: Final = {
    "shipped": "Shipped note",
    "delivered": "Check-in",
    "review-request": "Review request",
}
"""The follow-up message a seller message is, as its tag reads."""

_BESIDE_AN_ORDER: Final[frozenset[Fact]] = frozenset({"delivered", "handled", "review"})
"""What a follow-up adds to a custom order's own log, which has the order, its shipment and
its cancellation already."""

REDACTED: Final = "Words deleted with the buyer's data"


@dataclass(frozen=True)
class _Context:
    found: Receipt
    buyer: str
    thread_link: str | None
    replies: frozenset[str]
    """The message ids the follow-up reads as replies to its check-in."""
    designs_deleted: bool


def receipt_timeline(workspace: Workspace, found: Receipt) -> list[TimelineEntry]:
    context = _Context(
        found=found,
        buyer=found.buyer_first_name
        or ("The buyer" if found.custom else f"Order #{found.receipt}"),
        thread_link=reply_thread_link(workspace, found),
        replies=frozenset(t.message_id for t in found.follow_up.replies)
        if found.follow_up
        else frozenset(),
        designs_deleted=found.order is not None and found.order.buyer_data_deleted_at is not None,
    )
    entries = [*_order_entries(workspace, found), *_follow_up_entries(context)]
    entries += _conversation_entries(context)
    return sorted(entries, key=lambda e: e.at)


def reply_thread_link(workspace: Workspace, found: Receipt) -> str | None:
    """The T3 Code thread the follow-up reads replies in: its own, else the custom order's design
    thread once it has replies to read."""
    f = found.follow_up
    if f is None:
        return None
    if f.thread is not None:
        return f.thread.link
    design = order_thread(workspace, f.receipt) if found.custom and f.replies else None
    return design.link if design else None


def _order_entries(workspace: Workspace, found: Receipt) -> list[TimelineEntry]:
    if found.order is None:
        return []
    return timeline(found.order, OrderLog(OrderStore(workspace).events(found.receipt)))


def _follow_up_entries(context: _Context) -> Iterator[TimelineEntry]:
    f = context.found.follow_up
    if f is None:
        return
    for fact in history(f):
        if context.found.order is None or fact.fact in _BESIDE_AN_ORDER:
            yield _fact(fact, context.buyer)


def _fact(fact: HistoryEntry, buyer: str) -> TimelineEntry:
    shown: dict[str, object] = {"id": fact.id, "at": fact.at, "title": fact.title}
    shown["detail"] = fact.detail
    if fact.who == "you":
        shown |= {"kind": "seller_message", "who": "You", "icon": "seller"}
    elif fact.who == "app":
        shown |= {"kind": "status", "who": "App", "icon": "app"}
    elif fact.fact == "ordered":
        shown |= {"kind": "order", "who": buyer, "icon": "etsy"}
    else:
        shown |= {"kind": "buyer_message", "who": buyer, "icon": "buyer"}
    return TimelineEntry.model_validate(shown)


def _conversation_entries(context: _Context) -> list[TimelineEntry]:
    conversation = context.found.conversation
    shown = [_message(m, context) for m in conversation.messages()]
    shown += [_unmatched(s, context) for s in conversation.unmatched_sends()]
    shown += [_rerun(r) for r in conversation.custom_readings() if r.by == "seller" and r.note]
    return shown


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
    if followed is not None:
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
    return TimelineEntry.model_validate(shown | _sent(send, context))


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
