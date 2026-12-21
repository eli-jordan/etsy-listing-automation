"""The weekly Pinterest pins' timed jobs (technical design, *Timed jobs*; ADR-0067)."""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Final

from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.pinterest.signals import refresh_signals
from etsy_listings.core.workspace.workspace import Workspace

SIGNALS_JOB: Final = "pinterest_signals"

_log = logging.getLogger(__name__)


def pinterest_jobs(workspace: Workspace, clients: ClientFactories) -> tuple[TimedJob, ...]:
    def signals() -> None:
        """The shop's active listings' creation dates, views and favourites, for the
        shortlist; nothing until the shop has an Etsy shop id and an app key."""
        shop_id = workspace.defaults.etsy.shop_id
        client = clients.etsy_market(workspace)
        if shop_id is None or client is None:
            _log.info("Pinterest signals wait for an Etsy shop id and app key")
            return
        refresh_signals(workspace, client, shop_id, now=datetime.now(UTC))

    return (
        TimedJob(SIGNALS_JOB, timedelta(days=1), signals, label="Reading Etsy views for Pinterest"),
    )
