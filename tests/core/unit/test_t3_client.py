"""``core/clients/t3.py``: the ``t3`` CLI run through the injected ``CliHost``, answered as
T3 Code does (plan P4): ``thread start`` and ``thread send`` without waiting, and ``thread
show`` for the link and whether a turn runs."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import CliProcessError, ProcessResult
from etsy_listings.core.clients.t3 import T3Client, ThreadRun, ThreadStart, Wait

from tests.support.cli_host import ManagedAnswer, RunAnswer, ScriptedCliHost, completed, finished
from tests.support.t3 import (
    LINK,
    NOT_RUNNING,
    T3_PATH,
    THREAD,
    t3_opened,
    t3_refused,
    t3_shown,
    t3_waited,
)

START = ThreadStart(
    project="shop-workspace",
    brief="Job: generate\nRun: 4270811257-1\n",
    provider="claudeAgent",
    model="claude-opus-5-5",
    options={"effort": "high"},
    title="Custom order 4270811257",
)


def _start(answer: RunAnswer, start: ThreadStart = START) -> tuple[ScriptedCliHost, ThreadRun]:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        runs={("thread", "start"): answer, ("thread", "show"): t3_shown()},
    )
    return host, T3Client(host).start_thread(start)


START_ARGV = [
    T3_PATH,
    "thread",
    "start",
    "shop-workspace",
    "-",
    "--title",
    "Custom order 4270811257",
    "--provider",
    "claudeAgent",
    "--model",
    "claude-opus-5-5",
    "--option",
    "effort=high",
]


def test_a_thread_starts_without_waiting_with_the_brief_on_stdin() -> None:
    host, _ = _start(t3_opened())

    start = host.run_calls[0]
    assert start.argv == [*START_ARGV, "--json"]
    assert start.input_text == START.brief


def test_unset_provider_and_model_leave_t3_s_project_defaults() -> None:
    host, _ = _start(t3_opened(), ThreadStart(project="shop-workspace", brief="b"))

    assert host.run_calls[0].argv == [T3_PATH, "thread", "start", "shop-workspace", "-", "--json"]


def test_options_are_left_out_unless_both_provider_and_model_are_set() -> None:
    start = ThreadStart(project="p", brief="b", provider="codex", options={"effort": "low"})
    host, _ = _start(t3_opened(), start)

    assert "--option" not in host.run_calls[0].argv


def test_a_started_thread_answers_its_id_and_the_link_thread_show_gives() -> None:
    host, run = _start(t3_opened())

    assert (run.outcome, run.thread_id, run.link) == ("started", THREAD, LINK)
    assert host.ran[1] == [T3_PATH, "thread", "show", THREAD, "--json"]


def test_t3_code_not_running_is_recognised_by_its_message() -> None:
    _, run = _start(t3_refused())

    assert run.outcome == "not_running"
    assert "Start T3 Code" in (run.error or "")


def test_a_start_t3_refused_otherwise_is_failed_with_its_error() -> None:
    _, run = _start(t3_refused("Unknown project shop-workspace\n"))

    assert (run.outcome, run.error) == ("failed", "Unknown project shop-workspace")


def test_a_start_t3_could_not_be_run_for_is_failed() -> None:
    _, run = _start(OSError("Access is denied"))

    assert (run.outcome, run.error) == ("failed", "Access is denied")


def test_a_machine_without_t3_is_t3_not_running() -> None:
    host = ScriptedCliHost()

    client = T3Client(host)

    assert client.start_thread(START).outcome == "not_running"
    assert client.send(THREAD, "brief").outcome == "not_running"
    assert client.activity(THREAD) == "unknown"
    assert host.run_calls == []


def test_a_turn_is_sent_into_the_thread_with_the_brief_on_stdin() -> None:
    sent = completed('{"threadId": "x", "runId": "run:2"}')
    host = ScriptedCliHost(installed={"t3": T3_PATH}, runs={("thread", "send"): sent})

    run = T3Client(host).send(THREAD, "Job: edit\nRun: 4270811257-2\n")

    assert (run.outcome, run.thread_id) == ("started", THREAD)
    call = host.run_calls[0]
    assert call.argv == [T3_PATH, "thread", "send", THREAD, "-", "--json"]
    assert call.input_text == "Job: edit\nRun: 4270811257-2\n"


@pytest.mark.parametrize(
    ("answer", "outcome"),
    [(t3_refused(), "not_running"), (t3_refused("No thread mcp:x\n"), "failed")],
)
def test_a_send_t3_refused_says_why(answer: subprocess.CompletedProcess[str], outcome: str) -> None:
    host = ScriptedCliHost(installed={"t3": T3_PATH}, runs={("thread", "send"): answer})

    assert T3Client(host).send(THREAD, "brief").outcome == outcome


@pytest.mark.parametrize(
    ("shown", "activity"),
    [
        (t3_shown(busy=True), "busy"),
        (t3_shown(), "idle"),
        (completed("not json"), "unknown"),
        (subprocess.CompletedProcess([], 1, "", "boom"), "unknown"),
    ],
)
def test_activity_reads_thread_show_s_active_run(
    shown: subprocess.CompletedProcess[str], activity: str
) -> None:
    host = ScriptedCliHost(installed={"t3": T3_PATH}, runs={("thread", "show"): shown})

    assert T3Client(host).activity(THREAD) == activity
    assert host.ran == [[T3_PATH, "thread", "show", THREAD, "--json"]]


def _waited(answer: ManagedAnswer) -> tuple[ScriptedCliHost, ThreadRun]:
    host = ScriptedCliHost(installed={"t3": T3_PATH}, managed={(): answer})
    wait = Wait({"type": "object"}, Deadline.starting_now(seconds=60))
    return host, T3Client(host).start_and_wait(START, wait)


def test_a_waited_start_passes_the_schema_file_and_answers_the_output() -> None:
    schemas: list[object] = []

    def answer(argv: list[str], **kwargs: object) -> ProcessResult:
        schemas.append(json.loads(Path(argv[argv.index("--output-schema") + 1]).read_bytes()))
        return t3_waited({"brief": "A sunset."}, reply="Here it is.")

    host, run = _waited(answer)

    call = host.last_managed
    *argv, schema_flag, _, wait_flag, json_flag = call.argv
    assert argv == START_ARGV
    assert (schema_flag, wait_flag, json_flag) == ("--output-schema", "--wait", "--json")
    assert call.input_text == START.brief
    assert schemas == [{"type": "object"}]
    assert (run.outcome, run.thread_id, run.output, run.reply) == (
        "completed",
        THREAD,
        {"brief": "A sunset."},
        "Here it is.",
    )


@pytest.mark.parametrize(
    ("answer", "outcome", "error"),
    [
        (t3_waited(returncode=1, error="usage limit reached"), "failed", "usage limit reached"),
        (t3_waited(returncode=2, reply="Which colour?"), "asking", "Which colour?"),
        (finished(returncode=1), "failed", "t3 exited 1"),
        (finished(stderr=NOT_RUNNING, returncode=1), "not_running", NOT_RUNNING.strip()),
        (finished(stderr="boom\n", returncode=1), "failed", "boom"),
        (ProcessResult(None, "", "", timed_out=True, cancelled=False), "timed_out", None),
        (ProcessResult(None, "", "", timed_out=False, cancelled=True), "cancelled", None),
    ],
)
def test_a_waited_turn_says_how_it_ended(
    answer: ProcessResult, outcome: str, error: str | None
) -> None:
    _, run = _waited(answer)

    assert (run.outcome, run.error) == (outcome, error)


def test_a_waited_t3_that_could_not_be_owned_is_failed() -> None:
    def broken(argv: list[str], **kwargs: object) -> ProcessResult:
        raise CliProcessError("could not start")

    assert _waited(broken)[1] == ThreadRun("failed", error="could not start")


def test_a_waited_send_continues_the_thread() -> None:
    host = ScriptedCliHost(installed={"t3": T3_PATH}, managed={(): t3_waited({"a": 1})})
    wait = Wait({}, Deadline.starting_now(seconds=60))

    run = T3Client(host).send_and_wait(THREAD, "Fix it.", wait)

    assert host.last_managed.argv[:5] == [T3_PATH, "thread", "send", THREAD, "-"]
    assert host.last_managed.input_text == "Fix it."
    assert run.output == {"a": 1}
    assert T3Client(ScriptedCliHost()).send_and_wait(THREAD, "x", wait).outcome == "not_running"
    assert T3Client(ScriptedCliHost()).start_and_wait(START, wait).outcome == "not_running"
