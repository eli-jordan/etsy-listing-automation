"""Every page tells the timings when what it is for is on screen."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.batch_staging import stage_upload
from etsy_listings.core.application.batch_workflow import confirm_batch
from etsy_listings.core.batches import BatchRecords, BatchStore, StagingStore

from tests.support import orders
from tests.support.ai_runs import ChainProvider, seed_prompts, seeded_market
from tests.support.batches import LISTING_TEMPLATE, a_listing_template, png, uploads
from tests.support.browser import eventually, listing_yaml
from tests.support.builders import offline_context
from tests.support.layer_editor import add_layers
from tests.support.telemetry import Timings, recorded

pytestmark = [pytest.mark.browser, pytest.mark.usefixtures("editor_fonts")]

BADGE = {
    "name": "Round badge",
    "size": [160, 160],
    "variables": {},
    "elements": [
        {"id": "disc", "type": "shape", "shape": "ellipse", "x": 80, "y": 80,
         "width": 160, "height": 160, "fill": "#6d4ad8"},
    ],
}  # fmt: skip
COPY = {"id": "inst_1", "type": "component", "component": "round-badge", "x": 240, "y": 400}


@pytest.fixture
def app_options() -> dict[str, Any]:
    return {"context_factory": offline_context}


@pytest.fixture
def batch_and_staging(workspace_root: Path) -> tuple[str, str]:
    seed_prompts(workspace_root)
    add_layers(workspace_root, BADGE, [COPY])
    workspace = orders.seed_custom_orders(workspace_root)
    a_listing_template(workspace)
    records = BatchRecords(StagingStore(workspace), BatchStore(workspace))
    queue = AiCoordinator(
        workspace,
        proposals=ProposalStore(workspace),
        batches=records.batches,
        providers=lambda _workspace, _ai: [ChainProvider()],
        market_client=lambda _workspace: seeded_market(),
    ).queue
    now = datetime.now(UTC)
    first, second = (
        stage_upload(
            records.staging, LISTING_TEMPLATE, uploads((f"{name}.png", png(seed))), now=now
        )
        for seed, name in enumerate(("cedar-trail", "night-hike"), start=1)
    )
    return confirm_batch(workspace, records, first.id, queue=queue).id, second.id


@pytest.fixture
def timings(
    batch_and_staging: tuple[str, str], calibrator_server: str, tmp_path: Path
) -> Iterator[Timings]:
    with recorded(tmp_path, flush_seconds=0.1) as timings:
        yield timings


def _usable(page: Any, timings: Timings) -> set[str]:
    # The page sends what it has at once when it is left, instead of every few seconds.
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    try:
        rows = timings.query("SELECT name, duration_ms FROM event WHERE kind = 'usable'")
    except sqlite3.OperationalError:
        return set()
    assert all(row["duration_ms"] > 0 for row in rows)
    return {row["name"] for row in rows}


def test_every_page_says_when_it_is_usable(
    timings: Timings,
    page: Any,
    calibrator_server: str,
    workspace_root: Path,
    batch_and_staging: tuple[str, str],
) -> None:
    batch, staging = batch_and_staging
    entry = listing_yaml(workspace_root)["media"][0]["id"]
    pages = {
        "/": "/",
        "/listings": "/listings",
        "/listings/new": "/listings/new",
        "/listings/:name": "/listings/take-a-hike",
        "/listings/:name/images/:entryId": f"/listings/take-a-hike/images/{entry}",
        "/listings/deploy/:runId": "/listings/take-a-hike/deploy",
        "/listing-templates": "/listing-templates",
        "/listing-templates/new": "/listing-templates/new",
        "/listing-templates/:name": f"/listing-templates/{LISTING_TEMPLATE}",
        "/orders": "/orders",
        "/orders/:receipt": f"/orders/{orders.PICK}",
        "/batches": "/batches",
        "/batches/new": "/batches/new",
        "/batches/staging/:id": f"/batches/staging/{staging}",
        "/batches/:id/add": f"/batches/{batch}/add",
        "/batches/:id": f"/batches/{batch}",
        "/admin": "/admin",
        "/templates": "/templates",
        "/graphic-components": "/graphic-components",
        "/graphic-components/:id": "/graphic-components/round-badge",
    }
    for pattern, path in pages.items():
        page.goto(f"{calibrator_server}{path}")
        eventually(
            page,
            lambda name=pattern: name in _usable(page, timings),
            f"{pattern} usable",
            attempts=400,
        )


@pytest.mark.parametrize(
    "address",
    [
        "/orders?tab=messages",
        "/admin?section=defaults",
        "/admin?section=ai",
        "/admin?section=backup",
    ],
)
def test_a_page_opened_on_one_of_its_tabs_is_usable(
    timings: Timings, page: Any, calibrator_server: str, address: str
) -> None:
    page.goto(f"{calibrator_server}{address}")
    name = address.partition("?")[0]
    eventually(page, lambda: name in _usable(page, timings), f"{address} usable", attempts=400)
