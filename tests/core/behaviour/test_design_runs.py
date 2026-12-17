"""Design runs (technical design, *Threads and turns*; ADR-0065; plan PR 8): the queue that
sends the custom-order-design skill's jobs as turns into each order's one T3 Code thread,
driven through a scripted ``t3`` and an agent that ends each turn with ``design finish``
(P4, P7)."""

from __future__ import annotations

import itertools
import threading
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, NamedTuple

import pytest
import yaml

from etsy_listings.core.application.orders.agent_api import (
    AgentVersion,
    add_version,
    context,
    finish,
    log,
    open_session,
    photo_crop,
    print_file,
    request_generate,
)
from etsy_listings.core.application.orders.design_runs import (
    STILL_OPEN,
    DesignRuns,
    TurnEnd,
    finish_resumed,
    request_run,
)
from etsy_listings.core.application.orders.t3_project import (
    SERVER_VAR,
    own_checkout,
    run_host_words,
)
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.errors import ConflictError, MissingError, RefusedError
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, transitions
from etsy_listings.core.orders.runs import (
    AgentThread,
    RunJob,
    RunLogLine,
    RunState,
    load_run,
    order_runs,
    order_thread,
    run_dir,
    save_run,
    save_thread,
)
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.orders import assert_regular_order_untouched, order_run, seed_regular_order
from tests.support.print_files import FakeUpscaler
from tests.support.t3 import (
    LINK,
    THREAD,
    DesignAgent,
    JobAnswer,
    Turn,
    assert_order_group,
    key_design,
    t3_refused,
    turn_asking,
    turn_busy,
    turn_finished,
    turn_idle,
)

RECEIPT = 4270811257
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}
OTHER_THREAD = "mcp:0b5d2c11-7f3e-4b8a-9c60-2d4e8f1a3b77"
OTHER_LINK = "https://app.t3.codes/threads/3ed625a1-f57d-4b56-96e0-3220ea610123/other"


class Clock:
    """The monotonic clock a run's deadline and idle grace read; a test moves it on."""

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
    order = CustomPart(receipt=RECEIPT, listing=LISTING, variant=Variant(colour="Black", size="L"))
    transitions.intake(store, order, at=NOW)
    return workspace


def _design_runs(root: Path, **settings: Any) -> None:
    path = root / "settings.yaml"
    document = (yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None) or {}
    custom = document.setdefault("custom_designs", {})
    custom["design_runs"] = {**custom.get("design_runs", {}), **settings}
    path.write_bytes(yaml.safe_dump(document).encode())


def _quick() -> Iterator[float]:
    return itertools.repeat(0.01)


def _queue(
    agent: DesignAgent,
    *,
    clock: Clock | None = None,
    wall: list[datetime] | None = None,
    idle_grace: float = 0.0,
) -> DesignRuns:
    return DesignRuns(
        agent.workspace,
        T3Client(agent.host()),
        clock=(lambda: wall[0]) if wall else (lambda: NOW),
        monotonic=clock or Clock(),
        delays=_quick,
        idle_grace=idle_grace,
    )


class Started(list[DesignRuns]):
    """Queues a test made; their run threads are waited for at the end."""

    def queue(self, agent: DesignAgent, **options: Any) -> DesignRuns:
        """A queue over ``agent`` (see ``_queue``), waited for at the end."""
        queue = _queue(agent, **options)
        self.append(queue)
        return queue


@pytest.fixture
def started() -> Iterator[Started]:
    queues = Started()
    yield queues
    for queue in queues:
        assert queue.wait(timeout=60)


def _photo_ok(workspace: Workspace) -> JobAnswer:
    def check(run: str) -> Turn:
        photo_crop(workspace, run, key_design(), None)
        return turn_finished({"summary": "One dog, sharp, cropped to her head."})

    return check


def _saves_a_version(workspace: Workspace) -> JobAnswer:
    def generate(run: str) -> Turn:
        add_version(
            workspace,
            run,
            key_design(),
            AgentVersion("nano-banana-2.1", "Likeness ok"),
            FakeUpscaler(),
        )
        return turn_finished({"summary": "One version."})

    return generate


def _jobs(workspace: Workspace, **answers: JobAnswer) -> dict[str, JobAnswer]:
    """A photo check that passes and a generate that saves one version, and ``answers``."""
    return {"photo-check": _photo_ok(workspace), "generate": _saves_a_version(workspace), **answers}


