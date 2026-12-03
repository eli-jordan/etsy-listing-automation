"""``core/clients/t3.py``: the ``t3`` CLI run through the injected ``CliHost``, answered
as spike 10 saw it (plan P4)."""

from __future__ import annotations

import itertools
import threading
from collections.abc import Iterator
from pathlib import Path

import pytest

from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.clients.t3 import T3Client, ThreadStart, poll_delays

from tests.support.cli_host import ScriptedCliHost, completed
from tests.support.t3 import (
    LINK,
    T3_NOT_RUNNING,
    T3_PATH,
    THREAD,
    t3_asking,
    t3_completed,
    t3_failed,
    t3_listed,
    t3_opened,
    t3_refused,
    t3_shown,
)

SCHEMA = Path("C:/schemas/design-run.schema.json")
START = ThreadStart(
    project="shop-workspace",
    brief="Job: generate\nRun: 4270811257-1\n",
    output_schema=SCHEMA,
    provider="claudeAgent",
    model="claude-haiku-5-5",
    options={"effort": "low"},
)


def _start(answer: ProcessResult, tmp_path: Path) -> tuple[ScriptedCliHost, object]:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): answer},
        runs={("thread", "show"): t3_shown()},
    )
    run = T3Client(host).start_thread(
        START, cwd=tmp_path, deadline=Deadline.starting_now(seconds=60)
    )
    return host, run


def test_a_run_starts_with_spike_10_s_command_and_the_brief_on_stdin(tmp_path: Path) -> None:
    host, _ = _start(t3_completed({"summary": "ok"}), tmp_path)

    call = host.last_managed
    assert call.argv == [
        T3_PATH,
        "thread",
        "start",
        "shop-workspace",
        "-",
        "--provider",
        "claudeAgent",
        "--model",
        "claude-haiku-5-5",
        "--option",
        "effort=low",
        "--output-schema",
        str(SCHEMA),
        "--wait",
        "--json",
    ]
    assert call.input_text == START.brief
    assert call.cwd == tmp_path


def test_unset_provider_and_model_leave_t3_s_project_defaults(tmp_path: Path) -> None:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): t3_completed({})},
        runs={("thread", "show"): t3_shown()},
    )
    bare = ThreadStart(project="p", brief="b", output_schema=SCHEMA)

    T3Client(host).start_thread(bare, cwd=tmp_path, deadline=Deadline.starting_now(seconds=60))

    assert "--provider" not in host.last_managed.argv
    assert "--model" not in host.last_managed.argv


@pytest.mark.parametrize(
    ("provider", "model"), [(None, None), ("claudeAgent", None), (None, "claude-haiku-5-5")]
)
def test_options_are_left_out_unless_both_provider_and_model_are_set(
    tmp_path: Path, provider: str | None, model: str | None
) -> None:
    """t3's help: ``--option`` needs ``--provider`` and ``--model``."""
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): t3_completed({})},
        runs={("thread", "show"): t3_shown()},
    )
    start = ThreadStart(
        project="p",
        brief="b",
        output_schema=SCHEMA,
        provider=provider,
        model=model,
        options={"effort": "low"},
    )

    T3Client(host).start_thread(start, cwd=tmp_path, deadline=Deadline.starting_now(seconds=60))

    assert "--option" not in host.last_managed.argv


def test_exit_0_returns_the_schema_output_and_the_thread(tmp_path: Path) -> None:
    _, run = _start(t3_completed({"summary": "two versions"}), tmp_path)

    assert run.outcome == "completed"
    assert run.output == {"summary": "two versions"}
    assert run.thread_id == THREAD
    assert run.link == LINK


def test_the_link_is_read_with_thread_show_as_start_prints_none(tmp_path: Path) -> None:
    host, _ = _start(t3_completed({"summary": "ok"}), tmp_path)

    assert host.ran == [[T3_PATH, "thread", "show", THREAD, "--json"]]


def test_a_thread_show_that_fails_leaves_the_run_without_its_link(tmp_path: Path) -> None:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): t3_completed({"summary": "ok"})},
        runs={("thread", "show"): completed("", returncode=1)},
    )

    run = T3Client(host).start_thread(
        START, cwd=tmp_path, deadline=Deadline.starting_now(seconds=60)
    )

    assert (run.outcome, run.thread_id, run.link) == ("completed", THREAD, None)


