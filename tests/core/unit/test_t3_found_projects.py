"""``T3Projects.lookup`` through ``FoundProjects``: a ``found`` answer is reused per host and
project for a while, ``missing`` and ``unknown`` for a few seconds, and concurrent asks share one
``t3``."""

from __future__ import annotations

import threading
from pathlib import Path

import pytest

from etsy_listings.core.clients.t3 import (
    FOUND_SECONDS,
    MISSING_SECONDS,
    FoundProjects,
    ProjectLookup,
    T3Projects,
    forget_found_projects,
)

from tests.support.cli_host import ScriptedCliHost
from tests.support.t3_projects import ScriptedT3Projects

PROJECT = "/workspace"
WAIT = 10


class _Clock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock() -> _Clock:
    return _Clock()


@pytest.fixture
def found(clock: _Clock) -> FoundProjects:
    return FoundProjects(clock=clock)


def _host(t3: ScriptedT3Projects, tmp_path: Path) -> ScriptedCliHost:
    return ScriptedCliHost(installed={"t3": str(tmp_path / "t3.cmd")}, runs=t3.runs)


def _asked(host: ScriptedCliHost) -> int:
    return sum(1 for call in host.run_calls if "list" in call.argv)


def test_a_found_project_is_asked_once_until_it_expires(
    tmp_path: Path, found: FoundProjects, clock: _Clock
) -> None:
    host = _host(ScriptedT3Projects(roots={PROJECT}), tmp_path)
    projects = T3Projects(host, found=found)

    answers = [projects.lookup(PROJECT) for _ in range(3)]
    clock.now += FOUND_SECONDS - 1
    projects.lookup(PROJECT)

    assert answers == [ProjectLookup("found")] * 3
    assert _asked(host) == 1
    clock.now += 1
    projects.lookup(PROJECT)
    assert _asked(host) == 2


def test_a_missing_project_or_a_stopped_t3_is_asked_again_after_a_few_seconds(
    tmp_path: Path, found: FoundProjects, clock: _Clock
) -> None:
    t3 = ScriptedT3Projects(running=False)
    host = _host(t3, tmp_path)
    projects = T3Projects(host, found=found)

    assert projects.lookup(PROJECT) == ProjectLookup("unknown", "T3 Code isn't running.")
    t3.running = True
    assert projects.lookup(PROJECT).found == "unknown"
    clock.now += MISSING_SECONDS
    assert projects.lookup(PROJECT).found == "missing"
    t3.roots.add(PROJECT)
    clock.now += MISSING_SECONDS - 1
    assert projects.lookup(PROJECT).found == "missing"
    clock.now += 1
    assert projects.lookup(PROJECT).found == "found"
    assert _asked(host) == 3


def test_a_fresh_lookup_or_a_forget_asks_past_a_missing_answer(
    tmp_path: Path, found: FoundProjects
) -> None:
    t3 = ScriptedT3Projects()
    host = _host(t3, tmp_path)
    projects = T3Projects(host, found=found)
    assert projects.lookup(PROJECT).found == "missing"
    t3.roots.add(PROJECT)

    assert projects.lookup(PROJECT, fresh=True).found == "found"
    t3.roots.clear()
    found.forget()
    assert projects.lookup(PROJECT).found == "missing"
    assert _asked(host) == 3


def test_adding_a_project_drops_what_was_kept(tmp_path: Path, found: FoundProjects) -> None:
    t3 = ScriptedT3Projects()
    projects = T3Projects(_host(t3, tmp_path), found=found)
    root = tmp_path / "workspace"
    assert projects.lookup(str(root)).found == "missing"

    assert projects.add(root, "Workspace") is None

    assert projects.lookup(str(root)).found == "found"


def test_a_fresh_lookup_asks_and_a_failure_drops_what_was_found(
    tmp_path: Path, found: FoundProjects
) -> None:
    t3 = ScriptedT3Projects(roots={PROJECT})
    host = _host(t3, tmp_path)
    projects = T3Projects(host, found=found)
    projects.lookup(PROJECT)
    t3.running = False

    assert projects.lookup(PROJECT).found == "found"
    assert projects.lookup(PROJECT, fresh=True).found == "unknown"
    assert projects.lookup(PROJECT).found == "unknown"
    assert _asked(host) == 2


