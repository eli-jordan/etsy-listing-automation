"""The server starts its timed jobs with the app and stops them on shutdown."""

from __future__ import annotations

import threading
from datetime import timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.workspace.sqlite import KV_SCHEDULE, kv_get, state_db
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.gates import GATE_TIMEOUT, STAYS_OUT


class Ticks:
    def __init__(self) -> None:
        self.count = 0
        self._ticked = threading.Condition()

    def __call__(self) -> None:
        with self._ticked:
            self.count += 1
            self._ticked.notify_all()

    def wait_for(self, count: int, *, timeout: float = GATE_TIMEOUT) -> bool:
        with self._ticked:
            return self._ticked.wait_for(lambda: self.count >= count, timeout)


def test_the_server_runs_its_timed_jobs_while_it_serves_and_stops_them_on_shutdown(
    workspace_root: Path,
) -> None:
    ticks = Ticks()
    job = TimedJob("tick", timedelta(seconds=0.05), ticks, label="Tick")
    app = create_app(
        Workspace.discover(root_override=workspace_root),
        timed_jobs=lambda _workspace, _clients: (job,),
    )

    with TestClient(app) as client:
        assert ticks.wait_for(3)
        assert client.get("/api/health").json()["status"] == "ok"

    stopped_at = ticks.count
    assert not ticks.wait_for(stopped_at + 1, timeout=STAYS_OUT), "a timed job ran after shutdown"


def test_an_app_given_no_timed_jobs_starts_no_scheduler(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    with TestClient(create_app(workspace)) as client:
        assert client.get("/api/health").json()["status"] == "ok"
        assert "APScheduler" not in {thread.name for thread in threading.enumerate()}
    assert not workspace.schedule_file().exists()
    with state_db(workspace).read() as conn:
        assert kv_get(conn, KV_SCHEDULE) is None
