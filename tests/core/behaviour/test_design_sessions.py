"""Seller sessions (technical design, *Threads and turns*): the run the design agent opens
with ``etsy-listings design session`` when the seller asks for changes in the order's thread.
It takes writes under the shop's spend cap and no version cap until the app's next job, the
buyer's approval or an hour without a write closes it, with one timeline entry and its cost."""

from __future__ import annotations

import contextlib
import itertools
import json
import threading
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.application.orders.agent_api import (
    AgentVersion,
    add_version,
    log,
    open_session,
    photo_crop,
)
from etsy_listings.core.application.orders.design_runs import DesignRuns, request_run
from etsy_listings.core.application.orders.design_sessions import (
    CLOSED_BY_APPROVAL,
    CLOSED_BY_JOB,
    CLOSED_IDLE,
)
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.errors import ConflictError
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, transitions
from etsy_listings.core.orders.runs import load_run, order_runs, run_dir
from etsy_listings.core.orders.transitions import TransitionRefusedError
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.print_files import FakeUpscaler
from tests.support.t3 import (
    LINK,
    THREAD,
    DesignAgent,
    Turn,
    key_design,
    turn_busy,
    turn_finished,
)

RECEIPT = 4270811257
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
NB = "nano-banana-2.1"
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"questions": [PHOTO], "proofs": [{"model": NB}]},
    )
    workspace = Workspace.discover(root_override=workspace_root)
    order = CustomPart(receipt=RECEIPT, listing=LISTING, variant=Variant(colour="Black", size="L"))
    transitions.intake(OrderStore(workspace), order, at=NOW)
    return workspace


def _photo_ok(workspace: Workspace) -> Any:
    def check(run: str) -> Turn:
        photo_crop(workspace, run, key_design(), None, at=NOW)
        return turn_finished({"summary": "Cropped."})

    return check


@pytest.fixture
def started(workspace: Workspace) -> Iterator[list[DesignRuns]]:
    """Queues a test made: the order is cancelled at the end, so their watches stop."""
    queues: list[DesignRuns] = []
    yield queues
    with contextlib.suppress(TransitionRefusedError):
        transitions.cancelled(OrderStore(workspace), RECEIPT, at=NOW)
    for queue in queues:
        queue.tick()
        assert queue.wait(timeout=10)


def _checked(workspace: Workspace, started: list[DesignRuns], wall: list[datetime]) -> DesignRuns:
    """The photo check done, so the order has its thread and a generate run that works on."""
    busy = lambda _run: turn_busy()  # noqa: E731 -- the order's later jobs never end here
    jobs = {"photo-check": _photo_ok(workspace), "generate": busy, "edit": busy}
    agent = DesignAgent(workspace, jobs, clock=lambda: wall[0])
    queue = DesignRuns(
        workspace,
        T3Client(agent.host()),
        clock=lambda: wall[0],
        delays=lambda: itertools.repeat(0.01),
        idle_grace=0,
    )
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    queue.tick()
    for _ in range(500):
        if any(r.job == "generate" and r.sent_at for r in order_runs(workspace, RECEIPT)):
            return queue
        threading.Event().wait(0.01)
    raise AssertionError("the generate run was never sent")


def _add(workspace: Workspace, run: str, at: datetime = NOW) -> Any:
    return add_version(workspace, run, key_design(), AgentVersion(NB, "Ok"), FakeUpscaler(), at=at)


def _agent_runs(workspace: Workspace) -> list[dict[str, Any]]:
    return [e.payload for e in OrderStore(workspace).events(RECEIPT) if e.kind == "agent_run"]


