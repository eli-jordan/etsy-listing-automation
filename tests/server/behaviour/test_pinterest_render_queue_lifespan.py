"""The pin render queue's worker runs for the server's lifespan (technical design, *Media and
rendering*): a pin queued while the server runs is rendered, and once it has stopped nothing more
is."""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path

from fastapi.testclient import TestClient

from etsy_listings.core.application.pinterest.renders import PinRenders
from etsy_listings.core.pinterest.model import ArtworkSource, Pin, PinWeek
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING

WEEK = date(2027, 1, 4)


def _pin(store: PinterestStore, n: int) -> str:
    pin = Pin(
        id=f"{WEEK.isoformat()}-{n}",
        week_id=WEEK,
        slot_at=datetime(2027, 1, 4, 20, tzinfo=UTC),
        listing_name=FIXTURE_LISTING,
        status="pending",
        pattern="artwork",
        source=ArtworkSource(artwork="designs/take-a-hike.png", colour="#2f4f2f"),
        title="Take a hike tee",
        description="A retro hiking tee.",
        board="Hiking shirts",
    )
    store.put_pin(pin)
    return pin.id


def test_the_render_queue_runs_while_the_server_does(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    store = PinterestStore(workspace)
    store.put_week(PinWeek(id=WEEK, status="building", created_at=datetime.now(UTC)))
    app = create_app(workspace)
    renders: PinRenders = app.state.services.pin_renders

    with TestClient(app):
        during = _pin(store, 1)
        renders.submit(during)
        assert renders.wait_idle(timeout=30)
    after = _pin(store, 2)
    renders.submit(after)

    assert renders.wait_idle(timeout=1)
    assert [p.media.render for p in store.pins(WEEK)] == ["done", "pending"]