def _status(workspace: Workspace) -> str:
    return OrderStore(workspace).require_custom(RECEIPT).status


def _agent_runs(workspace: Workspace) -> list[dict[str, Any]]:
    events = OrderStore(workspace).events(RECEIPT)
    return [event.payload for event in events if event.kind == "agent_run"]


def _run_until_idle(queue: DesignRuns) -> None:
    """The ``design_runs`` job, every minute until nothing is left to send."""
    for _ in range(5):
        queue.tick()
        assert queue.wait(timeout=60)


def test_a_generate_run_adds_versions_and_moves_the_order_to_pick_a_proof(
    workspace: Workspace, started: Started
) -> None:
    def generate(run: str) -> Turn:
        add_version(
            workspace,
            run,
            key_design(),
            AgentVersion("nano-banana-2.1", "Likeness ok"),
            FakeUpscaler(),
        )
        return turn_finished({"summary": "One version; the markings match.", "spend": 0.12})

    agent = DesignAgent(workspace, _jobs(workspace, generate=generate))
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require_custom(RECEIPT)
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
    assert _agent_runs(workspace)[1]["spend"] == 0.12
    assert order.current_version == order.versions[0].id


def test_an_order_s_jobs_share_one_thread_the_first_starts(
    workspace: Workspace, started: Started
) -> None:
    agent = DesignAgent(workspace, _jobs(workspace))
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    assert agent.sent == [("start", THREAD), ("send", THREAD)]
    assert agent.titles == [f"Custom order {RECEIPT}"]
    thread = order_thread(workspace, RECEIPT)
    assert thread is not None
    assert (thread.thread_id, thread.link, thread.started_at) == (THREAD, LINK, NOW)
    assert [(r.thread_id, r.link) for r in order_runs(workspace, RECEIPT)] == [
        (THREAD, LINK),
        (THREAD, LINK),
    ]


def test_an_edit_run_makes_the_version_it_saved_current(
    workspace: Workspace, started: Started
) -> None:
    save = _saves_a_version(workspace)
    agent = DesignAgent(
        workspace, {"photo-check": _photo_ok(workspace), "generate": save, "edit": save}
    )
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)
    store = OrderStore(workspace)
    sent = store.require_custom(RECEIPT).versions[0].id
    settings = CustomDesignsSettings()
    transitions.proof_sent(store, RECEIPT, at=NOW, settings=settings)
    transitions.reply_classified(
        store, RECEIPT, classification="changes", at=NOW, settings=settings
    )

    request_run(workspace, RECEIPT, job="edit", at=NOW, notes="Greener eyes")
    _run_until_idle(queue)

    order = store.require_custom(RECEIPT)
    assert order.status == "awaiting_review"
    assert order.current_version not in (None, sent)
    assert order.current_version == order.versions[-1].id


def test_the_first_version_moves_the_order_to_proof_ready_while_the_run_works(
    workspace: Workspace, started: Started
) -> None:
    seen: list[str] = []

    def generate(run: str) -> Turn:
        add_version(
            workspace, run, key_design(), AgentVersion("nano-banana-2.1", "First"), FakeUpscaler()
        )
        seen.append(_status(workspace))
        add_version(
            workspace, run, key_design(), AgentVersion("nano-banana-2.1", "Second"), FakeUpscaler()
        )
        return turn_finished({"summary": "Two versions."})

    agent = DesignAgent(workspace, _jobs(workspace, generate=generate))
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require_custom(RECEIPT)
    assert seen == ["awaiting_review"]
    assert (order.status, order.current_version) == ("awaiting_review", "v1")
    assert [v.id for v in order.versions] == ["v1", "v2"]
    assert [r.state for r in order_runs(workspace, RECEIPT)] == ["finished", "finished"]


def test_t3_not_running_blocks_the_order_and_blocked_retry_runs_it_once_t3_is_up(
    workspace: Workspace, started: Started
) -> None:
    agent = DesignAgent(
        workspace,
        _jobs(workspace),
        refuse=t3_refused(),
    )
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require_custom(RECEIPT)
    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert order.blocked_reason.cause == "t3_not_running"

    agent.refuse = None
    queue.retry_blocked()
    _run_until_idle(queue)

    assert _status(workspace) == "awaiting_review"
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["finished", "finished"]


