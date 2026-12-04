"""The follow-ups' timed jobs, and every timed job a real server runs."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Final

from etsy_listings.core.ai.providers import AiProvider
from etsy_listings.core.application.ai.readiness import default_ai_providers
from etsy_listings.core.application.custom_design_jobs import custom_design_jobs
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.follow_ups.replies import AiReplyReader, read_replies
from etsy_listings.core.application.follow_ups.sync import SyncSources, sync_follow_ups
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.workspace.workspace import Workspace

FOLLOW_UPS_JOB: Final = "follow_ups"
REPLIES_JOB: Final = "follow_up_replies"


def follow_up_sources(workspace: Workspace, clients: ClientFactories) -> SyncSources:
    return SyncSources(
        receipts=clients.etsy_receipts(workspace.root),
        orders=clients.printify_orders(workspace),
        reviews=clients.etsy_reviews(workspace.root),
    )


def follow_up_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    sources = follow_up_sources(workspace, clients)

    def providers() -> Sequence[AiProvider]:
        return default_ai_providers(
            workspace, workspace.capture_settings().ai, host=clients.cli_host
        )

    reader = AiReplyReader(providers)

    def sync() -> None:
        """Shipments, deliveries and reviews for every Etsy order."""
        sync_follow_ups(workspace, sources, now=datetime.now(UTC))

    def replies() -> None:
        """Buyer replies to the delivered check-in, read by the shop's AI providers."""
        read_replies(workspace, reader, workspace.capture_settings().follow_ups)

    return (
        TimedJob(FOLLOW_UPS_JOB, timedelta(hours=1), sync, label="Checking orders for follow-ups"),
        TimedJob(REPLIES_JOB, timedelta(minutes=1), replies, label="Reading buyer replies"),
    )


def server_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    """Custom orders' jobs and the follow-ups'."""
    return (*custom_design_jobs(workspace, clients), *follow_up_jobs(workspace, clients))
