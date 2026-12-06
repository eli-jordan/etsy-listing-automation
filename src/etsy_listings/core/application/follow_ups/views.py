"""One follow-up as the app shows it: its progress, the message due now filled for it, and the
buyer's open reply."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from etsy_listings.core.application.follow_ups.messages import draft
from etsy_listings.core.config.follow_ups import FollowUpsSettings
from etsy_listings.core.conversations.conversation import Conversation
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.progress import Progress, open_reply, progress
from etsy_listings.core.follow_ups.replies import Reply, replies
from etsy_listings.core.workspace.workspace import Workspace


@dataclass(frozen=True)
class FollowUpView:
    follow_up: FollowUp
    progress: Progress
    message: str | None
    """The due message, filled for this order."""
    reply: Reply | None
    """The buyer's reply to the check-in while it is open, else the latest."""
    replies: list[Reply]


def view(
    workspace: Workspace,
    f: FollowUp,
    conversation: Conversation,
    settings: FollowUpsSettings,
    now: datetime,
) -> FollowUpView:
    said = replies(f, conversation)
    shown = progress(f, said, settings, now)
    message = draft(workspace, f, shown.due, settings) if shown.due else None
    latest = said[-1] if said else None
    return FollowUpView(f, shown, message, open_reply(f, said) or latest, said)
