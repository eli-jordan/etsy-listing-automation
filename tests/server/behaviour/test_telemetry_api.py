"""Requests recorded with the page view they belong to, and the browser's own timings."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings import __about__
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server import hosting
from etsy_listings.server.api.app import create_app

from tests.support.cli_host import ScriptedCliHost, completed
from tests.support.telemetry import recorded

VIEW = "5e551011.71e31"
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15"


def _event(**changes: Any) -> dict[str, Any]:
    event = {
        "kind": "resource",
        "name": "/api/files",
        "view": VIEW,
        "started_at": 1_797_500_000_000.0,
        "duration_ms": 80.5,
        "attributes": {"wait_ms": 60.0, "server_ms": 20.0, "initiator": "img"},
    }
    return event | changes


def _trace(server_timing: str) -> str:
    return server_timing.partition('desc="')[2].rstrip('"')


def test_a_call_is_recorded_by_route_with_its_page_view(client: TestClient, tmp_path: Path) -> None:
    with recorded(tmp_path) as timings:
        client.get("/api/listings/take-a-hike", headers={"X-Page-View": VIEW, "User-Agent": IPHONE})

    [request] = timings.query("SELECT * FROM requests")
    assert (request["route"], request["subject"], request["status"]) == (
        "GET /api/listings/{name}",
        "take-a-hike",
        200,
    )
    assert (request["session_id"], request["view_id"], request["device"]) == (
        "5e551011",
        VIEW,
        "phone",
    )
    assert request["duration_ms"] >= request["first_byte_ms"] > 0
    assert request["bytes"] > 0


def test_a_picture_gets_its_page_view_from_the_browsers_report(
    client: TestClient, tmp_path: Path
) -> None:
    with recorded(tmp_path) as timings:
        picture = client.get("/api/listings")
        trace = _trace(picture.headers["server-timing"])
        answer = client.post("/api/telemetry", json={"events": [_event(trace=trace)]})

    assert answer.status_code == 204
    assert timings.query("SELECT session_id, view_id, trace_id FROM requests") == [
        {"session_id": "5e551011", "view_id": VIEW, "trace_id": trace}
    ]
    [resource] = timings.query("SELECT route, wait_ms, server_ms, started FROM resources")
    assert resource == {
        "route": "GET /api/listings",
        "wait_ms": 60.0,
        "server_ms": 20.0,
        "started": "2026-12-17T09:33:20.000Z",
    }


def test_the_work_inside_a_request_shares_its_trace(client: TestClient, tmp_path: Path) -> None:
    with recorded(tmp_path) as timings:
        client.get("/api/listings", headers={"X-Page-View": VIEW})

    [request] = timings.query("SELECT trace_id FROM requests")
    [gather] = timings.query("SELECT * FROM work WHERE name = 'facts.gather'")
    assert (gather["trace_id"], gather["view_id"]) == (request["trace_id"], VIEW)


def test_page_views_and_interactions_read_back(client: TestClient, tmp_path: Path) -> None:
    view = _event(
        kind="view", name="/listings", attributes={"settled": True, "subject": None, "bytes": 10}
    )
    press = _event(kind="interaction", name="click", attributes={"page": "/listings"})
    with recorded(tmp_path) as timings:
        client.post("/api/telemetry", json={"events": [view, press]})

    assert timings.query("SELECT page, ready_ms, settled, bytes FROM page_views") == [
        {"page": "/listings", "ready_ms": 80.5, "settled": 1, "bytes": 10.0}
    ]
    assert timings.query("SELECT interaction, page FROM interactions") == [
        {"interaction": "click", "page": "/listings"}
    ]


@pytest.mark.parametrize("view", ["no-session", "a.b.c", "../x.y", ""])
def test_a_report_with_a_malformed_view_is_refused(client: TestClient, view: str) -> None:
    assert client.post("/api/telemetry", json={"events": [_event(view=view)]}).status_code == 422


def test_a_malformed_view_header_is_ignored(client: TestClient, tmp_path: Path) -> None:
    with recorded(tmp_path) as timings:
        assert client.get("/api/health", headers={"X-Page-View": "nonsense"}).status_code == 200

    assert timings.query("SELECT session_id, device FROM requests") == [
        {"session_id": None, "device": "other"}
    ]


def test_a_crash_is_recorded(workspace: Workspace, tmp_path: Path) -> None:
    app = create_app(workspace)

    @app.get("/api/crash")
    def crash() -> None:
        raise RuntimeError("boom")

    app.router.routes.insert(0, app.router.routes.pop())
    with recorded(tmp_path) as timings:
        TestClient(app, raise_server_exceptions=False).get("/api/crash")

    [request] = timings.query("SELECT route, attributes ->> 'error' AS error FROM requests")
    assert request == {"route": "GET /api/crash", "error": "RuntimeError"}


def test_nothing_changes_while_the_server_records_nothing(client: TestClient) -> None:
    assert "server-timing" not in client.get("/api/health").headers
    assert client.get("/api/app-config").json()["telemetry"] is False
    assert client.post("/api/telemetry", json={"events": [_event()]}).status_code == 204


def test_the_browser_is_told_the_server_records(client: TestClient, tmp_path: Path) -> None:
    with recorded(tmp_path):
        assert client.get("/api/app-config").json()["telemetry"] is True


@pytest.mark.parametrize(
    ("described", "version"), [("2cbf641-dirty\n", "2cbf641-dirty"), ("", __about__.VERSION)]
)
def test_a_server_records_into_its_workspace_under_its_commit(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch, described: str, version: str
) -> None:
    monkeypatch.delenv(hosting.TELEMETRY_VAR, raising=False)
    with hosting.timings(
        workspace, "server", host=ScriptedCliHost(runs={(): completed(described)})
    ) as recorder:
        pass

    assert workspace.telemetry_file().is_file()
    assert getattr(recorder, "version", None) == version


def test_the_seller_can_turn_recording_off(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(hosting.TELEMETRY_VAR, "off")
    with hosting.timings(workspace, "server"):
        pass

    assert not workspace.telemetry_file().exists()
