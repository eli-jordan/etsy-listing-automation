"""The shop alerts (technical design, *Alerts*; spec, *Shop alerts*): four problems that quietly
stop the shop working, read from the code that already raises each one elsewhere in the app.

An alert's ``id`` never carries its details, so the sign-in's days counting down is still the
one alert that already pushed."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from etsy_listings.core import connections
from etsy_listings.core.application import credentials
from etsy_listings.core.application.backup_overview import BackupOverview
from etsy_listings.core.application.orders.intake import intake_alert
from etsy_listings.core.browser_extension import capture_alert
from etsy_listings.core.workspace.workspace import Workspace

AlertId = Literal["etsy_sync", "messages", "etsy_sign_in", "backup"]


@dataclass(frozen=True)
class Alert:
    id: AlertId
    title: str
    """The push's title, and the roll-up's "Also:" line."""
    body: str
    path: str
    """Where it opens: what fixes it (interactions, *Where a push opens*)."""


_SYNC = Alert(
    "etsy_sync",
    "Etsy orders aren't syncing",
    "New orders may be missing. Sync now from Orders.",
    "/orders",
)
_MESSAGES = Alert(
    "messages",
    "Buyer messages aren't reaching the app",
    "Etsy may have changed its page. The Orders page says what to fix.",
    "/orders",  # where OrdersPage shows the extension's capture alert
)
_BACKUP = Alert(
    "backup",
    "Backups need attention",
    "Open Backup in Admin to see what's wrong.",
    "/admin?section=backup",
)


def open_alerts(
    workspace: Workspace, *, backup: BackupOverview | None, now: datetime
) -> list[Alert]:
    """In the order the roll-up lists them. ``backup`` is the backup coordinator's overview,
    which only the app holds; none means backups aren't the app's to watch."""
    found: list[Alert] = []
    if intake_alert(workspace) is not None:
        found.append(_SYNC)
    if capture_alert(workspace) is not None:
        found.append(_MESSAGES)
    if (sign_in := _sign_in(workspace, now)) is not None:
        found.append(sign_in)
    if backup is not None and any(warning.banner for warning in backup.warnings):
        # The warnings the app shows on every page and as Admin's dot; "Backups are off" isn't.
        found.append(_BACKUP)
    return found


def _sign_in(workspace: Workspace, now: datetime) -> Alert | None:
    """The CLI's own renewal warning (``credentials.TokenSummary.renewal_due``)."""
    stored = connections.etsy_token_store(workspace.root).load()
    summary = credentials.summarise(stored, now=now)
    days = summary.ending_in_days
    if days is None or summary.refresh_expires_at is None:
        return None
    ends = summary.refresh_expires_at.astimezone()
    return Alert(
        "etsy_sign_in",
        f"Etsy sign-in ends {_in_days(days)}",
        f"Sign in again before {ends:%B} {ends.day}, or orders stop syncing.",
        "/admin?section=connected",
    )


def _in_days(days: int) -> str:
    if days == 0:
        return "today"
    return "tomorrow" if days == 1 else f"in {days} days"
