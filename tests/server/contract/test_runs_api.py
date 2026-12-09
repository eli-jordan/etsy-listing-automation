"""The runs resource's HTTP surface: payload shape, status codes, SSE framing
and ``openapi.json``, through a real ``TestClient``, because the thing under
test *is* the wire format. Which plans and applies the deployments allow is
``tests/core/behaviour/test_deployments.py``'s.

Every client is opened as ``with TestClient(app) as client:``: that runs the
FastAPI lifespan, which starts the deployment worker, and a run created
without it would sit `queued` forever.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any, cast

import pytest
from fastapi import Request
from fastapi.testclient import TestClient

from etsy_listings.core.clients.printify.fakes import FakeCatalogClient
from etsy_listings.core.engine.context import EventSink, RunContext
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import sse
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import a_context, copy_listing
from tests.support.gates import Gate
from tests.support.listings import applied, batch_naming
from tests.support.pipeline import a_deployable_context
from tests.support.sse import frame_ids, parse_sse

TERMINAL = {"ready", "applied", "failed", "stale", "cancelled"}


def _context_factory(workspace: Workspace, on_event: EventSink | None) -> RunContext:
    kwargs = {"on_event": on_event} if on_event is not None else {}
    return RunContext(
        workspace=workspace,
        catalog=FakeCatalogClient([], {}, {}),
        printify=None,
        etsy=None,
        **kwargs,
    )


@pytest.fixture
def client(workspace_root: Path) -> Iterator[TestClient]:
    workspace = Workspace.discover(root_override=workspace_root)
    app = create_app(workspace, context_factory=_context_factory)
    with TestClient(app) as test_client:
        yield test_client


class _GatedContexts:
    """The context factory, with the first run to ask for its context held at
    a gate: that run is then provably active (planning or applying), and any
    run created after it provably still queued behind it."""

    def __init__(self) -> None:
        self.gate = Gate("the first run's context")
        self._first = True

    def __call__(self, workspace: Workspace, on_event: EventSink | None) -> RunContext:
        first, self._first = self._first, False
        if first:
            self.gate.hold()
        return _context_factory(workspace, on_event)


@pytest.fixture
def held(workspace_root: Path) -> Iterator[tuple[TestClient, Gate]]:
    """A client whose first run holds in its active phase until the gate is
    released; the gate is released, whatever happens, before the lifespan
    joins the worker."""
    contexts = _GatedContexts()
    app = create_app(Workspace.discover(root_override=workspace_root), context_factory=contexts)
    with TestClient(app) as test_client:
        try:
            yield test_client, contexts.gate
        finally:
            contexts.gate.release()


def _phase(client: TestClient, run_id: str) -> str:
    phase: str = client.get(f"/api/runs/{run_id}").json()["phase"]
    return phase


def _wait_until_terminal(
    client: TestClient, run_id: str, *, timeout: float = 15.0
) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        detail: dict[str, Any] = client.get(f"/api/runs/{run_id}").json()
        if detail["phase"] in TERMINAL:
            return detail | {"events": _events(client, run_id)}
        time.sleep(0.05)
    pytest.fail(f"run {run_id} never reached a terminal phase")


def _events(client: TestClient, run_id: str) -> list[dict[str, Any]]:
    """The run's event log, read in-process: the API serves only the view folded from it."""
    run = cast(Any, client.app).state.services.deployments.get(run_id)
    return [event.model_dump(mode="json") for event in run.events]


def _merged(deltas: list[dict[str, Any]]) -> dict[str, Any]:
    """The view a page builds by merging each streamed delta over the last."""
    view: dict[str, Any] = {"listings": {}}
    for frame in deltas:
        view |= frame["data"]["run"]
        for name, patch in frame["data"]["listings"].items():
            view["listings"][name] = view["listings"].get(name, {}) | patch
    return view


def _post(client: TestClient, **body: object) -> dict[str, Any]:
    created: dict[str, Any] = client.post("/api/runs", json=body).json()
    return created


def _plan(client: TestClient, *listings: str, **extra: object) -> dict[str, Any]:
    return _post(
        client, kind="plan", scope="listings", listings=list(listings or [LISTING]), **extra
    )


