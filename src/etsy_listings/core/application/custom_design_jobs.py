"""Custom orders' timed jobs at the technical design's intervals (*Timed work*); a job whose
work is not built yet has an empty body."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.orders.deadlines import check_deadlines
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.application.orders.fulfilment import fulfil_orders
from etsy_listings.core.application.orders.intake import take_in_receipts
from etsy_listings.core.application.orders.printify_orders import PrintifyFulfilment
from etsy_listings.core.application.orders.retention import clear_finished_orders
from etsy_listings.core.application.orders.shipping import follow_printify_orders
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.pinterest.retention import clear_old_pin_weeks
from etsy_listings.core.workspace.workspace import Workspace

HOUR = timedelta(hours=1)
RECEIPTS_JOB = "etsy_receipts"


def custom_design_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    """Built once per app; a client resolves its credentials only when it calls out."""
    receipts = clients.etsy_receipts(workspace.root)
    runs = DesignRuns(workspace, T3Client(clients.cli_host))

    def etsy_receipts() -> None:
        """Every paid receipt as an order, custom listings' with their custom part, and
        cancellations (ADR-0070, *One intake*)."""
        take_in_receipts(
            workspace, receipts, fetch_photo=clients.etsy_upload, now=lambda: datetime.now(UTC)
        )

    printify_orders = clients.printify_orders(workspace)
    products = clients.printify(workspace)
    printify = PrintifyFulfilment(
        uploads=products,
        orders=printify_orders,
        catalog=clients.catalog(workspace),
        receipts=receipts,
    )

    def print_files() -> None:
        """Fulfilment's steps for approved orders, and the Printify orders cancelled orders
        left."""
        fulfil_orders(workspace, printify, now=datetime.now(UTC))

    def printify_status() -> None:
        """Printify order status (approved, in production, shipped); the tracking push."""
        follow_printify_orders(workspace, printify_orders, receipts, now=datetime.now(UTC))

    def deadlines() -> None:
        """Reminders and print-anyway at the stated hours."""
        check_deadlines(workspace, now=datetime.now(UTC))

    def retention() -> None:
        """The 90-day sweep of delivered and cancelled custom orders, and pin weeks' folders
        older than 8 weeks (Pinterest technical design, *Media and rendering*)."""
        now = datetime.now(UTC)
        clear_finished_orders(workspace, printify_orders, products, now=now)
        clear_old_pin_weeks(workspace, today=now.date())

    return (
        TimedJob(RECEIPTS_JOB, HOUR, etsy_receipts, label="Checking Etsy for orders"),
        TimedJob("printify_orders", HOUR, printify_status, label="Checking Printify orders"),
        TimedJob(
            "deadlines", timedelta(minutes=10), deadlines, label="Checking custom order deadlines"
        ),
        # Starts queued runs up to the concurrency limit; a run past its time limit is
        # stopped by its own deadline, which kills the process tree.
        TimedJob("design_runs", timedelta(minutes=1), runs.tick, label="Starting design runs"),
        # Not in the technical design's job table: its *Print files and fulfilment* says the
        # app makes the print file after approval, and a sweep survives a restart.
        TimedJob("print_files", timedelta(minutes=1), print_files, label="Making print files"),
        # Retries runs blocked because T3 Code was not running.
        TimedJob("blocked_retry", HOUR, runs.retry_blocked, label="Retrying blocked design runs"),
        TimedJob("retention", timedelta(days=1), retention, label="Clearing old custom orders"),
    )
