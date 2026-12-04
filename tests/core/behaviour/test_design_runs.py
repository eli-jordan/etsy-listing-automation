"""Design runs (technical design, *The design agent*; ADR-0065; plan PR 8): the
queue that starts T3 Code agent sessions of the custom-order-design skill, driven
through a scripted ``t3`` that answers as spike 10 saw it (P4, P7)."""

from __future__ import annotations

import itertools
import threading
import time
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.application.orders.agent_api import (
    AgentVersion,
    add_version,
    log,
    photo_crop,
)
from etsy_listings.core.application.orders.design_runs import (
    DesignRuns,
    request_classify,
    request_run,
    thread_title,
)
from etsy_listings.core.application.orders.t3_project import (
    SERVER_VAR,
    own_checkout,
    run_host_words,
)
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.orders import Order, OrderStore, Variant, transitions
from etsy_listings.core.orders.runs import RunLogLine, RunRecord, load_run, order_runs, save_run
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.cli_host import ScriptedCliHost, completed
from tests.support.t3 import (
    LINK,
    T3_NOT_RUNNING,
    T3_PATH,
    THREAD,
    DesignAgent,
    JobAnswer,
    key_design,
    t3_asking,
    t3_completed,
    t3_failed,
    t3_listed,
    t3_shown,
)

RECEIPT = 4270811257
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}


class Clock:
    """The monotonic clock a run's deadline reads; a test moves it on."""

    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"questions": [PHOTO], "proofs": [{"model": "nano-banana-2.1"}]},
    )
    _design_runs(workspace_root, t3_project="shop-workspace", provider="claudeAgent")
    workspace = Workspace.discover(root_override=workspace_root)
    store = OrderStore(workspace)
    order = Order(
        receipt=RECEIPT, listing=LISTING, ordered_at=NOW, variant=Variant(colour="Black", size="L")
    )
    transitions.intake(store, order, at=NOW)
    return workspace


def _design_runs(root: Path, **settings: Any) -> None:
    path = root / "settings.yaml"
    document = (yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None) or {}
    custom = document.setdefault("custom_designs", {})
    custom["design_runs"] = {**custom.get("design_runs", {}), **settings}
    path.write_bytes(yaml.safe_dump(document).encode())


def _queue(workspace: Workspace, *answers: Any, clock: Clock | None = None) -> DesignRuns:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): answers[0]},
        runs={("thread", "show"): t3_shown()},
    )
    return DesignRuns(workspace, T3Client(host), clock=lambda: NOW, monotonic=clock or Clock())


@pytest.fixture
def started() -> Iterator[list[DesignRuns]]:
    """Queues a test made; their run threads are waited for at the end."""
    queues: list[DesignRuns] = []
    yield queues
    for queue in queues:
        assert queue.wait(timeout=10)


def _photo_ok(workspace: Workspace) -> JobAnswer:
    def check(run: str) -> ProcessResult:
        photo_crop(workspace, run, key_design(), None)
        return t3_completed({"summary": "One dog, sharp, cropped to her head."})

    return check


def _saves_a_version(workspace: Workspace) -> Any:
    def generate(run: str) -> ProcessResult:
        add_version(workspace, run, key_design(), AgentVersion("nano-banana-2.1", "Likeness ok"))
        return t3_completed({"summary": "One version."})

    return generate


def _status(workspace: Workspace) -> str:
    return OrderStore(workspace).require(RECEIPT).status


def _agent_runs(workspace: Workspace) -> list[dict[str, Any]]:
    events = OrderStore(workspace).events(RECEIPT)
    return [event.payload for event in events if event.kind == "agent_run"]


def _run_until_idle(queue: DesignRuns) -> None:
    """The ``design_runs`` job, every minute until nothing is left to start."""
    for _ in range(5):
        queue.tick()
        assert queue.wait(timeout=10)