def _apply(client: TestClient, expect: dict[str, str] | None = None) -> dict[str, Any]:
    return _post(client, kind="apply", scope="listings", listings=[LISTING], expect=expect or {})


def _planned(detail: dict[str, Any]) -> dict[str, str]:
    """Each listing's fingerprint; a listing planned again once its previews
    exist counts at its later event."""
    events = [event for event in detail["events"] if event["type"] == "listing_planned"]
    return {event["listing"]: event["fingerprint"] for event in events}


def _workspace_apply(client: TestClient, reviewed: str, expect: dict[str, str]) -> Any:
    body = {
        "kind": "apply",
        "scope": "workspace",
        "listings": list(expect),
        "expect": expect,
        "reviewed_run_id": reviewed,
    }
    return client.post("/api/runs", json=body)


def test_a_plan_run_is_created_read_marked_seen_and_listed(
    workspace_root: Path, client: TestClient
) -> None:
    copy_listing(workspace_root, "second")
    response = client.post(
        "/api/runs", json={"kind": "plan", "scope": "listings", "listings": [LISTING]}
    )

    assert response.status_code == 202
    body = response.json()
    assert (body["kind"], body["listings"], body["phase"]) == ("plan", [LISTING], "queued")
    assert (body["seen"], body["scope"], body["reviewed_run_id"]) == (False, "listings", None)
    datetime.fromisoformat(body["created_at"])
    other = _plan(client, "second")
    listed = client.get("/api/runs", params={"listing": "second"}).json()
    assert [row["id"] for row in listed] == [other["id"]]
    assert client.get("/api/runs", params={"listing": "never-touched"}).json() == []

    detail = _wait_until_terminal(client, body["id"])
    assert (detail["events"][0]["type"], detail["events"][0]["phase"]) == ("phase", "queued")
    assert all("occurred_at" in event for event in detail["events"] if event["type"] == "phase")
    assert any(e["type"] == "listing_planned" for e in detail["events"])
    planned = [e for e in detail["events"] if e["type"] == "listing_planned"][-1]
    view = detail["view"]
    assert (view["version"], view["phase"]) == (len(detail["events"]), "ready")
    assert view["listings"][LISTING]["plan"] == planned["plan"]
    assert view["listings"][LISTING]["fingerprint"] == planned["fingerprint"]

    seen = client.post(f"/api/runs/{body['id']}/seen")
    assert (seen.status_code, seen.json()["seen"]) == (200, True)
    _wait_until_terminal(client, other["id"])


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/runs/nope"),
        ("DELETE", "/api/runs/nope"),
        ("POST", "/api/runs/nope/seen"),
        ("GET", "/api/runs/nope/events"),
    ],
)
def test_an_unknown_run_is_404(client: TestClient, method: str, path: str) -> None:
    assert client.request(method, path).status_code == 404


def test_a_run_publishes_drafts_only_when_asked(client: TestClient) -> None:
    """Opt-in: omitted is a draft-only run; ``publish`` adds the
    ``etsy_activate`` stage to the plan the seller reviews."""
    plain = _plan(client)
    assert plain["publish"] is False
    plain_detail = _wait_until_terminal(client, plain["id"])
    publishing = _plan(client, publish=True)
    assert publishing["publish"] is True
    publishing_detail = _wait_until_terminal(client, publishing["id"])

    def stages(detail: dict[str, Any]) -> list[str]:
        planned = [e for e in detail["events"] if e["type"] == "listing_planned"][-1]
        return [sp["stage"] for sp in planned["plan"]["stage_plans"]]

    assert "etsy_activate" not in stages(plain_detail)
    assert stages(publishing_detail)[-1] == "etsy_activate"


@pytest.mark.parametrize(
    ("payload", "message"),
    [
        ({}, "kind"),
        ({"kind": "plan"}, "scope"),
        ({"scope": "workspace"}, "kind"),
        ({"kind": "plan", "scope": "workspace", "listings": []}, "listings"),
        ({"kind": "plan", "scope": "workspace", "expect": {}}, "expect"),
        (
            {"kind": "apply", "scope": "workspace", "listings": [LISTING], "expect": {}},
            "reviewed_run_id",
        ),
    ],
)
def test_workspace_request_shapes_are_validated(
    client: TestClient, payload: dict[str, object], message: str
) -> None:
    response = client.post("/api/runs", json=payload)

    assert response.status_code == 422
    assert message in response.text


