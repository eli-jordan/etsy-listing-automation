"""``/api/ai/runs``'s HTTP surface (the implementation plan's *Run contract*):
status codes, payloads, SSE framing and replay, reattaching, cancelling,
and that an AI run never waits on the plan/apply worker.

``create_app`` is given the two injection seams, ``seo_provider_factory``
and ``clients`` (its ``etsy_market``), wired to a
:class:`~tests.support.ai_runs.ChainProvider` and the in-memory Etsy market.
The chain's own step sequences are ``test_ai_runner.py``'s; this file checks
they reach the wire.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Any, cast

import pytest
from fastapi import Request
from fastapi.testclient import TestClient

from etsy_listings.core.application.ai.registry import AiRun
from etsy_listings.core.clients.etsy.fakes import FakeEtsyMarketClient
from etsy_listings.core.clients.printify.fakes import FakeCatalogClient
from etsy_listings.core.engine.context import EventSink, RunContext
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import sse
from etsy_listings.server.api.app import create_app

from tests.support.ai_runs import (
    DRAFTED_BRIEF,
    ChainProvider,
    seed_prompts,
    seeded_market,
    wait_for,
)
from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import copy_listing, edit_listing
from tests.support.clients import FakeClients
from tests.support.sse import frame_ids, parse_sse


def _context_factory(workspace: Workspace, on_event: EventSink | None) -> RunContext:
    kwargs = {"on_event": on_event} if on_event is not None else {}
    return RunContext(
        workspace=workspace,
        catalog=FakeCatalogClient([], {}, {}),
        printify=None,
        etsy=None,
        **kwargs,
    )


@contextmanager
def _client(
    root: Path, provider: ChainProvider, market: FakeEtsyMarketClient | None = None
) -> Iterator[TestClient]:
    workspace = Workspace.discover(root_override=root)
    market = market if market is not None else seeded_market()
    app = create_app(
        workspace,
        context_factory=_context_factory,
        seo_provider_factory=lambda _workspace, _ai: [provider],
        clients=FakeClients(etsy_market=market).factories(),
    )
    with TestClient(app) as client:
        yield client


@pytest.fixture
def provider() -> ChainProvider:
    return ChainProvider()


@pytest.fixture
def client(workspace_root: Path, provider: ChainProvider) -> Iterator[TestClient]:
    seed_prompts(workspace_root)
    with _client(workspace_root, provider) as test_client:
        yield test_client


def _start(client: TestClient, *, draft_brief: bool = False) -> dict[str, Any]:
    response = client.post("/api/ai/runs", json={"listing": LISTING, "draft_brief": draft_brief})
    assert response.status_code == 202, response.text
    body: dict[str, Any] = response.json()
    return body


def _finished(client: TestClient, run_id: str, *, timeout: float = 15.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        detail: dict[str, Any] = client.get(f"/api/ai/runs/{run_id}").json()
        if detail["phase"] != "running":
            return detail
        time.sleep(0.02)
    pytest.fail(f"AI run {run_id} never finished")


# --------------------------------------------------------------------- POST


def test_post_starts_a_run_and_returns_202_and_its_summary(client: TestClient) -> None:
    body = _start(client)

    assert body["listing"] == LISTING
    assert body["draft_brief"] is False
    assert body["phase"] == "running"
    assert [step["id"] for step in body["steps"]] == ["brief", "market", "seo"]
    assert body["finished_at"] is None
    assert body["created_at"]

    detail = _finished(client, body["id"])
    assert detail["phase"] == "done"
    assert detail["finished_at"] is not None
    assert [step["state"] for step in detail["steps"]] == ["skipped", "done", "done"]


def test_a_second_post_while_one_is_active_is_409_naming_it(
    client: TestClient, provider: ChainProvider
) -> None:
    gate = provider.gate("queries")
    first = _start(client)

    response = client.post("/api/ai/runs", json={"listing": LISTING, "draft_brief": False})

    assert response.status_code == 409
    assert response.json() == {"active_run": first["id"], "reason": None}
    gate.set()
    _finished(client, first["id"])


def test_a_finished_run_is_replaced_by_the_next(client: TestClient) -> None:
    first = _start(client)
    _finished(client, first["id"])

    second = _start(client)

    assert client.get("/api/ai/runs", params={"listing": LISTING}).json()["id"] == second["id"]
    assert client.get(f"/api/ai/runs/{first['id']}").status_code == 404
    _finished(client, second["id"])


def test_a_listing_a_deploy_holds_is_409_deploying_and_not_ready(client: TestClient) -> None:
    """ADR-0050's refusal on the wire: the reason is a code the editor words
    itself, and readiness carries the flag and the hint."""
    ai = client.app.state.services.ai  # type: ignore[attr-defined]  # -- TestClient types app as ASGIApp

    with ai.yield_to_deploy([LISTING]):
        refused = client.post("/api/ai/runs", json={"listing": LISTING, "draft_brief": False})
        readiness = client.get(f"/api/listings/{LISTING}/ai-seo/readiness").json()

    assert refused.status_code == 409
    assert refused.json() == {"active_run": None, "reason": "deploying"}
    assert readiness == {
        "ready": False,
        "reason": "This listing is deploying. AI Mode is back once the deploy finishes.",
        "has_design": True,
        "batch_pending": False,
        "deploying": True,
    }


def test_post_refuses_with_the_readiness_reason(workspace_root: Path, client: TestClient) -> None:
    """Which listings are ready is ``tests/core/behaviour/test_ai_readiness.py``'s;
    this is how a refusal reaches the wire."""
    edit_listing(workspace_root, brief=" ")

    response = client.post("/api/ai/runs", json={"listing": LISTING, "draft_brief": False})

    assert response.status_code == 409
    assert response.json() == {"active_run": None, "reason": "the listing brief is empty"}


def test_an_empty_brief_is_allowed_when_the_run_drafts_it(
    workspace_root: Path, client: TestClient
) -> None:
    edit_listing(workspace_root, brief="")

    detail = _finished(client, _start(client, draft_brief=True)["id"])

    assert detail["phase"] == "done"
    brief = next(e for e in detail["events"] if e["type"] == "brief")
    assert brief == {"type": "brief", "seq": brief["seq"], "text": DRAFTED_BRIEF, "written": True}
    assert client.get(f"/api/listings/{LISTING}").json()["brief"] == DRAFTED_BRIEF


def test_an_autosave_that_lands_after_the_drafted_brief_keeps_it(
    workspace_root: Path, client: TestClient
) -> None:
    """The editor's autosave sends only the fields the seller changed, and
    PATCH merges them into the file as it is when the write lock is taken --
    so a save the editor sent before the brief was written, served after,
    cannot erase it."""
    edit_listing(workspace_root, brief="")
    _finished(client, _start(client, draft_brief=True)["id"])

    saved = client.patch(f"/api/listings/{LISTING}", json={"etsy": {"section": "Apparel"}})

    assert saved.status_code == 200, saved.text
    assert saved.json()["brief"] == DRAFTED_BRIEF
    assert client.get(f"/api/listings/{LISTING}").json()["brief"] == DRAFTED_BRIEF


# ---------------------------------------------------------------------- GET


def test_get_by_listing_reattaches_to_the_current_run(
    client: TestClient, provider: ChainProvider
) -> None:
    gate = provider.gate("seo")
    run = _start(client)
    wait_for(provider.started["seo"].is_set)

    found = client.get("/api/ai/runs", params={"listing": LISTING})

    assert found.status_code == 200
    body = found.json()
    assert body["id"] == run["id"]
    assert body["phase"] == "running"
    assert [step["state"] for step in body["steps"]] == ["skipped", "done", "active"]
    gate.set()
    _finished(client, run["id"])


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("DELETE", f"/api/listings/{LISTING}", None),
        ("POST", f"/api/listings/{LISTING}/rename", {"new_name": "renamed"}),
    ],
)
def test_deleting_or_renaming_the_listing_forgets_its_finished_run(
    client: TestClient, method: str, path: str, body: dict[str, str] | None
) -> None:
    _finished(client, _start(client)["id"])

    assert client.request(method, path, json=body).status_code in {200, 204}

    assert client.get("/api/ai/runs", params={"listing": LISTING}).status_code == 404


def test_get_an_unknown_run_is_404(client: TestClient) -> None:
    assert client.get("/api/ai/runs", params={"listing": LISTING}).status_code == 404
    assert client.post("/api/ai/runs", json={"listing": "never-saved"}).status_code == 404
    assert client.get("/api/ai/runs/nope").status_code == 404
    assert client.get("/api/ai/runs/nope/events").status_code == 404
    assert client.delete("/api/ai/runs/nope").status_code == 404


def test_the_detail_carries_every_event_type(client: TestClient) -> None:
    detail = _finished(client, _start(client)["id"])

    types = [event["type"] for event in detail["events"]]
    assert set(types) == {"step", "queries", "market", "proposal", "phase"}
    assert [event["seq"] for event in detail["events"]] == list(range(1, len(types) + 1))
    proposal = next(e for e in detail["events"] if e["type"] == "proposal")
    assert {"proposal", "snapshot", "generated_at", "resolution", "stale"} <= set(proposal)
    assert "expires_at" not in proposal
    assert {"titles", "tags", "description_leads"} <= set(proposal["proposal"])
    market = next(e for e in detail["events"] if e["type"] == "market")
    assert market["snapshot"]["scored"] == 3
    assert detail["events"][-1] == {
        "type": "phase",
        "seq": len(types),
        "phase": "done",
        "message": None,
    }


# ---------------------------------------------------------------------- SSE


def test_the_stream_frames_every_event_and_replays_from_last_event_id(client: TestClient) -> None:
    run = _start(client)
    detail = _finished(client, run["id"])

    response = client.get(f"/api/ai/runs/{run['id']}/events")

    assert response.headers["content-type"].startswith("text/event-stream")
    frames = parse_sse(response.text)
    assert frame_ids(frames) == list(range(1, len(frames) + 1))
    assert [frame["event"] for frame in frames] == [e["type"] for e in detail["events"]]
    assert [frame["data"] for frame in frames] == detail["events"]
    assert frames[-1]["data"]["phase"] == "done"

    def replay(last_event_id: str) -> list[dict[str, Any]]:
        stream = client.get(
            f"/api/ai/runs/{run['id']}/events", headers={"Last-Event-ID": last_event_id}
        )
        return parse_sse(stream.text)

    assert replay("4") == frames[4:]
    assert replay("x") == frames


def test_closing_the_stream_does_not_cancel_the_run(
    workspace_root: Path, provider: ChainProvider
) -> None:
    """The browser leaving is the stream's generator seeing a disconnect;
    the run goes on."""
    seed_prompts(workspace_root)
    gate = provider.gate("seo")
    with _client(workspace_root, provider) as client:
        run_id = _start(client)["id"]
        run = client.app.state.services.ai.registry.get(run_id)  # type: ignore[attr-defined]  # -- TestClient types app as ASGIApp
        assert isinstance(run, AiRun)

        wait_for(provider.started["seo"].is_set)

        class Leaving:
            """Connected for the first poll, gone from the second."""

            polls = 0

            async def is_disconnected(self) -> bool:
                self.polls += 1
                return self.polls > 1

        async def read_until_gone() -> list[bytes]:
            frames = sse._frames(cast(Request, Leaving()), run, lambda e: e.seq, 0)
            return [frame async for frame in frames]

        # Its own thread: another test layer (Playwright) may leave this
        # thread with a running event loop, and asyncio.run refuses that.
        with ThreadPoolExecutor(1) as pool:
            frames = pool.submit(asyncio.run, read_until_gone()).result(timeout=15)

        assert frames[0].startswith(b"id: 1\n")
        assert run.phase == "running"
        assert not run.cancel_event.is_set()
        gate.set()

        assert _finished(client, run_id)["phase"] == "done"
        assert not run.cancel_event.is_set()


# ------------------------------------------------------------------- DELETE


def test_delete_cancels_a_running_run(client: TestClient, provider: ChainProvider) -> None:
    provider.gate("queries")
    run = _start(client)
    wait_for(provider.started["queries"].is_set)

    response = client.delete(f"/api/ai/runs/{run['id']}")

    assert response.status_code == 200
    assert response.json()["id"] == run["id"]
    detail = _finished(client, run["id"])
    assert detail["phase"] == "cancelled"
    assert provider.cancelled == ["queries"]
    assert "proposal" not in [event["type"] for event in detail["events"]]


def test_delete_on_a_finished_run_is_409(client: TestClient) -> None:
    run = _start(client)
    _finished(client, run["id"])

    assert client.delete(f"/api/ai/runs/{run['id']}").status_code == 409


# --------------------------------------------------------- beside plan/apply


def test_a_plan_run_finishes_while_another_listing_s_ai_run_is_in_flight(
    workspace_root: Path, client: TestClient, provider: ChainProvider
) -> None:
    """A deploy never queues behind AI work. Its own listing's is cancelled
    first (ADR-0050, ``tests/core/behaviour/test_deploy_precedence.py``); another
    listing's is left to run beside it."""
    copy_listing(workspace_root, "second")
    gate = provider.gate("seo")
    ai_run = _start(client)
    wait_for(provider.started["seo"].is_set)

    plan = client.post(
        "/api/runs", json={"kind": "plan", "scope": "listings", "listings": ["second"]}
    )
    assert plan.status_code == 202
    deadline = time.monotonic() + 15
    while client.get(f"/api/runs/{plan.json()['id']}").json()["phase"] != "ready":
        assert time.monotonic() < deadline, "the plan run waited on the AI run"
        time.sleep(0.02)

    assert client.get(f"/api/ai/runs/{ai_run['id']}").json()["phase"] == "running"
    gate.set()
    assert _finished(client, ai_run["id"])["phase"] == "done"


def test_leaving_the_app_cancels_active_runs(workspace_root: Path, provider: ChainProvider) -> None:
    seed_prompts(workspace_root)
    provider.gate("queries")
    with _client(workspace_root, provider) as client:
        run_id = _start(client)["id"]
        wait_for(provider.started["queries"].is_set)
        run = client.app.state.services.ai.registry.get(run_id)  # type: ignore[attr-defined]  # -- TestClient types app as ASGIApp

    assert run.phase == "cancelled"
    assert provider.cancelled == ["queries"]


def test_the_run_contract_is_in_openapi(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()

    paths = schema["paths"]
    assert set(paths["/api/ai/runs"]) == {"get", "post"}
    assert set(paths["/api/ai/runs/{run_id}"]) == {"get", "delete"}
    assert "get" in paths["/api/ai/runs/{run_id}/events"]
    assert "409" in paths["/api/ai/runs"]["post"]["responses"]
    events = schema["components"]["schemas"]["AiRunDetail"]["properties"]["events"]["items"]
    mapping = events["discriminator"]["mapping"]
    assert set(mapping) == {"step", "brief", "queries", "market", "proposal", "phase"}
