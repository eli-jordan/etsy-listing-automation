"""Sends the extension can't see: a phone's *Copy & open in Etsy* sends in Etsy's app, so the
app asks the extension to check the order's conversation every minute for
:data:`WATCH_FOR` after the press, or until the send is read, instead of waiting for the
hourly check."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final

from pydantic import BaseModel

from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.conversations import ConversationStore
from etsy_listings.core.workspace.sqlite import KV_SEND_WATCH
from etsy_listings.core.workspace.state_kv import KvStore
from etsy_listings.core.workspace.workspace import Workspace

WATCH_FOR: Final = timedelta(minutes=10)


class _Watch(BaseModel):
    receipt: int
    until: datetime
    seller_messages: int = 0
    """How many the seller had sent when the watch began: one more is the send read back."""


class _Watches(BaseModel):
    watches: list[_Watch] = []


_WATCH_STORE = KvStore(KV_SEND_WATCH, _Watches, warn="no sends are watched")


@dataclass(frozen=True)
class Watching:
    conversations: list[int]
    """The watched orders' Etsy conversations the app knows."""
    new_conversation: bool
    """A watched order has none known yet: the seller's send starts it, at the inbox's top."""


def watch_send(
    workspace: Workspace, receipt: int, *, now: datetime, watch_for: timedelta = WATCH_FOR
) -> None:
    """Watch the order's conversation from ``now`` until a new seller message is read, for at
    most ``watch_for``; a second press restarts the window."""
    watch = _Watch(
        receipt=receipt, until=now + watch_for, seller_messages=_sent(workspace, receipt)
    )

    def _add(record: _Watches) -> _Watches:
        live = [w for w in record.watches if w.until > now and w.receipt != receipt]
        return _Watches(watches=[*live, watch])

    _WATCH_STORE.update(workspace, _Watches, _add, updated_at=now)


def watching(workspace: Workspace, *, now: datetime) -> Watching:
    """What the extension checks this minute. An order's conversation is read now, so one
    learned during the window is checked directly from then on."""
    conversations: list[int] = []
    new_conversation = False
    for watch in _live(workspace, now):
        found = receipts.load(workspace, watch.receipt)
        conversation = found.conversation_id if found else None
        if conversation is None:
            new_conversation = True
        elif conversation not in conversations:
            conversations.append(conversation)
    return Watching(conversations=conversations, new_conversation=new_conversation)


def _live(workspace: Workspace, now: datetime) -> list[_Watch]:
    record = _WATCH_STORE.read(workspace, _Watches())
    return [
        w
        for w in record.watches
        if w.until > now and _sent(workspace, w.receipt) <= w.seller_messages
    ]


def _sent(workspace: Workspace, receipt: int) -> int:
    messages = ConversationStore(workspace).load(receipt).messages()
    return sum(1 for m in messages if m.sender == "seller")