def test_a_workspace_plan_and_its_apply(workspace_root: Path, client: TestClient) -> None:
    """The plan resolves sorted names on the server; the apply reuses its
    exact targets and keeps the reviewed plan; an apply differing from it is
    409 with the refusal."""
    copy_listing(workspace_root, "second")
    response = client.post("/api/runs", json={"kind": "plan", "scope": "workspace"})
    assert response.status_code == 202
    reviewed = response.json()
    assert (reviewed["scope"], reviewed["listings"]) == ("workspace", ["second", LISTING])
    expect = _planned(_wait_until_terminal(client, reviewed["id"]))

    differing = _workspace_apply(client, reviewed["id"], {**expect, "second": "sha256:" + "0" * 64})
    assert differing.status_code == 409
    assert differing.json() == {
        "detail": "apply fingerprints must exactly match the reviewed workspace plan"
    }
    assert client.get("/api/runs", params={"scope": "workspace"}).json()[0]["id"] == reviewed["id"]

    applied_run = _workspace_apply(client, reviewed["id"], expect)
    assert applied_run.status_code == 202
    body = applied_run.json()
    assert (body["scope"], body["reviewed_run_id"]) == ("workspace", reviewed["id"])
    assert client.get("/api/runs", params={"scope": "workspace"}).json()[0]["id"] == body["id"]
    assert _phase(client, reviewed["id"]) == "ready"
    _wait_until_terminal(client, body["id"])


def _reviewed_batch(workspace_root: Path, *listings: str) -> None:
    """Batch ``b1`` naming ``listings``, every row marked reviewed."""
    store = batch_naming(Workspace.discover(root_override=workspace_root), "b1", *listings)
    batch = store.load("b1")
    assert batch is not None
    batch.rows = [row.model_copy(update={"reviewed": True}) for row in batch.rows]
    store.save(batch)


def test_a_batch_plan_resolves_its_reviewed_undeployed_rows_on_the_server(
    workspace_root: Path, client: TestClient
) -> None:
    copy_listing(workspace_root, "second")
    copy_listing(workspace_root, "already-out")
    _reviewed_batch(workspace_root, "second", "already-out", LISTING)
    applied(Workspace.discover(root_override=workspace_root), "already-out")

    response = client.post("/api/runs", json={"kind": "plan", "scope": "batch", "batch_id": "b1"})

    assert response.status_code == 202
    body = response.json()
    assert (body["scope"], body["batch_id"]) == ("batch", "b1")
    assert body["listings"] == ["second", LISTING]
    detail = _wait_until_terminal(client, body["id"])
    batch_runs = client.get("/api/runs", params={"scope": "batch", "batch": "b1"}).json()
    assert batch_runs[0]["id"] == body["id"]
    assert client.get("/api/runs", params={"listing": LISTING}).json() == []
    rows = client.get("/api/batches/b1").json()["rows"]
    assert [row["deployable"] for row in rows] == [True, False, True]

    expect = _planned(detail)
    apply_body = {
        "kind": "apply",
        "scope": "batch",
        "batch_id": "b1",
        "listings": list(expect),
        "expect": expect,
        "reviewed_run_id": body["id"],
    }
    assert client.post("/api/runs", json={**apply_body, "batch_id": "b2"}).status_code == 409
    applied_run = client.post("/api/runs", json=apply_body)
    assert applied_run.status_code == 202
    assert applied_run.json()["reviewed_run_id"] == body["id"]
    _wait_until_terminal(client, applied_run.json()["id"])


def test_a_batch_plan_with_nothing_to_deploy_is_409_and_an_unknown_batch_404(
    workspace_root: Path, client: TestClient
) -> None:
    store = batch_naming(Workspace.discover(root_override=workspace_root), "b1", LISTING)
    assert store.load("b1") is not None, "the one row is not reviewed"

    nothing = client.post("/api/runs", json={"kind": "plan", "scope": "batch", "batch_id": "b1"})
    unknown = client.post("/api/runs", json={"kind": "plan", "scope": "batch", "batch_id": "b9"})

    assert nothing.status_code == 409
    assert "no reviewed listings with changes to deploy" in nothing.text
    assert unknown.status_code == 404


