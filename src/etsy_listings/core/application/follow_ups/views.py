"""The follow-ups as the Follow-ups page and the extension's panel show them: each order's
progress, and the message due now filled for it."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from etsy_listings.core.application.follow_ups.messages import draft
from etsy_listings.core.config.follow_ups import FollowUpKind, FollowUpsSettings
from etsy_listings.core.follow_ups.model import FollowUp, Reply
from etsy_listings.core.follow_ups.progress import Group, Progress, open_reply, progress
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.workspace.workspace import Workspace

DONE_SHOWN: Final = 40
"""The page lists this many finished orders, the most recent first."""

_GROUP_ORDER: Final[dict[Group, int]] = {"to_send": 0, "needs_you": 1, "waiting": 2, "done": 3}


@dataclass(frozen=True)
class FollowUpView:
    follow_up: FollowUp
    progress: Progress
    message: str | None
    """The due message, filled for this order."""
    reply: Reply | None
    """The buyer's reply to the check-in while it is open."""


def view(
    workspace: Workspace, f: FollowUp, settings: FollowUpsSettings, now: datetime
) -> FollowUpView:
    shown = progress(f, settings, now)
    message = draft(workspace, f, shown.due, settings) if shown.due else None
    return FollowUpView(f, shown, message, open_reply(f) or f.latest_reply)


def follow_up_views(workspace: Workspace, *, now: datetime) -> list[FollowUpView]:
    """Grouped as the page lists them: oldest due first, then what needs the seller, what
    waits and the most recent finished."""
    settings = workspace.capture_settings().follow_ups
    views = [view(workspace, f, settings, now) for f in FollowUpStore(workspace).all()]
    views.sort(key=lambda v: _sort_key(v, now))
    done = [v for v in views if v.progress.group == "done"][:DONE_SHOWN]
    return [v for v in views if v.progress.group != "done"] + done


def _sort_key(v: FollowUpView, now: datetime) -> tuple[int, float]:
    group = v.progress.group
    if group == "to_send":
        since = v.progress.due_since or v.follow_up.ordered_at
        return _GROUP_ORDER[group], since.timestamp()
    return _GROUP_ORDER[group], -_last_activity(v.follow_up, now).timestamp()


def _last_activity(f: FollowUp, now: datetime) -> datetime:
    stamps: Sequence[datetime | None] = (
        f.ordered_at,
        f.shipped_at,
        f.delivered_at,
        f.cancelled_at,
        f.handled_at,
        f.review.at if f.review else None,
        f.latest_reply.at if f.latest_reply else None,
        *(m.sent_at for m in f.messages.values()),
    )
    return min(max(s for s in stamps if s is not None), now)


@dataclass(frozen=True)
class FollowUpPanel:
    """What the extension's panel shows on the buyer's conversation."""

    view: FollowUpView
    kind: FollowUpKind | None
    message: str | None


def follow_up_panel(
    workspace: Workspace, receipt: int, requested: FollowUpKind | None, *, now: datetime
) -> FollowUpPanel | None:
    """``requested`` is the kind the page's **Send on Etsy** handed off; it wins over the one
    due, until it is sent. ``None`` when the app doesn't follow this receipt up."""
    f = FollowUpStore(workspace).load(receipt)
    if f is None:
        return None
    settings = workspace.capture_settings().follow_ups
    shown = view(workspace, f, settings, now)
    kind = requested if requested and f.message(requested).sent_at is None else shown.progress.due
    message = draft(workspace, f, kind, settings) if kind else None
    return FollowUpPanel(shown, kind, message)