def test_a_generate_run_adds_versions_and_moves_the_order_to_pick_a_proof(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    def generate(run: str) -> ProcessResult:
        add_version(workspace, run, key_design(), AgentVersion("nano-banana-2.1", "Likeness ok"))
        return t3_completed({"summary": "One version; the markings match.", "spend": 0.12})

    queue = _queue(
        workspace, DesignAgent({"photo-check": _photo_ok(workspace), "generate": generate})
    )
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require(RECEIPT)
    assert order.status == "awaiting_review"
    assert [(v.model, v.verdict, v.warning) for v in order.versions] == [
        ("nano-banana-2.1", "Likeness ok", None)
    ]
    assert [(e["job"], e["outcome"], e["thread"]) for e in _agent_runs(workspace)] == [
        ("photo-check", "completed", THREAD),
        ("generate", "completed", THREAD),
    ]
    assert _agent_runs(workspace)[1]["versions"] == [order.versions[0].id]
    assert _agent_runs(workspace)[1]["summary"] == "One version; the markings match."
    assert order.current_version == order.versions[0].id


def test_an_edit_run_makes_the_version_it_saved_current(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    def save(run: str) -> ProcessResult:
        add_version(workspace, run, key_design(), AgentVersion("nano-banana-2.1", "Likeness ok"))
        return t3_completed({"summary": "Saved."})

    queue = _queue(
        workspace,
        DesignAgent({"photo-check": _photo_ok(workspace), "generate": save, "edit": save}),
    )
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)
    store = OrderStore(workspace)
    sent = store.require(RECEIPT).versions[0].id
    settings = CustomDesignsSettings()
    transitions.proof_sent(store, RECEIPT, at=NOW, settings=settings)
    transitions.reply_classified(
        store, RECEIPT, classification="changes", at=NOW, settings=settings
    )

    request_run(workspace, RECEIPT, job="edit", at=NOW, notes="Greener eyes")
    _run_until_idle(queue)

    order = store.require(RECEIPT)
    assert order.status == "awaiting_review"
    assert order.current_version not in (None, sent)
    assert order.current_version == order.versions[-1].id


def test_t3_not_running_blocks_the_order_and_blocked_retry_runs_it_once_t3_is_up(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    answers: dict[str, JobAnswer] = {"photo-check": lambda _run: T3_NOT_RUNNING}
    queue = _queue(workspace, DesignAgent(answers))
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require(RECEIPT)
    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert order.blocked_reason.cause == "t3_not_running"

    answers["photo-check"] = _photo_ok(workspace)
    answers["generate"] = _saves_a_version(workspace)
    queue.retry_blocked()
    _run_until_idle(queue)

    assert _status(workspace) == "awaiting_review"
    assert [run.state for run in order_runs(workspace, RECEIPT)] == [
        "finished",
        "finished",
    ]


def _one_version(workspace: Workspace) -> JobAnswer:
    def generate(run: str) -> ProcessResult:
        add_version(workspace, run, key_design(), AgentVersion("nano-banana-2.1", "Likeness ok"))
        return t3_completed({"summary": "One version."})

    return generate


def _waiting_on_the_buyer(workspace: Workspace, queue: DesignRuns) -> None:
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)
    transitions.proof_sent(OrderStore(workspace), RECEIPT, at=NOW, settings=CustomDesignsSettings())


def test_a_failed_classify_run_warns_and_leaves_the_order_waiting_on_the_buyer(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    """The buyer's message is on the timeline either way; blocking the order would stop its
    reply clock for a run that only reads."""
    answers: dict[str, JobAnswer] = {
        "photo-check": _photo_ok(workspace),
        "generate": _one_version(workspace),
        "classify": lambda _run: t3_failed("The model refused."),
    }
    queue = _queue(workspace, DesignAgent(answers))
    started.append(queue)
    _waiting_on_the_buyer(workspace, queue)

    request_classify(workspace, RECEIPT, messages=["1"], notes="Looks great!", at=NOW)
    _run_until_idle(queue)

    assert _status(workspace) == "proof_sent"
    warnings = [e.payload for e in OrderStore(workspace).events(RECEIPT) if e.kind == "warning"]
    assert warnings[-1]["title"] == "Couldn't read the buyer's message"
    assert "The model refused." in str(warnings[-1]["detail"])


def test_a_classify_run_t3_never_started_runs_again_at_blocked_retry(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    answers: dict[str, JobAnswer] = {
        "photo-check": _photo_ok(workspace),
        "generate": _one_version(workspace),
        "classify": lambda _run: T3_NOT_RUNNING,
    }
    queue = _queue(workspace, DesignAgent(answers))
    started.append(queue)
    _waiting_on_the_buyer(workspace, queue)
    request_classify(workspace, RECEIPT, messages=["1"], notes="Approved!", at=NOW)
    _run_until_idle(queue)
    assert _status(workspace) == "proof_sent"

    answers["classify"] = lambda _run: t3_completed(
        {"summary": "Approves the proof.", "classification": "approval"}
    )
    queue.retry_blocked()
    _run_until_idle(queue)

    assert _status(workspace) == "approved"


def test_a_failed_run_blocks_the_order_with_its_error(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    queue = _queue(workspace, DesignAgent({"photo-check": lambda _run: t3_failed("Kie: 402")}))
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    reason = OrderStore(workspace).require(RECEIPT).blocked_reason
    assert reason is not None
    assert (reason.cause, reason.detail) == ("run_failed", "Kie: 402")
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["failed"]


def _stuck(clock: Clock, entered: threading.Event) -> Any:
    """A run that never ends: it waits out its deadline, as ``run_managed`` does before the
    host kills the process tree."""

    def answer(*_: Any, deadline: Deadline, cancel_event: threading.Event | None, **__: Any) -> Any:
        entered.set()
        while not deadline.expired and not (cancel_event and cancel_event.is_set()):
            threading.Event().wait(0.01)
        return ProcessResult(
            None, "", "", timed_out=deadline.expired, cancelled=not deadline.expired
        )

    return answer


def test_a_stuck_run_is_stopped_at_its_timeout(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    _design_runs(workspace.root, timeout_minutes=20)
    clock, entered = Clock(), threading.Event()
    queue = _queue(workspace, _stuck(clock, entered), clock=clock)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    queue.tick()
    assert entered.wait(10)
    clock.now += 19 * 60
    assert not queue.wait(timeout=0.2)
    clock.now += 60
    assert queue.wait(timeout=10)

    reason = OrderStore(workspace).require(RECEIPT).blocked_reason
    assert reason is not None
    assert reason.cause == "run_failed"
    assert "20 minutes" in reason.detail
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["timed_out"]


def _new_order(workspace: Workspace, receipt: int) -> None:
    order = Order(
        receipt=receipt, listing=LISTING, ordered_at=NOW, variant=Variant(colour="Black", size="L")
    )
    transitions.intake(OrderStore(workspace), order, at=NOW)
    request_run(workspace, receipt, job="photo-check", at=NOW)


def test_no_more_than_max_concurrent_runs_run_at_once(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    _design_runs(workspace.root, max_concurrent=2)
    release, lock = threading.Event(), threading.Lock()
    entered = threading.Semaphore(0)
    running, most = [0], [0]

    def held(_run: str) -> ProcessResult:
        with lock:
            running[0] += 1
            most[0] = max(most[0], running[0])
        entered.release()
        release.wait(10)
        with lock:
            running[0] -= 1
        return t3_completed({"summary": "ok", "photo_problem": "Too dark."})

    queue = _queue(workspace, DesignAgent({"photo-check": held}))
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    for receipt in (RECEIPT + 1, RECEIPT + 2):
        _new_order(workspace, receipt)

    queue.tick()
    queue.tick()
    states = [r.state for n in range(3) for r in order_runs(workspace, RECEIPT + n)]
    # Both runs must be inside the agent before release; otherwise a slow runner lets
    # the first finish before the second starts and most[0] reads 1.
    assert entered.acquire(timeout=10)
    assert entered.acquire(timeout=10)
    release.set()
    _run_until_idle(queue)

    assert sorted(states) == ["queued", "running", "running"]
    assert most[0] == 2
    assert all(_status_of(workspace, RECEIPT + n) == "needs_photo" for n in range(3))


def _status_of(workspace: Workspace, receipt: int) -> str:
    return OrderStore(workspace).require(receipt).status


def test_a_restart_queues_the_runs_that_were_in_flight_again(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    release = threading.Event()

    def interrupted(_run: str) -> ProcessResult:
        release.wait(10)
        return ProcessResult(None, "", "", timed_out=False, cancelled=True)

    before = _queue(workspace, DesignAgent({"photo-check": interrupted}))
    started.append(before)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    before.tick()
    [record] = order_runs(workspace, RECEIPT)
    assert record.state == "running"

    agent = DesignAgent(
        {"photo-check": _photo_ok(workspace), "generate": _saves_a_version(workspace)}
    )
    after = _queue(workspace, agent)
    started.append(after)
    _run_until_idle(after)

    # Read before releasing the old queue: in a real restart its process is gone, but
    # here its thread would write "cancelled" over the finished run once released.
    [first, *_] = order_runs(workspace, RECEIPT)
    status = _status(workspace)
    release.set()

    assert first.id == record.id
    assert first.state == "finished"
    assert status == "awaiting_review"


def test_a_generate_run_that_saved_no_version_blocks_the_order(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    agent = DesignAgent(
        {
            "photo-check": _photo_ok(workspace),
            "generate": lambda _run: t3_completed({"summary": "Nothing saved."}),
        }
    )
    queue = _queue(workspace, agent)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require(RECEIPT)
    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert order.blocked_reason.detail == "The design run ended without saving a version."


def test_a_run_whose_thread_raises_ends_failed_instead_of_starting_again(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    calls: list[str] = []

    def crashes(run: str) -> ProcessResult:
        calls.append(run)
        raise RuntimeError("brief.txt vanished")

    queue = _queue(workspace, DesignAgent({"photo-check": crashes}))
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)
    queue.tick()
    _run_until_idle(queue)

    [record] = order_runs(workspace, RECEIPT)
    assert (record.state, len(calls)) == ("failed", 1)
    assert _status(workspace) == "blocked"


def test_exit_2_records_the_stopped_run_and_leaves_the_order_waiting(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    queue = _queue(workspace, DesignAgent({"photo-check": lambda _run: t3_asking()}))
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    assert _status(workspace) == "photo_check"
    [stopped] = _agent_runs(workspace)
    assert (stopped["outcome"], stopped["thread"]) == ("asking", THREAD)
    assert stopped["link"] == LINK
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["asking"]


def test_a_photo_check_that_passed_the_photo_without_a_crop_blocks_the_order(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    """The generate run works from the crop, so a check that saved none can't hand on."""
    agent = DesignAgent({"photo-check": lambda _run: t3_completed({"summary": "Looks fine."})})
    queue = _queue(workspace, agent)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require(RECEIPT)
    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert (order.blocked_reason.cause, order.blocked_reason.resume) == (
        "run_failed",
        "photo_check",
    )
    assert "saved no crop" in order.blocked_reason.detail


def test_a_photo_check_that_failed_the_photo_needs_no_crop(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    def too_dark(run: str) -> ProcessResult:
        photo_crop(workspace, run, None, "Half of Maple's face is in shadow.")
        return t3_completed({"summary": "Too dark."})

    queue = _queue(workspace, DesignAgent({"photo-check": too_dark}))
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    assert _status(workspace) == "needs_photo"


def _asking_queue(workspace: Workspace, wall: list[datetime]) -> DesignRuns:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): DesignAgent({"photo-check": lambda _run: t3_asking()})},
        runs={("thread", "show"): t3_shown()},
    )
    return DesignRuns(workspace, T3Client(host), clock=lambda: wall[0], monotonic=Clock())


def test_a_question_unanswered_for_four_hours_stops_the_run_and_blocks_the_order(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    wall = [NOW]
    queue = _asking_queue(workspace, wall)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)

    wall[0] = NOW + timedelta(hours=3, minutes=59)
    queue.tick()
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["asking"]

    wall[0] = NOW + timedelta(hours=4)
    queue.tick()

    [record] = order_runs(workspace, RECEIPT)
    assert (record.state, record.thread_id) == ("timed_out", THREAD)
    order = OrderStore(workspace).require(RECEIPT)
    assert order.status == "blocked"
    assert order.blocked_reason is not None
    reason = order.blocked_reason
    stopped = "Stopped: the design agent's question went unanswered for 4 hours"
    assert (reason.cause, reason.resume, reason.detail) == ("run_failed", "photo_check", stopped)
    assert _agent_runs(workspace)[-1]["error"] == stopped


def test_a_question_the_seller_answered_is_not_stopped(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    wall = [NOW]
    queue = _asking_queue(workspace, wall)
    started.append(queue)
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)
    log(workspace, record.id, "Thanks, cropping to the left dog.", at=NOW + timedelta(hours=1))

    wall[0] = NOW + timedelta(hours=5)
    queue.tick()

    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["asking"]
    assert _status(workspace) == "photo_check"


def test_an_unanswered_classify_run_warns_instead_of_blocking(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    store = OrderStore(workspace)
    wall = [NOW]
    answers: dict[str, JobAnswer] = {
        "photo-check": _photo_ok(workspace),
        "generate": _one_version(workspace),
        "classify": lambda _run: t3_asking(),
    }
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): DesignAgent(answers)},
        runs={("thread", "show"): t3_shown()},
    )
    queue = DesignRuns(workspace, T3Client(host), clock=lambda: wall[0], monotonic=Clock())
    started.append(queue)
    _waiting_on_the_buyer(workspace, queue)
    request_classify(workspace, RECEIPT, messages=["m1"], notes="Can it be bigger?", at=NOW)
    _run_until_idle(queue)

    wall[0] = NOW + timedelta(hours=4)
    queue.tick()

    assert store.require(RECEIPT).status == "proof_sent"
    warnings = [e.payload for e in store.events(RECEIPT) if e.kind == "warning"]
    assert warnings[-1]["title"] == "Couldn't read the buyer's message"
    assert "unanswered for 4 hours" in str(warnings[-1]["detail"])


def test_the_queue_rewrites_a_run_only_under_its_order_s_lock(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    """``add-version`` and ``log`` write ``run.json`` under the order's lock; a queue that read
    the run before taking the lock would write back a copy without what they added."""
    queue = _queue(workspace, DesignAgent({"photo-check": lambda _run: t3_asking()}))
    started.append(queue)
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    tick = threading.Thread(target=queue.tick)
    line = RunLogLine(at=NOW, text="Written while the queue waited.")

    with OrderStore(workspace).lock(RECEIPT):
        tick.start()
        tick.join(0.5)
        save_run(workspace, load_run(workspace, record.id).model_copy(update={"log": [line]}))
    tick.join(10)

    saved = load_run(workspace, record.id)
    assert saved.state != "queued"
    assert saved.log == [line]


def test_each_run_writes_its_brief_and_budget(
    workspace: Workspace, started: list[DesignRuns], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(SERVER_VAR, "http://127.0.0.1:8123")
    agent = DesignAgent({"photo-check": lambda _run: t3_asking()})
    queue = _queue(workspace, agent)
    started.append(queue)
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW, notes="Crop to Bella")

    _run_until_idle(queue)

    folder = workspace.order_dir(RECEIPT) / "runs" / record.id
    brief = (folder / "brief.txt").read_text(encoding="utf-8")
    [thread_brief] = agent.briefs
    assert thread_brief == brief + run_host_words(), "the brief, then this server's checkout"
    assert f"REPO: `{own_checkout()}`" in thread_brief
    assert "`--server http://127.0.0.1:8123`" in thread_brief
    assert f"Run: {record.id}" in brief
    assert "\n> Crop to Bella\n" in brief
    budget = yaml.safe_load((folder / "budget.json").read_text(encoding="utf-8"))
    assert budget == {
        "max_generations": 8,
        "max_spend": 0.6,
        "max_versions": 8,
        "allowed_models": ["nano-banana-2.1"],
        "model_costs": {"nano-banana-2.1": 0.03},
        "providers": ["kittl", "kie"],
        "kittl_reserve_per_day": 10,
    }


def test_a_cancelled_order_drops_its_queued_run_and_stops_its_running_one(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    _design_runs(workspace.root, max_concurrent=1)
    entered = threading.Event()
    queue = _queue(workspace, _stuck(Clock(), entered))
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _new_order(workspace, RECEIPT + 1)
    queue.tick()
    assert entered.wait(10)

    for receipt in (RECEIPT, RECEIPT + 1):
        transitions.cancelled(OrderStore(workspace), receipt, at=NOW)
    queue.tick()
    assert queue.wait(timeout=10)

    store = OrderStore(workspace)
    assert [
        r.state
        for r in order_runs(store.workspace, RECEIPT) + order_runs(store.workspace, RECEIPT + 1)
    ] == [
        "cancelled",
        "cancelled",
    ]
    assert _status(workspace) == "cancelled"


def test_a_restart_skips_the_runs_of_a_cancelled_order(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    transitions.cancelled(OrderStore(workspace), RECEIPT, at=NOW)
    queue = _queue(workspace, DesignAgent({}))
    started.append(queue)

    _run_until_idle(queue)

    assert [r.state for r in order_runs(workspace, RECEIPT)] == ["cancelled"]


def test_a_photo_check_ends_on_the_sentence_photo_crop_saved_with_its_log_lines(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    sentence = "Two dogs are in the photo; which one should the design show?"

    def unclear(run: str) -> ProcessResult:
        log(workspace, run, "Two subjects found.")
        photo_crop(workspace, run, None, sentence)
        return t3_completed({"summary": "Two subjects."})

    queue = _queue(workspace, DesignAgent({"photo-check": unclear}))
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require(RECEIPT)
    assert (order.status, order.photo_problem) == ("needs_photo", sentence)
    assert _agent_runs(workspace)[0]["log"] == ["Two subjects found."]


OTHER_THREAD = "mcp:0b5d2c11-7f3e-4b8a-9c60-2d4e8f1a3b77"
OTHER_LINK = "https://app.t3.codes/threads/3ed625a1-f57d-4b56-96e0-3220ea610123/other"


FIRST = f"{RECEIPT}-1"
"""The photo check each test runs; the generate run the queue starts after it finds T3 Code
not running, so the tests look at the first run only."""


def _quick() -> Iterator[float]:
    return itertools.repeat(0.01)


def _checked(check: JobAnswer) -> DesignAgent:
    return DesignAgent({"photo-check": check, "generate": lambda _run: T3_NOT_RUNNING})


def _first_agent_run(workspace: Workspace) -> dict[str, Any]:
    return next(e for e in _agent_runs(workspace) if e["run"] == FIRST)


def _live_queue(
    workspace: Workspace, agent: DesignAgent, listed: Any = None
) -> tuple[DesignRuns, ScriptedCliHost]:
    """A queue whose ``t3`` looks for a run's thread every few milliseconds."""
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): agent},
        runs={("thread", "list"): listed or agent.listed, ("thread", "show"): t3_shown()},
    )
    queue = DesignRuns(workspace, T3Client(host, delays=_quick), clock=lambda: NOW)
    return queue, host


def _check_once_linked(
    workspace: Workspace, seen: list[RunRecord], ended: ProcessResult | None = None
) -> JobAnswer:
    """A photo check that works until the app has saved its thread's link, noting the run as
    it was then."""

    def check(run: str) -> ProcessResult:
        photo_crop(workspace, run, key_design(), None)
        record = load_run(workspace, run)
        for _ in range(500):
            if record.link:
                break
            time.sleep(0.02)
            record = load_run(workspace, run)
        seen.append(record)
        return ended or t3_completed({"summary": "One dog."})

    return check


def test_a_run_starts_its_thread_with_a_title_naming_the_run(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    agent = _checked(_photo_ok(workspace))
    queue = _queue(workspace, agent)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    title = f"Design run {RECEIPT}-1 (photo-check) {NOW.astimezone():%Y-%m-%d %H:%M:%S}"
    assert agent.titles[0] == title
    assert thread_title(load_run(workspace, FIRST)) == title


def test_a_running_run_saves_its_thread_and_link_once_t3_lists_it(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    """So **Open agent session** works while the run goes; a silent ``changed`` event tells
    the order's open pages to reload."""
    seen: list[RunRecord] = []
    agent = _checked(_check_once_linked(workspace, seen))
    queue, _ = _live_queue(workspace, agent)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    queue.tick()
    assert queue.wait(timeout=10)

    running = seen[0]
    assert (running.state, running.thread_id, running.link) == ("running", THREAD, LINK)
    events = [e for e in OrderStore(workspace).events(RECEIPT) if e.payload.get("run") == FIRST]
    kinds = [(e.kind, e.payload.get("what")) for e in events if e.kind in ("changed", "agent_run")]
    assert kinds == [("changed", "run"), ("agent_run", None)]
    assert _first_agent_run(workspace)["link"] == LINK


def test_a_run_t3_never_lists_still_gets_its_thread_when_it_ends(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    looked = threading.Event()
    lists: list[list[str]] = []

    def nothing(argv: list[str]) -> Any:
        lists.append(argv)
        if len(lists) >= 3:
            looked.set()
        return completed("[]")

    seen: list[RunRecord] = []

    def check(run: str) -> ProcessResult:
        photo_crop(workspace, run, key_design(), None)
        assert looked.wait(10)
        seen.append(load_run(workspace, run))
        return t3_completed({"summary": "One dog."})

    queue, _ = _live_queue(workspace, _checked(check), nothing)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    queue.tick()
    assert queue.wait(timeout=10)

    assert (seen[0].thread_id, seen[0].link) == (None, None)
    record = load_run(workspace, FIRST)
    assert (record.state, record.thread_id, record.link) == ("finished", THREAD, LINK)
    assert all(e.kind != "changed" for e in OrderStore(workspace).events(RECEIPT))


def test_the_thread_a_run_ends_with_wins_over_the_one_found(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    seen: list[RunRecord] = []
    agent = _checked(_check_once_linked(workspace, seen))

    def elsewhere(argv: list[str]) -> Any:
        del argv
        return completed(t3_listed(*agent.titles, thread=OTHER_THREAD, link=OTHER_LINK))

    queue, _ = _live_queue(workspace, agent, elsewhere)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    queue.tick()
    assert queue.wait(timeout=10)

    assert (seen[0].thread_id, seen[0].link) == (OTHER_THREAD, OTHER_LINK)
    record = load_run(workspace, FIRST)
    assert (record.thread_id, record.link) == (THREAD, LINK)
    ended = _first_agent_run(workspace)
    assert (ended["thread"], ended["link"]) == (THREAD, LINK)


def test_a_run_that_ends_without_a_thread_keeps_the_one_found(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    """``t3`` killed at the time limit prints nothing: the session found still opens."""
    seen: list[RunRecord] = []
    killed = ProcessResult(None, "", "", timed_out=True, cancelled=False)
    agent = DesignAgent({"photo-check": _check_once_linked(workspace, seen, killed)})
    queue, _ = _live_queue(workspace, agent)
    started.append(queue)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    queue.tick()
    assert queue.wait(timeout=10)

    [record] = order_runs(workspace, RECEIPT)
    assert (record.state, record.thread_id, record.link) == ("timed_out", THREAD, LINK)
    assert _agent_runs(workspace)[0]["link"] == LINK


def test_a_run_started_again_after_a_restart_forgets_the_old_thread(
    workspace: Workspace, started: list[DesignRuns]
) -> None:
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    left = {"state": "running", "thread_id": OTHER_THREAD, "link": OTHER_LINK}
    save_run(workspace, record.model_copy(update=left))
    looked = threading.Event()
    seen: list[RunRecord] = []

    def check(run: str) -> ProcessResult:
        seen.append(load_run(workspace, run))
        looked.set()
        return T3_NOT_RUNNING

    queue = _queue(workspace, DesignAgent({"photo-check": check}))
    started.append(queue)

    queue.tick()
    assert queue.wait(timeout=10)

    assert looked.is_set()
    assert (seen[0].thread_id, seen[0].link) == (None, None)