def test_exit_1_is_a_failed_run_with_its_error(tmp_path: Path) -> None:
    _, run = _start(t3_failed("Kie refused the request"), tmp_path)

    assert (run.outcome, run.error, run.thread_id) == ("failed", "Kie refused the request", THREAD)


def test_exit_2_means_the_agent_stopped_to_ask(tmp_path: Path) -> None:
    _, run = _start(t3_asking(), tmp_path)

    assert (run.outcome, run.thread_id) == ("asking", THREAD)


def test_t3_not_running_is_recognised_by_its_message(tmp_path: Path) -> None:
    _, run = _start(T3_NOT_RUNNING, tmp_path)

    assert run.outcome == "not_running"
    assert run.error is not None
    assert "Start T3 Code" in run.error


def test_a_machine_without_t3_is_t3_not_running(tmp_path: Path) -> None:
    host = ScriptedCliHost()

    run = T3Client(host).start_thread(
        START, cwd=tmp_path, deadline=Deadline.starting_now(seconds=60)
    )

    assert run.outcome == "not_running"
    assert host.managed_calls == []


def test_a_run_past_its_deadline_is_timed_out(tmp_path: Path) -> None:
    killed = ProcessResult(None, "", "", timed_out=True, cancelled=False)

    _, run = _start(killed, tmp_path)

    assert run.outcome == "timed_out"


SESSION = ThreadStart(
    project="shop-workspace",
    brief="Job: edit\nRun: 4270811257-2\n",
    provider="claudeAgent",
    model="claude-opus-5-5",
    options={"effort": "high"},
)


def _open(answer: object) -> tuple[ScriptedCliHost, object]:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        runs={("thread", "start"): answer, ("thread", "show"): t3_shown()},
    )
    return host, T3Client(host).open_thread(SESSION)


def test_a_session_starts_a_thread_without_waiting_or_an_output_schema() -> None:
    host, _ = _open(t3_opened())

    start = host.run_calls[0]
    assert start.argv == [
        T3_PATH,
        "thread",
        "start",
        "shop-workspace",
        "-",
        "--provider",
        "claudeAgent",
        "--model",
        "claude-opus-5-5",
        "--option",
        "effort=high",
        "--json",
    ]
    assert start.input_text == SESSION.brief


def test_a_session_answers_its_thread_and_the_link_thread_show_gives() -> None:
    host, run = _open(t3_opened())

    assert (run.outcome, run.thread_id, run.link) == ("started", THREAD, LINK)
    assert host.ran[1] == [T3_PATH, "thread", "show", THREAD, "--json"]


def test_a_session_with_t3_code_not_running_says_so() -> None:
    _, run = _open(t3_refused())

    assert run.outcome == "not_running"
    assert run.error is not None
    assert "Start T3 Code" in run.error


def test_a_session_t3_refused_otherwise_is_failed_with_its_error() -> None:
    _, run = _open(t3_refused("Unknown project shop-workspace\n"))

    assert (run.outcome, run.error) == ("failed", "Unknown project shop-workspace")


def test_a_session_t3_could_not_be_run_for_is_failed() -> None:
    _, run = _open(OSError("Access is denied"))

    assert (run.outcome, run.error) == ("failed", "Access is denied")


def test_a_session_on_a_machine_without_t3_is_t3_not_running() -> None:
    host = ScriptedCliHost()

    run = T3Client(host).open_thread(SESSION)

    assert run.outcome == "not_running"
    assert host.run_calls == []


TITLED = ThreadStart(
    project="shop-workspace",
    brief="Job: generate\nRun: 4270811257-1\n",
    output_schema=SCHEMA,
    title="Design run 4270811257-1 (generate) 2026-12-02 13:00:00",
)
OTHER = "Design run 4270811257-9 (edit) 2026-12-01 09:00:00"


def _quick() -> Iterator[float]:
    return itertools.repeat(0.01)