def _waiting_on_the_buyer(workspace: Workspace, queue: DesignRuns) -> None:
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)
    transitions.proof_sent(OrderStore(workspace), RECEIPT, at=NOW, settings=CustomDesignsSettings())


def test_a_classify_run_left_from_before_is_never_sent(
    workspace: Workspace, started: Started
) -> None:
    """Reading turns read buyer replies now (ADR-0070): the reading job takes such a run over."""
    answers: dict[str, JobAnswer] = {
        "photo-check": _photo_ok(workspace),
        "generate": _saves_a_version(workspace),
    }
    agent = DesignAgent(workspace, answers)
    queue = started.queue(agent)
    _waiting_on_the_buyer(workspace, queue)
    sent = len(agent.sent)
    left = order_run(workspace, RECEIPT, job="classify", notes="Approved!", at=NOW, messages=["1"])

    _run_until_idle(queue)
    queue.retry_blocked()
    _run_until_idle(queue)

    assert len(agent.sent) == sent
    assert load_run(workspace, left.id).state == "queued"
    assert _status(workspace) == "proof_sent"


def test_a_turn_that_goes_idle_without_finish_keeps_its_run_open_and_says_so(
    workspace: Workspace, started: Started
) -> None:
    """An agent ends its turn while a render runs and carries on when it is done: an idle
    thread isn't the end of the run, and the later ``design finish`` still lands."""
    clock = Clock()
    queue = started.queue(
        DesignAgent(workspace, {"photo-check": lambda _run: turn_idle()}),
        clock=clock,
        idle_grace=5.0,
    )
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    queue.tick()
    _until_sent(workspace)
    for _ in range(300):  # a second at a time, so the watch sees the idle spell start
        if load_run(workspace, record.id).log:
            break
        clock.now += 1
        threading.Event().wait(0.02)
    assert [line.text for line in load_run(workspace, record.id).log] == [STILL_OPEN]
    assert not queue.wait(timeout=0.3)
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["running"]

    photo_crop(workspace, record.id, key_design(), None)
    finish(workspace, record.id, TurnEnd(summary="One dog, sharp, cropped to her head."))
    assert queue.wait(timeout=10)
    assert load_run(workspace, record.id).state == "finished"
    assert [line.text for line in load_run(workspace, record.id).log] == [STILL_OPEN]


def test_a_stuck_run_is_stopped_at_its_timeout(workspace: Workspace, started: Started) -> None:
    _design_runs(workspace.root, timeout_minutes=20)
    clock = Clock()
    polled = threading.Event()

    def busy_turn(_run: str) -> Turn:
        polled.set()
        return turn_busy()

    queue = started.queue(DesignAgent(workspace, {"photo-check": busy_turn}), clock=clock)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    queue.tick()
    assert polled.wait(timeout=10)
    clock.now += 19 * 60
    assert not queue.wait(timeout=0.3)
    clock.now += 60
    assert queue.wait(timeout=10)

    reason = OrderStore(workspace).require_custom(RECEIPT).blocked_reason
    assert reason is not None
    assert reason.cause == "run_failed"
    assert "20 minutes" in reason.detail
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["timed_out"]


def _until_sent(workspace: Workspace) -> None:
    """Until the queue has sent the order's run: its watch's clock starts then."""
    for _ in range(500):
        if all(r.sent_at for r in order_runs(workspace, RECEIPT)):
            return
        threading.Event().wait(0.01)
    raise AssertionError("the run was never sent")


def _new_order(workspace: Workspace, receipt: int) -> None:
    order = CustomPart(receipt=receipt, listing=LISTING, variant=Variant(colour="Black", size="L"))
    transitions.intake(OrderStore(workspace), order, at=NOW)
    request_run(workspace, receipt, job="photo-check", at=NOW)


def test_no_more_than_max_concurrent_runs_run_at_once(
    workspace: Workspace, started: Started
) -> None:
    _design_runs(workspace.root, max_concurrent=2)
    for receipt in (RECEIPT + 1, RECEIPT + 2):
        _new_order(workspace, receipt)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    queue = started.queue(DesignAgent(workspace, {"photo-check": lambda _run: turn_busy()}))

    queue.tick()
    queue.tick()
    states = sorted(r.state for n in range(3) for r in order_runs(workspace, RECEIPT + n))

    assert states == ["queued", "running", "running"]
    for receipt in (RECEIPT, RECEIPT + 1, RECEIPT + 2):
        transitions.cancelled(OrderStore(workspace), receipt, at=NOW)
    queue.tick()


