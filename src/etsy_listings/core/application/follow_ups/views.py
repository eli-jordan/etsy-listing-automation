"""The follow-ups as the Orders page, the order page and the extension's panel show them: each
order's progress, and the message due now filled for it."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from etsy_listings.core.application.follow_ups.messages import draft
from etsy_listings.core.config.follow_ups import FollowUpKind, FollowUpsSettings
from etsy_listings.core.follow_ups.model import FollowUp, Reply
from etsy_listings.core.follow_ups.progress import Progress, open_reply, progress
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.workspace.workspace import Workspace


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


def follow_up_listing(workspace: Workspace, *, now: datetime) -> dict[int, FollowUpView]:
    """Every follow-up, by receipt, as the Orders page shows it."""
    settings = workspace.capture_settings().follow_ups
    return {f.receipt: view(workspace, f, settings, now) for f in FollowUpStore(workspace).all()}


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
    if kind == shown.progress.due:
        return FollowUpPanel(shown, kind, shown.message)
    return FollowUpPanel(shown, kind, draft(workspace, f, kind, settings) if kind else None)
