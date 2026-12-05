"""Follow-ups on the Orders page (order follow-ups spec, *Orders page*): every regular order is
a row of its own, and a custom order hands its row over to its follow-ups once it ships."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final

from etsy_listings.core.application.follow_ups.views import FollowUpView, view
from etsy_listings.core.follow_ups.progress import Group as FollowUpGroup
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.orders.model import Status
from etsy_listings.core.orders.presentation import Group, Tone
from etsy_listings.core.workspace.workspace import Workspace

AFTER_SHIPPING: Final[frozenset[Status]] = frozenset({"shipped", "closed"})
"""A custom order in one of these lists by its follow-ups."""

_GROUP: Final[dict[FollowUpGroup, Group]] = {
    "to_send": "needs_you",
    "needs_you": "needs_you",
    "waiting": "waiting",
    "done": "done",
}
_QUIET_ENDINGS: Final = frozenset({"Cancelled", "No reply", "No delivery reported"})


@dataclass(frozen=True)
class FollowUpStatus:
    """How a follow-up reads in the Orders page's Status and Next columns."""

    group: Group
    tone: Tone
    label: str
    next: str


def follow_up_status(v: FollowUpView) -> FollowUpStatus:
    """A message due or a reply to answer needs the seller; a buyer who isn't happy shows as a
    warning, and an ending nobody wanted stays grey."""
    shown = v.progress
    group = _GROUP[shown.group]
    return FollowUpStatus(group, _tone(v, group), shown.label, shown.next)


def _tone(v: FollowUpView, group: Group) -> Tone:
    shown = v.progress
    if group == "needs_you":
        reading = v.reply.reading if v.reply is not None else None
        return "warn" if shown.reply_action == "reply" and reading == "unhappy" else "accent"
    if group == "waiting":
        return "busy" if shown.label == "Reading reply" else "neutral"
    return "neutral" if shown.label in _QUIET_ENDINGS else "ok"


def follow_up_listing(workspace: Workspace, *, now: datetime) -> dict[int, FollowUpView]:
    """Every follow-up, by receipt, as the Orders page shows it."""
    settings = workspace.capture_settings().follow_ups
    return {f.receipt: view(workspace, f, settings, now) for f in FollowUpStore(workspace).all()}