def test_a_restart_watches_a_sent_run_again_rather_than_sending_it_twice(
    workspace: Workspace, started: Started
) -> None:
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    sent = {"state": "running", "started_at": NOW, "sent_at": NOW, "thread_id": THREAD}
    save_run(workspace, record.model_copy(update=sent))
    save_thread(workspace, record.id, AgentThread(thread_id=THREAD))
    agent = DesignAgent(workspace, {"generate": _saves_a_version(workspace)})
    queue = started.queue(agent, idle_grace=3600)

    queue.tick()
    assert not queue.wait(timeout=0.2)
    photo_crop(workspace, record.id, key_design(), None)
    finish(workspace, record.id, TurnEnd(summary="One dog."))
    _run_until_idle(queue)

    assert agent.sent == [("send", THREAD)], "the generate run, not the photo check again"
    assert load_run(workspace, record.id).state == "finished"
    assert _status(workspace) == "awaiting_review"


def test_a_restart_sends_a_run_whose_turn_was_never_sent(
    workspace: Workspace, started: Started
) -> None:
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    save_run(workspace, record.model_copy(update={"state": "running", "started_at": NOW}))
    agent = DesignAgent(workspace, _jobs(workspace))
    queue = started.queue(agent)

    _run_until_idle(queue)

    [first, *_] = order_runs(workspace, RECEIPT)
    assert (first.id, first.state) == (record.id, "finished")
    assert _status(workspace) == "awaiting_review"


def test_a_generate_run_that_saved_no_version_blocks_the_order(
    workspace: Workspace, started: Started
) -> None:
    agent = DesignAgent(
        workspace,
        {
            "photo-check": _photo_ok(workspace),
            "generate": lambda _run: turn_finished({"summary": "Nothing saved."}),
        },
    )
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require_custom(RECEIPT)
    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert order.blocked_reason.detail == "The design run ended without saving a version."


def test_a_run_whose_watch_raises_ends_failed_instead_of_starting_again(
    workspace: Workspace, started: Started
) -> None:
    calls: list[str] = []

    def crashes(run: str) -> Turn:
        calls.append(run)
        raise RuntimeError("brief.txt vanished")

    queue = started.queue(DesignAgent(workspace, {"photo-check": crashes}))
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)
    queue.tick()
    _run_until_idle(queue)

    [record] = order_runs(workspace, RECEIPT)
    assert (record.state, len(calls)) == ("failed", 1)
    assert _status(workspace) == "blocked"


def test_finish_asking_records_the_question_and_leaves_the_order_waiting(
    workspace: Workspace, started: Started
) -> None:
    question = "Which of the two dogs is Maple?"
    queue = started.queue(
        DesignAgent(workspace, {"photo-check": lambda _run: turn_asking(question)})
    )
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    assert _status(workspace) == "photo_check"
    [stopped] = _agent_runs(workspace)
    assert (stopped["outcome"], stopped["thread"], stopped["link"]) == ("asking", THREAD, LINK)
    assert stopped["summary"] == question
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["asking"]


def test_the_seller_s_answer_continues_the_same_run_until_it_finishes(
    workspace: Workspace, started: Started
) -> None:
    agent = DesignAgent(
        workspace,
        {"photo-check": lambda _run: turn_asking(), "generate": _saves_a_version(workspace)},
    )
    queue = started.queue(agent)
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)

    # The seller answers in the thread; the agent carries on in the same run.
    photo_crop(workspace, record.id, key_design(), None)
    finish(workspace, record.id, TurnEnd(summary="Cropped to the left dog, as asked."))
    _run_until_idle(queue)

    first = load_run(workspace, record.id)
    assert (first.state, first.resumed_at is not None) == ("finished", True)
    assert [e["outcome"] for e in _agent_runs(workspace)][:2] == ["asking", "completed"]
    assert _status(workspace) == "awaiting_review"


def test_finish_is_refused_for_an_ended_run_and_without_a_summary(
    workspace: Workspace, started: Started
) -> None:
    queue = _queue(DesignAgent(workspace, {"photo-check": _photo_ok(workspace)}))
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    save_run(workspace, record.model_copy(update={"state": "running"}))

    with pytest.raises(RefusedError):
        finish(workspace, record.id, TurnEnd(summary=" "))
    finish(workspace, record.id, TurnEnd(summary="Too dark.", photo_problem="Too dark."))
    with pytest.raises(ConflictError, match="design run"):
        finish(workspace, record.id, TurnEnd(summary="Again."))
    del queue