def test_a_session_opens_in_the_order_s_thread_with_no_version_cap(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    _checked(workspace, started, [NOW])

    record = open_session(workspace, str(RECEIPT), at=NOW)

    assert (record.job, record.state) == ("session", "interactive")
    assert (record.thread_id, record.link) == (THREAD, LINK)
    assert record.caps is not None
    assert (record.caps.max_versions, record.caps.max_spend) == (None, 0.6)
    brief = (run_dir(workspace, record) / "brief.txt").read_text(encoding="utf-8")
    assert f"Run: {record.id}" in brief
    for _ in range(10):
        _add(workspace, record.id)
    assert open_session(workspace, str(RECEIPT), at=NOW).id == record.id


def test_a_session_s_first_version_moves_the_order_to_proof_ready(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    _checked(workspace, started, [NOW])
    record = open_session(workspace, str(RECEIPT), at=NOW)

    _add(workspace, record.id)

    order = OrderStore(workspace).require_custom(RECEIPT)
    assert (order.status, order.current_version) == ("awaiting_review", "v1")


def test_the_app_s_next_job_closes_the_session_with_its_cost(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    wall = [NOW]
    queue = _checked(workspace, started, wall)
    record = open_session(workspace, str(RECEIPT), at=NOW)
    _add(workspace, record.id)
    ledger = {"id": "a1", "state": "reserved", "model": NB, "cost": 0.03}
    (run_dir(workspace, record) / "ledger.jsonl").write_bytes(f"{json.dumps(ledger)}\n".encode())
    store = OrderStore(workspace)
    transitions.proof_sent(store, RECEIPT, at=NOW, settings=CustomDesignsSettings())
    transitions.reply_classified(
        store, RECEIPT, classification="changes", at=NOW, settings=CustomDesignsSettings()
    )

    request_run(workspace, RECEIPT, job="edit", at=NOW, notes="Bigger")
    queue.tick()
    for _ in range(500):
        # The entry lands after the run's own record, so the record alone is too early.
        if any(e["run"] == record.id for e in _agent_runs(workspace)):
            break
        threading.Event().wait(0.01)

    closed = load_run(workspace, record.id)
    assert (closed.state, closed.summary, closed.spend) == ("finished", CLOSED_BY_JOB, 0.03)
    [entry] = [e for e in _agent_runs(workspace) if e["run"] == record.id]
    assert (entry["job"], entry["versions"], entry["spend"]) == ("session", ["v1"], 0.03)
    with pytest.raises(ConflictError, match="open a new one with `etsy-listings"):
        _add(workspace, record.id)


def test_a_session_closes_an_hour_after_its_last_write(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    wall = [NOW]
    queue = _checked(workspace, started, wall)
    record = open_session(workspace, str(RECEIPT), at=NOW)
    log(workspace, record.id, "Trying a red collar.", at=NOW + timedelta(minutes=30))

    wall[0] = NOW + timedelta(minutes=89)
    queue.tick()
    assert load_run(workspace, record.id).state == "interactive"
    wall[0] = NOW + timedelta(minutes=90)
    queue.tick()

    assert load_run(workspace, record.id).summary == CLOSED_IDLE
    with pytest.raises(ConflictError, match="open a new one with `etsy-listings"):
        _add(workspace, record.id, at=wall[0])
    assert open_session(workspace, str(RECEIPT), at=wall[0]).id != record.id


def test_the_buyer_s_approval_closes_the_session(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    wall = [NOW]
    queue = _checked(workspace, started, wall)
    record = open_session(workspace, str(RECEIPT), at=NOW)
    _add(workspace, record.id)
    store = OrderStore(workspace)
    settings = CustomDesignsSettings()
    transitions.proof_sent(store, RECEIPT, at=NOW, settings=settings)
    transitions.reply_classified(
        store, RECEIPT, classification="approval", at=NOW, settings=settings
    )

    queue.tick()

    assert load_run(workspace, record.id).summary == CLOSED_BY_APPROVAL
    with pytest.raises(ConflictError):
        open_session(workspace, str(RECEIPT), at=NOW)


def test_a_session_past_its_spend_cap_takes_no_writes(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    _checked(workspace, started, [NOW])
    record = open_session(workspace, str(RECEIPT), at=NOW)
    entries = [{"id": f"e{n}", "state": "reserved", "model": NB, "cost": 0.31} for n in range(2)]
    lines = "".join(f"{json.dumps(entry)}\n" for entry in entries)
    (run_dir(workspace, record) / "ledger.jsonl").write_bytes(lines.encode())

    with pytest.raises(ConflictError, match="budget: tell the seller, and open a"):
        _add(workspace, record.id)

    fresh = open_session(workspace, str(RECEIPT), at=NOW)
    assert fresh.id != record.id, "the seller said carry on: a fresh session"
    assert (load_run(workspace, record.id).state, load_run(workspace, record.id).spend) == (
        "finished",
        0.62,
    )
    _add(workspace, fresh.id)
