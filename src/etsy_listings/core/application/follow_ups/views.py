"""One follow-up as the app shows it: its progress, the message due now filled for it, and the
buyer's open reply."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from etsy_listings.core.application.follow_ups.messages import draft
from etsy_listings.core.config.follow_ups import FollowUpsSettings
from etsy_listings.core.follow_ups.model import FollowUp, Reply
from etsy_listings.core.follow_ups.progress import Progress, open_reply, progress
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