def test_a_photo_check_that_passed_the_photo_without_a_crop_blocks_the_order(
    workspace: Workspace, started: Started
) -> None:
    """The generate run works from the crop, so a check that saved none can't hand on."""
    agent = DesignAgent(
        workspace, {"photo-check": lambda _run: turn_finished({"summary": "Looks fine."})}
    )
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require_custom(RECEIPT)
    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert (order.blocked_reason.cause, order.blocked_reason.resume) == (
        "run_failed",
        "photo_check",
    )
    assert "saved no crop" in order.blocked_reason.detail


def test_a_photo_check_that_failed_the_photo_needs_no_crop(
    workspace: Workspace, started: Started
) -> None:
    def too_dark(run: str) -> Turn:
        photo_crop(workspace, run, None, "Half of Maple's face is in shadow.")
        return turn_finished({"summary": "Too dark."})

    queue = started.queue(DesignAgent(workspace, {"photo-check": too_dark}))
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    assert _status(workspace) == "needs_photo"


def test_a_question_unanswered_for_four_hours_stops_the_run_and_blocks_the_order(
    workspace: Workspace, started: Started
) -> None:
    wall = [NOW]
    agent = DesignAgent(
        workspace, {"photo-check": lambda _run: turn_asking()}, clock=lambda: wall[0]
    )
    queue = started.queue(agent, wall=wall)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)

    wall[0] = NOW + timedelta(hours=3, minutes=59)
    queue.tick()
    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["asking"]

    wall[0] = NOW + timedelta(hours=4)
    queue.tick()

    [record] = order_runs(workspace, RECEIPT)
    assert (record.state, record.thread_id) == ("timed_out", THREAD)
    order = OrderStore(workspace).require_custom(RECEIPT)
    assert order.status == "blocked"
    assert order.blocked_reason is not None
    reason = order.blocked_reason
    stopped = "Stopped: the design agent's question went unanswered for 4 hours"
    assert (reason.cause, reason.resume, reason.detail) == ("run_failed", "photo_check", stopped)
    assert _agent_runs(workspace)[-1]["error"] == stopped


def test_a_question_the_seller_answered_is_not_stopped(
    workspace: Workspace, started: Started
) -> None:
    wall = [NOW]
    agent = DesignAgent(
        workspace, {"photo-check": lambda _run: turn_asking()}, clock=lambda: wall[0]
    )
    queue = started.queue(agent, wall=wall)
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _run_until_idle(queue)
    log(workspace, record.id, "Thanks, cropping to the left dog.", at=NOW + timedelta(hours=1))

    wall[0] = NOW + timedelta(hours=5)
    queue.tick()

    assert [run.state for run in order_runs(workspace, RECEIPT)] == ["asking"]
    assert _status(workspace) == "photo_check"


def test_the_queue_rewrites_a_run_only_under_its_order_s_lock(
    workspace: Workspace, started: Started
) -> None:
    """``add-version`` and ``log`` write ``run.json`` under the order's lock; a queue that read
    the run before taking the lock would write back a copy without what they added."""
    queue = started.queue(DesignAgent(workspace, {"photo-check": lambda _run: turn_asking()}))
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


def test_each_turn_sends_its_brief_with_this_server_s_checkout(
    workspace: Workspace, started: Started, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(SERVER_VAR, "http://127.0.0.1:8123")
    agent = DesignAgent(
        workspace, {"photo-check": _photo_ok(workspace), "generate": lambda _run: turn_asking()}
    )
    queue = started.queue(agent)
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW, notes="Crop to Bella")

    _run_until_idle(queue)

    folder = workspace.order_dir(RECEIPT) / "runs" / record.id
    brief = (folder / "brief.txt").read_text(encoding="utf-8")
    first, sent = agent.briefs
    assert first.partition("\n\n")[2] == brief + run_host_words()
    for thread_brief in (first, sent):
        assert_order_group(thread_brief)
        assert f"REPO: `{own_checkout()}`" in thread_brief
        assert "`--server http://127.0.0.1:8123`" in thread_brief
    assert f"Run: {record.id}" in brief
    assert f"`etsy-listings design finish {record.id}`" in brief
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