def test_a_listing_apply_requires_the_post_preview_fingerprint(workspace_root: Path) -> None:
    """The initial plan's pending media is superseded before review is ready:
    applying that first fingerprint is stale."""
    seeded = a_deployable_context(workspace_root)

    def context(workspace: Workspace, on_event: EventSink | None) -> RunContext:
        return a_context(
            workspace.root,
            catalog=seeded.catalog,
            printify=seeded.printify,
            etsy=seeded.etsy,
            on_event=on_event,
        )

    with TestClient(create_app(seeded.workspace, context_factory=context)) as client:
        detail = _wait_until_terminal(client, _plan(client)["id"])
        assert detail["phase"] == "ready"
        initial, latest = [e for e in detail["events"] if e["type"] == "listing_planned"]
        assert initial["fingerprint"] != latest["fingerprint"]
        initial_media = _stage_plan(initial, "etsy_media")
        latest_media = _stage_plan(latest, "etsy_media")
        assert initial_media["outcome"]["reason"] == "4 images (pending render for 4 images)"
        assert latest_media["outcome"]["reason"] == "4 images, never uploaded"
        assert all(sp["outcome"]["type"] != "blocked" for sp in latest["plan"]["stage_plans"])

        stale_run = _apply(client, {LISTING: initial["fingerprint"]})
        stale = _wait_until_terminal(client, stale_run["id"])
        assert stale["phase"] == "stale", stale
        failure = next(e for e in stale["events"] if e["type"] == "listing_failed")
        assert failure["stale_plan"] == latest["plan"]
        assert not any(e["type"] == "stage_applying" for e in stale["events"])

        done = _wait_until_terminal(client, _apply(client, {LISTING: latest["fingerprint"]})["id"])
        assert done["phase"] == "applied", done


def _stage_plan(planned: dict, stage: str) -> dict:
    return next(sp for sp in planned["plan"]["stage_plans"] if sp["stage"] == stage)


@pytest.mark.parametrize(
    ("reviewed_run_id", "refusal"),
    [(None, "not ready"), ("missing-review", "not a workspace plan")],
)
def test_workspace_apply_requires_a_ready_workspace_plan(
    held: tuple[TestClient, Gate], reviewed_run_id: str | None, refusal: str
) -> None:
    client, gate = held
    planning = client.post("/api/runs", json={"kind": "plan", "scope": "workspace"}).json()
    gate.wait_entered()

    response = _workspace_apply(client, reviewed_run_id or planning["id"], {})

    assert response.status_code == 409
    assert refusal in response.text
    assert _phase(client, planning["id"]) == "planning"
    gate.release()
    assert _wait_until_terminal(client, planning["id"])["phase"] == "ready"


def test_create_is_refused_409_when_the_listing_is_already_active(
    held: tuple[TestClient, Gate],
) -> None:
    client, gate = held
    first = _plan(client)
    gate.wait_entered()

    second = client.post(
        "/api/runs",
        json={"kind": "apply", "scope": "listings", "listings": [LISTING], "expect": {}},
    )

    assert second.status_code == 409
    assert second.json() == {
        "detail": "A deploy is already running for these listings.",
        "active_run": first["id"],
    }
    assert _phase(client, first["id"]) == "planning"
    gate.release()
    assert _wait_until_terminal(client, first["id"])["phase"] == "ready"


def test_cancel_an_apply_run_is_409(held: tuple[TestClient, Gate]) -> None:
    client, gate = held
    created = _apply(client)
    gate.wait_entered()
    assert _phase(client, created["id"]) == "applying"

    assert client.delete(f"/api/runs/{created['id']}").status_code == 409
    assert _phase(client, created["id"]) == "applying"
    gate.release()
    assert _wait_until_terminal(client, created["id"])["phase"] == "applied"


def test_cancel_a_queued_plan_run(workspace_root: Path, held: tuple[TestClient, Gate]) -> None:
    client, gate = held
    copy_listing(workspace_root, "second")
    first = _plan(client)
    gate.wait_entered()
    second = _plan(client, "second")
    assert _phase(client, second["id"]) == "queued"

    response = client.delete(f"/api/runs/{second['id']}")

    assert response.status_code == 200
    assert response.json()["phase"] == "cancelled"
    assert _phase(client, first["id"]) == "planning"
    gate.release()
    assert _wait_until_terminal(client, first["id"])["phase"] == "ready"
    assert _phase(client, second["id"]) == "cancelled"


