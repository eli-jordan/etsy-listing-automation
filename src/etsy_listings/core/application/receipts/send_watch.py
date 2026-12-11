"""Sends the extension can't see: a phone's *Copy & open in Etsy* sends in Etsy's app, so the
app asks the extension to check the order's conversation every minute for
:data:`WATCH_FOR` after the press, instead of waiting for the hourly check."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final

from pydantic import BaseModel

from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.workspace.atomic import read_model, write_model
from etsy_listings.core.workspace.workspace import Workspace

WATCH_FOR: Final = timedelta(minutes=10)


class _Watch(BaseModel):
    receipt: int
    until: datetime


class _Watches(BaseModel):
    watches: list[_Watch] = []


@dataclass(frozen=True)
class Watching:
    conversations: list[int]
    """The watched orders' Etsy conversations the app knows."""
    new_conversation: bool
    """A watched order has none known yet: the seller's send starts it, at the inbox's top."""


def watch_send(workspace: Workspace, receipt: int, *, now: datetime) -> None:
    """Watch the order's conversation from ``now``; a second press restarts the window."""
    live = [w for w in _live(workspace, now) if w.receipt != receipt]
    write_model(
        workspace.send_watch_file(),
        _Watches(watches=[*live, _Watch(receipt=receipt, until=now + WATCH_FOR)]),
    )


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
    path = workspace.send_watch_file()
    record = read_model(path, _Watches, _Watches(), warn="no sends are watched")
    return [w for w in record.watches if w.until > now]