def test_a_cancelled_order_drops_its_queued_run_and_stops_watching_its_running_one(
    workspace: Workspace, started: Started
) -> None:
    _design_runs(workspace.root, max_concurrent=1)
    queue = started.queue(DesignAgent(workspace, {"photo-check": lambda _run: turn_busy()}))
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _new_order(workspace, RECEIPT + 1)
    queue.tick()

    for receipt in (RECEIPT, RECEIPT + 1):
        transitions.cancelled(OrderStore(workspace), receipt, at=NOW)
    queue.tick()
    assert queue.wait(timeout=10)

    runs = order_runs(workspace, RECEIPT) + order_runs(workspace, RECEIPT + 1)
    assert [r.state for r in runs] == ["cancelled", "cancelled"]
    assert _status(workspace) == "cancelled"


def test_a_restart_skips_the_runs_of_a_cancelled_order(
    workspace: Workspace, started: Started
) -> None:
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    transitions.cancelled(OrderStore(workspace), RECEIPT, at=NOW)
    queue = started.queue(DesignAgent(workspace, {}))

    _run_until_idle(queue)

    assert [r.state for r in order_runs(workspace, RECEIPT)] == ["cancelled"]


def test_a_photo_check_ends_on_the_sentence_photo_crop_saved_with_its_log_lines(
    workspace: Workspace, started: Started
) -> None:
    sentence = "Two dogs are in the photo; which one should the design show?"

    def unclear(run: str) -> Turn:
        log(workspace, run, "Two subjects found.")
        photo_crop(workspace, run, None, sentence)
        return turn_finished({"summary": "Two subjects."})

    queue = started.queue(DesignAgent(workspace, {"photo-check": unclear}))
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    order = OrderStore(workspace).require_custom(RECEIPT)
    assert (order.status, order.photo_problem) == ("needs_photo", sentence)
    assert _agent_runs(workspace)[0]["log"] == ["Two subjects found."]


def test_a_sent_turn_saves_its_thread_with_a_silent_changed_event(
    workspace: Workspace, started: Started
) -> None:
    """So the order page's **Open agent session** shows while the run works."""
    seen: list[Any] = []

    def check(run: str) -> Turn:
        seen.append(load_run(workspace, run))
        return turn_finished({"summary": "Too dark.", "photo_problem": "Too dark."})

    queue = started.queue(DesignAgent(workspace, {"photo-check": check}))
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    assert (seen[0].state, seen[0].thread_id, seen[0].link) == ("running", THREAD, LINK)
    events = OrderStore(workspace).events(RECEIPT)
    kinds = [
        (e.kind, e.payload.get("what"))
        for e in events
        if e.payload.get("run") == record.id and e.kind in ("changed", "agent_run")
    ]
    assert kinds == [("changed", "run"), ("agent_run", None)]


def test_without_a_named_t3_project_the_thread_starts_in_the_workspace_s(
    workspace: Workspace, started: Started
) -> None:
    """``t3`` takes a path inside a project, so the workspace root names its project."""
    _design_runs(workspace.root, t3_project=None)
    agent = DesignAgent(workspace, {"photo-check": lambda _run: turn_asking()})
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)

    [start] = agent.starts
    assert start[start.index("start") + 1] == str(workspace.root)


def test_a_regular_order_beside_a_custom_one_is_never_tended(
    workspace: Workspace, started: Started
) -> None:
    before = seed_regular_order(workspace, at=NOW)
    agent = DesignAgent(
        workspace,
        _jobs(workspace),
    )
    queue = started.queue(agent)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)

    _run_until_idle(queue)
    queue.retry_blocked()

    assert _agent_runs(workspace)
    assert_regular_order_untouched(workspace, before)


class _Refused(NamedTuple):
    job: RunJob
    state: RunState
    write: Callable[[Workspace, str], object]
    refusal: type[Exception]
    says: str | None = None


def _agent_run(workspace: Workspace, job: RunJob, state: RunState) -> str:
    """A run as the queue leaves it once its T3 thread has started."""
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW, notes="Crop to Bella")
    if job != "photo-check":
        store = OrderStore(workspace)
        transitions.photo_checked(store, RECEIPT, problem=None, at=NOW)
        record = order_run(workspace, RECEIPT, job=job, notes="", at=NOW)
        (run_dir(workspace, record) / "brief.txt").write_bytes(b"Use the skill.")
    save_run(workspace, record.model_copy(update={"state": state, "started_at": NOW}))
    return record.id


