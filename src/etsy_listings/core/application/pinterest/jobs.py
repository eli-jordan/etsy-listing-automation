"""The weekly Pinterest pins' timed jobs (technical design, *Timed jobs*; ADR-0067).

``pinterest_signals`` runs with the server's jobs. ``pinterest_build`` and ``pinterest_turns``
push to the seller, so ``create_app`` makes them with its own device store and sender."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Final

from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.pinterest.posting import run_turns
from etsy_listings.core.application.pinterest.readback import send_readback
from etsy_listings.core.application.pinterest.remakes import end_overdue_remakes
from etsy_listings.core.application.pinterest.weeks import (
    PinterestPushes,
    build_week,
    end_timed_out_builds,
)
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.clock import utc_now
from etsy_listings.core.pinterest.signals import refresh_signals
from etsy_listings.core.workspace.workspace import Workspace

SIGNALS_JOB: Final = "pinterest_signals"
BUILD_JOB: Final = "pinterest_build"
TURNS_JOB: Final = "pinterest_turns"

__all__ = ["BUILD_JOB", "SIGNALS_JOB", "TURNS_JOB", "PinterestPushes", "pin_week_jobs"]

_log = logging.getLogger(__name__)


def pinterest_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    def signals() -> None:
        _refresh_signals(workspace, clients)

    return (
        TimedJob(SIGNALS_JOB, timedelta(days=1), signals, label="Reading Etsy views for Pinterest"),
    )


def pin_week_jobs(
    workspace: Workspace,
    clients: ClientFactories,
    pushes: PinterestPushes,
    *,
    clock: Callable[[], datetime] = utc_now,
    t3: T3Client | None = None,
) -> tuple[TimedJob, ...]:
    """``t3`` defaults to T3 Code through the clients' command host; the simulator passes one
    that records turns instead (plan, P5)."""
    agent = T3Client(clients.cli_host) if t3 is None else t3

    def build() -> None:
        build_week(
            workspace, agent, now=clock(), refresh=lambda: _refresh_signals(workspace, clients)
        )

    def turns() -> None:
        """The build and remake timeouts, posting, then Monday's read-back."""
        now = clock()
        end_timed_out_builds(workspace, pushes, now=now)
        end_overdue_remakes(workspace, pushes, now=now)
        run_turns(workspace, agent, pushes, now=now)
        send_readback(workspace, agent, pushes, now=now)

    return (
        TimedJob(BUILD_JOB, timedelta(minutes=5), build, label="Building next week's pins"),
        TimedJob(TURNS_JOB, timedelta(minutes=1), turns, label="Checking Pinterest turns"),
    )


def _refresh_signals(workspace: Workspace, clients: ClientFactories) -> None:
    """The shop's active listings' creation dates, views and favourites, for the shortlist;
    nothing until the shop has an Etsy shop id and an app key."""
    shop_id = workspace.defaults.etsy.shop_id
    client = clients.etsy_market(workspace)
    if shop_id is None or client is None:
        _log.info("Pinterest signals wait for an Etsy shop id and app key")
        return
    refresh_signals(workspace, client, shop_id, now=datetime.now(UTC))