def test_a_plan_run_streams_its_full_event_sequence(client: TestClient) -> None:
    """Every event a plan run produces, in order, through the real SSE route,
    as an unbuffered stream that replays from ``Last-Event-ID``."""
    created = _plan(client)

    response = client.get(f"/api/runs/{created['id']}/events")

    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.headers["cache-control"] == "no-cache"
    assert response.headers["x-accel-buffering"] == "no"
    deltas = parse_sse(response.text)
    assert frame_ids(deltas) == list(range(1, len(deltas) + 1))
    assert {frame["event"] for frame in deltas} == {"delta"}
    assert deltas[0]["data"]["run"]["phase"] == "queued"
    assert _merged(deltas) == client.get(f"/api/runs/{created['id']}").json()["view"]
    assert _merged(deltas)["phase"] == "ready"
    types = [e["type"] for e in _events(client, created["id"])]
    assert len(types) == len(deltas)
    assert {"stage_checking", "stage_planned", "listing_planned", "preview_rendered"} <= set(types)

    def replay(last_event_id: str) -> list[dict[str, Any]]:
        stream = client.get(
            f"/api/runs/{created['id']}/events", headers={"Last-Event-ID": last_event_id}
        )
        return parse_sse(stream.text)

    assert len(deltas) > 3
    assert frame_ids(replay("3")) == frame_ids(deltas)[3:]
    assert replay("not-a-number")[0]["data"]["run"]["phase"] == "queued"


def test_an_apply_run_streams_its_full_event_sequence(client: TestClient) -> None:
    created = _apply(client)

    deltas = parse_sse(client.get(f"/api/runs/{created['id']}/events").text)
    view = _merged(deltas)
    types = {e["type"] for e in _events(client, created["id"])}

    assert view == client.get(f"/api/runs/{created['id']}").json()["view"]
    assert (view["phase"], view["apply_started"]) == ("applied", True)
    assert {"stage_applying", "stage_applied", "progress"} <= types
    runtime = view["listings"][LISTING]["stage_runtime"]
    assert runtime
    assert {status["kind"] for status in runtime.values()} == {"applied"}


def test_closing_the_stream_does_not_cancel_the_run(workspace_root: Path) -> None:
    """The browser leaving is the stream's generator seeing a disconnect;
    the run goes on, and a later connection can replay it."""
    contexts = _GatedContexts()
    app = create_app(Workspace.discover(root_override=workspace_root), context_factory=contexts)
    with TestClient(app) as client:
        try:
            created = _plan(client)
            contexts.gate.wait_entered()
            run = app.state.services.deployments.get(created["id"])

            class Leaving:
                """Connected for the first poll, gone from the second."""

                polls = 0

                async def is_disconnected(self) -> bool:
                    self.polls += 1
                    return self.polls > 1

            async def read_until_gone() -> list[bytes]:
                frames = sse._frames(cast(Request, Leaving()), run, lambda e: e.id, 0)
                return [frame async for frame in frames]

            # Its own thread: another test layer (Playwright) may leave this
            # thread with a running event loop, and asyncio.run refuses that.
            with ThreadPoolExecutor(1) as pool:
                frames = pool.submit(asyncio.run, read_until_gone()).result(timeout=15)

            assert frames[0].startswith(b"id: 1\nevent: phase\n")
            assert run.phase == "planning"
            assert not run.cancel_requested
            contexts.gate.release()

            assert _wait_until_terminal(client, created["id"])["phase"] == "ready"
            replayed = parse_sse(client.get(f"/api/runs/{created['id']}/events").text)
            assert replayed[-1]["data"]["run"]["phase"] == "ready"
        finally:
            contexts.gate.release()


def test_the_run_view_appears_in_openapi(client: TestClient) -> None:
    definitions = client.get("/openapi.json").json()["components"]["schemas"]

    assert {"RunView", "ListingRunView", "Applying", "Applied", "Failed"} <= definitions.keys()
    for detail_name in ("PlanRunDetail", "ApplyRunDetail"):
        assert definitions[detail_name]["properties"]["view"]["$ref"].endswith("/RunView")