def _version(model: str) -> Callable[[Workspace, str], object]:
    return lambda w, run: add_version(
        w, run, key_design(), AgentVersion(model, "Likeness ok"), FakeUpscaler()
    )


def _finish(receipt: int) -> Callable[[Workspace, str], object]:
    return lambda w, run: finish_resumed(w, receipt, run, at=NOW)


def _settled_photo_check(w: Workspace, _run: str) -> object:
    return photo_crop(w, open_session(w, str(RECEIPT)).id, key_design(), None)


@pytest.mark.parametrize(
    "case",
    [
        pytest.param(
            _Refused("generate", "running", _version("gpt-image-2"), RefusedError, "gpt-image-2"),
            id="version-model-not-allowed",
        ),
        pytest.param(
            _Refused("photo-check", "finished", _version("nano-banana-2.1"), ConflictError),
            id="version-after-the-run-ended",
        ),
        pytest.param(
            _Refused("photo-check", "running", _version("nano-banana-2.1"), ConflictError),
            id="version-from-a-photo-check",
        ),
        pytest.param(
            # Left from before reading turns: the buyer's words must never reach the order.
            _Refused("classify", "running", _version("nano-banana-2.1"), ConflictError),
            id="version-from-a-classify-run",
        ),
        pytest.param(
            _Refused(
                "photo-check",
                "running",
                lambda w, run: print_file(w, run, key_design()),
                ConflictError,
            ),
            id="print-file-from-a-photo-check",
        ),
        pytest.param(
            _Refused("photo-check", "finished", lambda w, run: log(w, run, "x"), ConflictError),
            id="log-after-it-ended",
        ),
        pytest.param(
            _Refused("photo-check", "running", lambda w, run: log(w, run, "   "), RefusedError),
            id="blank-log-line",
        ),
        pytest.param(
            _Refused(
                "generate", "running", lambda w, run: photo_crop(w, run, None, "x"), ConflictError
            ),
            id="photo-crop-off-a-photo-check",
        ),
        pytest.param(
            _Refused(
                "photo-check",
                "running",
                lambda w, run: request_generate(w, run, ""),
                ConflictError,
                "only a seller session",
            ),
            id="generate-off-a-seller-session",
        ),
        pytest.param(
            _Refused(
                "generate",
                "running",
                _settled_photo_check,
                ConflictError,
                "not waiting for a photo",
            ),
            id="session-photo-check-once-the-photo-is-settled",
        ),
        pytest.param(
            _Refused("generate", "asking", _finish(RECEIPT), ConflictError, "hasn't resumed"),
            id="finish-not-resumed",
        ),
        pytest.param(
            _Refused("generate", "running", _finish(RECEIPT), ConflictError, "not stopped to ask"),
            id="finish-running",
        ),
        pytest.param(
            _Refused("generate", "asking", _finish(RECEIPT + 1), MissingError, "no design run"),
            id="finish-another-order-s-run",
        ),
        pytest.param(
            _Refused(
                "photo-check", "running", lambda w, _: context(w, f"{RECEIPT}-9"), MissingError
            ),
            id="context-of-an-unknown-run",
        ),
        pytest.param(
            _Refused("photo-check", "running", lambda w, _: context(w, "not-a-run"), MissingError),
            id="context-of-no-run",
        ),
    ],
)
def test_a_refused_agent_write_changes_nothing(workspace: Workspace, case: _Refused) -> None:
    run = _agent_run(workspace, case.job, case.state)
    before = load_run(workspace, run).model_dump(exclude={"written_at"})
    order = OrderStore(workspace).require(RECEIPT)

    with pytest.raises(case.refusal, match=case.says):
        case.write(workspace, run)

    assert load_run(workspace, run).model_dump(exclude={"written_at"}) == before
    assert OrderStore(workspace).require(RECEIPT) == order


def test_finishing_a_resumed_run_needs_a_version_it_saved(workspace: Workspace) -> None:
    run = load_run(workspace, _agent_run(workspace, "generate", "asking"))
    save_run(workspace, run.model_copy(update={"resumed_at": NOW}))

    with pytest.raises(ConflictError, match="has added no versions yet"):
        finish_resumed(workspace, RECEIPT, run.id, at=NOW)