class Found:
    """``on_thread``: what it heard, and an event the scripted run waits on."""

    def __init__(self) -> None:
        self.heard: list[tuple[str, str | None]] = []
        self.event = threading.Event()

    def __call__(self, thread: str, link: str | None) -> None:
        self.heard.append((thread, link))
        self.event.set()


def _running_until(event: threading.Event, answer: ProcessResult) -> object:
    """A managed ``thread start`` that blocks until ``event``, as a run in T3 Code does."""

    def run(_argv: list[str], **_: object) -> ProcessResult:
        assert event.wait(10), "the run's thread was never found"
        return answer

    return run


def _titled(found: Found, listed: object, answer: ProcessResult | None = None) -> tuple:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): _running_until(found.event, answer or t3_completed({}))},
        runs={("thread", "list"): listed, ("thread", "show"): t3_shown()},
    )
    run = T3Client(host, delays=_quick).start_thread(
        TITLED, cwd=Path(), deadline=Deadline.starting_now(seconds=60), on_thread=found
    )
    return host, run


def test_a_titled_run_passes_its_title_to_t3(tmp_path: Path) -> None:
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): t3_completed({})},
        runs={("thread", "show"): t3_shown()},
    )

    T3Client(host).start_thread(TITLED, cwd=tmp_path, deadline=Deadline.starting_now(seconds=60))

    argv = host.last_managed.argv
    assert argv[3:7] == ["shop-workspace", "-", "--title", TITLED.title]


def test_a_running_thread_is_found_by_its_title_in_the_project_s_thread_list() -> None:
    found = Found()

    host, run = _titled(found, completed(t3_listed(OTHER, TITLED.title or "")))

    assert found.heard == [(THREAD, LINK)]
    assert [T3_PATH, "thread", "list", "--project", "shop-workspace", "--json"] in host.ran
    assert (run.thread_id, run.link) == (THREAD, LINK)


def test_a_listed_thread_without_a_link_gets_it_from_thread_show() -> None:
    found = Found()
    listed = t3_listed(TITLED.title or "").replace(f'"link": "{LINK}"', '"link": null')

    host, _ = _titled(found, completed(listed))

    assert found.heard == [(THREAD, LINK)]
    assert [T3_PATH, "thread", "show", THREAD, "--json"] in host.ran


@pytest.mark.parametrize(
    "listed",
    [
        completed(t3_listed(OTHER)),
        completed("[]"),
        completed("not json"),
        completed("", returncode=1),
        OSError("t3 is gone"),
    ],
)
def test_a_thread_list_without_the_run_s_thread_is_looked_at_again(listed: object) -> None:
    """Until the run ends: its end still names the thread and its link."""
    found = Found()
    looked = threading.Event()
    lists: list[list[str]] = []

    def listing(argv: list[str]) -> object:
        lists.append(argv)
        if len(lists) >= 3:
            looked.set()
        if isinstance(listed, Exception):
            raise listed
        return listed

    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        managed={("thread", "start"): _running_until(looked, t3_completed({}))},
        runs={("thread", "list"): listing, ("thread", "show"): t3_shown()},
    )

    run = T3Client(host, delays=_quick).start_thread(
        TITLED, cwd=Path(), deadline=Deadline.starting_now(seconds=60), on_thread=found
    )

    assert found.heard == []
    assert len(lists) >= 3
    assert (run.outcome, run.thread_id, run.link) == ("completed", THREAD, LINK)


def test_nothing_is_heard_after_the_run_ends() -> None:
    found = Found()

    host, _ = _titled(found, completed(t3_listed(TITLED.title or "")))
    lists = sum(argv[1:3] == ["thread", "list"] for argv in host.ran)
    threading.Event().wait(0.1)

    assert sum(argv[1:3] == ["thread", "list"] for argv in host.ran) == lists
    assert len(found.heard) == 1


def test_an_untitled_run_never_lists_threads(tmp_path: Path) -> None:
    host, _ = _start(t3_completed({}), tmp_path)

    assert all(argv[1:3] != ["thread", "list"] for argv in host.ran)


def test_the_lookup_is_every_few_seconds_for_a_minute_then_less_often() -> None:
    delays = list(itertools.islice(poll_delays(), 30))

    assert delays[0] <= 3
    assert sum(d for d in delays if d <= 5) >= 60
    assert delays[-1] >= 10
