"""The follow-ups' timed jobs, and every timed job a real server runs."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Final

from etsy_listings.core.application.custom_design_jobs import custom_design_jobs
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.follow_ups.reading_turns import send_replies
from etsy_listings.core.application.follow_ups.sync import SyncSources, sync_follow_ups
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.workspace.workspace import Workspace

FOLLOW_UPS_JOB: Final = "follow_ups"
REPLIES_JOB: Final = "follow_up_replies"


def follow_up_sources(workspace: Workspace, clients: ClientFactories) -> SyncSources:
    return SyncSources(
        receipts=clients.etsy_receipts(workspace.root),
        orders=clients.printify_orders(workspace),
        reviews=clients.etsy_reviews(workspace.root),
        listing_client=clients.etsy_market,
    )


def follow_up_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    sources = follow_up_sources(workspace, clients)
    threads = T3Client(clients.cli_host)

    def sync() -> None:
        """Shipments, deliveries and reviews for every Etsy order."""
        sync_follow_ups(workspace, sources, now=datetime.now(UTC))

    def replies() -> None:
        """Buyer replies to the delivered check-in, sent to T3 Code to be read."""
        send_replies(workspace, threads, now=datetime.now(UTC))

    return (
        TimedJob(FOLLOW_UPS_JOB, timedelta(hours=1), sync, label="Checking orders for follow-ups"),
        TimedJob(REPLIES_JOB, timedelta(minutes=1), replies, label="Sending buyer replies to read"),
    )


def server_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    """Custom orders' jobs and the follow-ups'."""
    return (*custom_design_jobs(workspace, clients), *follow_up_jobs(workspace, clients))
