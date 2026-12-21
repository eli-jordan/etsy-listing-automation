"""The Pinterest timed jobs (technical design, *Timed jobs*): ``pinterest_signals`` refreshes the
shop's active listings' signals once a day through the app's Etsy market client."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

from etsy_listings.core.application.follow_up_jobs import server_jobs
from etsy_listings.core.application.pinterest.jobs import SIGNALS_JOB, pinterest_jobs
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.etsy.fakes import FakeEtsyMarketClient, market_listing
from etsy_listings.core.pinterest.signals import listing_signals
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, set_etsy_shop_id
from tests.support.clients import FakeClients
from tests.support.listings import applied

SHOP_ID = 67961328
HIKE = 4630158848


def _signals_job(workspace: Workspace, clients: FakeClients) -> TimedJob:
    [job] = [j for j in pinterest_jobs(workspace, clients.factories()) if j.name == SIGNALS_JOB]
    return job


def test_the_signals_job_runs_daily_with_the_server_s_jobs(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)

    jobs = {job.name: job for job in server_jobs(workspace, FakeClients().factories())}

    assert jobs[SIGNALS_JOB].every == timedelta(days=1)
    assert jobs[SIGNALS_JOB].label


def test_the_signals_job_fetches_the_shop_s_active_listings(workspace_root: Path) -> None:
    set_etsy_shop_id(workspace_root, SHOP_ID)
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    market = FakeEtsyMarketClient()
    market.seed_listing(market_listing(HIKE, shop_id=SHOP_ID, views=7))
    clients = FakeClients(etsy_market=market)

    _signals_job(workspace, clients).run()

    assert market.count("shop_active_listings") == 1
    signals = listing_signals(workspace, now=datetime.now(UTC))[FIXTURE_LISTING]
    assert (signals.active, signals.views) == (True, 7)


def test_the_signals_job_waits_for_an_etsy_shop_and_app_key(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    market = FakeEtsyMarketClient()

    _signals_job(workspace, FakeClients(etsy_market=market)).run()
    set_etsy_shop_id(workspace_root, SHOP_ID)
    _signals_job(Workspace.discover(root_override=workspace_root), FakeClients()).run()

    assert market.count("shop_active_listings") == 0
