"""Custom orders' timed jobs at the technical design's intervals (*Timed work*); a job whose
work is not built yet has an empty body."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.orders.intake import take_in_receipts
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.workspace.workspace import Workspace

HOUR = timedelta(hours=1)


def custom_design_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    """Built once per app; a client resolves its credentials only when it calls out."""
    receipts = clients.etsy_receipts(workspace.root)

    def etsy_receipts() -> None:
        """Intake of new paid receipts on custom listings, and cancellations."""
        take_in_receipts(
            workspace, receipts, fetch_photo=clients.etsy_upload, now=lambda: datetime.now(UTC)
        )

    return (
        TimedJob("etsy_receipts", HOUR, etsy_receipts, label="Checking Etsy for custom orders"),
        TimedJob("printify_orders", HOUR, printify_orders, label="Checking Printify orders"),
        TimedJob(
            "deadlines", timedelta(minutes=10), deadlines, label="Checking custom order deadlines"
        ),
        TimedJob("design_runs", timedelta(minutes=1), design_runs, label="Starting design runs"),
        TimedJob("blocked_retry", HOUR, blocked_retry, label="Retrying blocked design runs"),
        TimedJob("retention", timedelta(days=1), retention, label="Clearing old custom orders"),
    )


def printify_orders() -> None:
    """Printify order status (approved, in production, shipped) and the tracking push."""


def deadlines() -> None:
    """Reminders and print-anyway at the stated hours."""


def design_runs() -> None:
    """Starts queued design runs up to the concurrency limit and times out stuck ones."""


def blocked_retry() -> None:
    """Retries design runs blocked because T3 Code was not running."""


def retention() -> None:
    """The 90-day sweep of finished orders."""