def test_forgetting_makes_the_next_lookup_ask(tmp_path: Path, found: FoundProjects) -> None:
    t3 = ScriptedT3Projects(roots={PROJECT})
    host = _host(t3, tmp_path)
    projects = T3Projects(host, found=found)
    projects.lookup(PROJECT)
    t3.roots.clear()

    found.forget()

    assert projects.lookup(PROJECT).found == "missing"


def test_each_host_and_project_has_its_own_answer(tmp_path: Path, found: FoundProjects) -> None:
    first = _host(ScriptedT3Projects(roots={PROJECT}), tmp_path)
    second = _host(ScriptedT3Projects(), tmp_path)
    T3Projects(first, found=found).lookup(PROJECT)

    assert T3Projects(second, found=found).lookup(PROJECT).found == "missing"
    assert T3Projects(first, found=found).lookup("/other").found == "missing"
    assert T3Projects(first, found=found).lookup(PROJECT).found == "found"
    assert (_asked(first), _asked(second)) == (2, 1)
    assert T3Projects(second, found=found).lookup(PROJECT).found == "missing"
    assert _asked(second) == 1


def test_an_answer_t3_gave_before_a_forget_is_not_kept(
    tmp_path: Path, found: FoundProjects
) -> None:
    t3 = ScriptedT3Projects(roots={PROJECT})

    def list_then_forget(argv: list[str]):  # type: ignore[no-untyped-def]  # -- a RunAnswer
        answer = t3.thread_list(argv)
        found.forget()
        return answer

    host = ScriptedCliHost(
        installed={"t3": str(tmp_path / "t3.cmd")}, runs={("thread", "list"): list_then_forget}
    )
    projects = T3Projects(host, found=found)

    assert projects.lookup(PROJECT).found == "found"
    projects.lookup(PROJECT)
    assert _asked(host) == 2


def test_many_found_answers_are_dropped_rather_than_grown_without_bound(
    tmp_path: Path, found: FoundProjects
) -> None:
    roots = {f"/workspace-{n}" for n in range(70)}
    host = _host(ScriptedT3Projects(roots=roots), tmp_path)
    projects = T3Projects(host, found=found)
    for root in sorted(roots):
        projects.lookup(root)

    projects.lookup("/workspace-0")

    assert _asked(host) == 71


@pytest.mark.parametrize(
    ("t3", "answer"),
    [
        (ScriptedT3Projects(roots={PROJECT}), "found"),
        (ScriptedT3Projects(), "missing"),
        (ScriptedT3Projects(running=False), "unknown"),
    ],
)
def test_lookups_arriving_together_share_one_t3(
    tmp_path: Path, found: FoundProjects, t3: ScriptedT3Projects, answer: str
) -> None:
    started = threading.Event()
    release = threading.Event()

    def slow_list(argv: list[str]):  # type: ignore[no-untyped-def]  # -- a RunAnswer
        started.set()
        assert release.wait(WAIT)
        return t3.thread_list(argv)

    host = ScriptedCliHost(
        installed={"t3": str(tmp_path / "t3.cmd")}, runs={("thread", "list"): slow_list}
    )
    projects = T3Projects(host, found=found)
    answers: list[ProjectLookup] = []
    threads = [
        threading.Thread(target=lambda: answers.append(projects.lookup(PROJECT))) for _ in range(5)
    ]
    threads[0].start()
    assert started.wait(WAIT)
    for thread in threads[1:]:
        thread.start()
    release.set()
    for thread in threads:
        thread.join(WAIT)

    assert {lookup.found for lookup in answers} == {answer}
    assert len(answers) == 5
    assert _asked(host) == 1
    assert len(found._asking) == 0


def test_the_process_wide_answers_are_what_forget_found_projects_clears(tmp_path: Path) -> None:
    t3 = ScriptedT3Projects(roots={PROJECT})
    host = _host(t3, tmp_path)
    projects = T3Projects(host)
    projects.lookup(PROJECT)
    t3.roots.clear()

    assert projects.lookup(PROJECT).found == "found"
    forget_found_projects()
    assert projects.lookup(PROJECT).found == "missing"
