"""The ``t3`` CLI that ships with T3 Code, run through the injected ``CliHost`` as
AGENTS.md asks of external commands (technical design, *Threads and turns*; ADR-0065).

An order, or a custom listing's samples, has one T3 thread for all its design runs. Its
first job starts the thread with ``t3 thread start <project> - --json`` and every later
job goes into it with ``t3 thread send <thread> - --json``, each with its brief on stdin.
Neither waits: ``thread start --json`` exits 0 once the thread has started and prints
``threadId``, ``projectId`` and ``runId`` (checked 2026-12-03, plan PR 13), and ``thread
send``'s help says "A busy thread gets it as its next turn; nothing is interrupted". With
no T3 Code server either fails at once, exit 1, with :data:`NOT_RUNNING_MESSAGE`.

``t3 thread show <id> --json`` answers ``{"thread": {...}, "messages": [...]}``: the
thread's ``link``, its ``status`` (``completed`` once a turn ended) and ``activeRunId``,
set while a turn runs and ``null`` once the thread is idle (checked against T3 Code
nightly on 2026-12-04). The design-run queue reads :meth:`T3Client.activity` from it to
tell a turn that ended without ``etsy-listings design finish``. ``t3 thread`` has no
command that interrupts or stops a thread (only ``list``, ``start``, ``send`` and
``show``), so a run stopped here leaves its turn to finish in T3 Code.

AI SEO tasks wait on their turn instead: ``--output-schema <file> --wait --json`` prints
``{"threadId", "runId", "status", "reply", "error", "output"}`` once the turn ends, with
``output`` matching the schema, and exits 1 when the run fails and 2 when the agent waits for
an answer (checked 2026-12-09). Stopping that wait kills the waiting ``t3``, not the turn.

``t3 project`` has only ``add``, ``remove`` and ``rename``: there is no list. ``thread
start`` and ``thread list --project`` take a path inside a project, and ``thread list``
exits 1 with :data:`NO_PROJECT_MESSAGE` when no project holds that path (checked
2026-12-03), so that is how the app asks whether the workspace has a project.
"""

from __future__ import annotations

import json
import subprocess
import tempfile
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Final, Literal

from pydantic import JsonValue

from etsy_listings.core.ai.host import CliHost, CommandHost
from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import CliProcessError, ProcessResult
from etsy_listings.core.keyed_locks import KeyedLocks

NOT_RUNNING_MESSAGE: Final = "No running T3 Code server"
NO_PROJECT_MESSAGE: Final = "No T3 Code project matches"
_NOT_INSTALLED: Final = "The t3 command isn't installed. Install T3 Code, then retry."

Outcome = Literal[
    "completed", "failed", "asking", "not_running", "timed_out", "cancelled", "started"
]
"""How a design run ended, or ``started``: a ``thread start`` or ``thread send`` T3 took."""

Activity = Literal["busy", "idle", "unknown"]
"""Whether the thread is running a turn, by ``thread show``; ``unknown`` when ``t3`` didn't
answer, which tells the queue nothing either way."""


@dataclass(frozen=True)
class ThreadStart:
    project: str
    """The T3 project the thread starts in: its agent works in its folder, not the caller's."""
    brief: str
    provider: str | None = None
    model: str | None = None
    options: Mapping[str, str] = field(default_factory=dict)
    """Each passed as ``--option key=value``, only with both provider and model set. Unset
    provider and model leave the project's."""
    title: str | None = None
    """The thread's title in T3 Code."""


@dataclass(frozen=True)
class ThreadRun:
    outcome: Outcome
    thread_id: str | None = None
    link: str | None = None
    output: JsonValue = None
    error: str | None = None
    reply: str | None = None
    """A waited turn's last message, beside the ``output`` its schema asked for."""


@dataclass(frozen=True)
class Wait:
    """How long a waited turn may run, and what stops waiting on it sooner."""

    schema: Mapping[str, Any]
    deadline: Deadline
    cancel_event: threading.Event | None = None


class T3Client:
    def __init__(self, host: CliHost, *, command: str = "t3") -> None:
        self._host = host
        self._command = command

    def start_thread(self, start: ThreadStart) -> ThreadRun:
        """Start a thread with ``start.brief`` as its first turn, without waiting on it: the
        answer is the thread and its link, or why it did not start."""
        executable = self._host.which(self._command)
        if executable is None:
            return ThreadRun("not_running", error=_NOT_INSTALLED)
        sent = self._sent(_argv(executable, start), start.brief)
        if isinstance(sent, ThreadRun):
            return sent
        thread = _text(_payload(sent), "threadId")
        if thread is None:
            return ThreadRun("failed", error="t3 started no thread it named")
        return ThreadRun("started", thread, self.link(thread))

    def send(self, thread_id: str, message: str) -> ThreadRun:
        """Send ``message`` into the thread as its next turn, queued behind a turn that is
        running, without waiting on it."""
        executable = self._host.which(self._command)
        if executable is None:
            return ThreadRun("not_running", error=_NOT_INSTALLED)
        argv = [executable, "thread", "send", thread_id, "-", "--json"]
        sent = self._sent(argv, message)
        return sent if isinstance(sent, ThreadRun) else ThreadRun("started", thread_id)

    def start_and_wait(self, start: ThreadStart, wait: Wait) -> ThreadRun:
        """Start a thread and wait for its first turn's schema-shaped output."""
        executable = self._host.which(self._command)
        if executable is None:
            return ThreadRun("not_running", error=_NOT_INSTALLED)
        return self._waited(_argv(executable, start), start.brief, wait)

    def send_and_wait(self, thread_id: str, message: str, wait: Wait) -> ThreadRun:
        """Send the thread its next turn and wait for that turn's schema-shaped output."""
        executable = self._host.which(self._command)
        if executable is None:
            return ThreadRun("not_running", error=_NOT_INSTALLED)
        return self._waited([executable, "thread", "send", thread_id, "-", "--json"], message, wait)

    def _waited(self, argv: list[str], message: str, wait: Wait) -> ThreadRun:
        with tempfile.TemporaryDirectory(prefix="etsy-listings-t3-") as folder:
            schema = Path(folder) / "schema.json"
            schema.write_bytes(json.dumps(dict(wait.schema)).encode("utf-8"))
            waiting = [*argv[:-1], "--output-schema", str(schema), "--wait", "--json"]
            try:
                result = self._host.run_managed(
                    waiting,
                    cwd=Path(folder),
                    input_text=message,
                    deadline=wait.deadline,
                    cancel_event=wait.cancel_event,
                )
            except CliProcessError as exc:
                return ThreadRun("failed", error=str(exc))
        return _waited_run(result)

    def activity(self, thread_id: str) -> Activity:
        """Busy while a turn runs (``activeRunId`` set, or ``status`` ``running``), idle
        otherwise."""
        thread = self._shown(thread_id)
        if thread is None:
            return "unknown"
        busy = thread.get("activeRunId") or thread.get("status") == "running"
        return "busy" if busy else "idle"

    def link(self, thread_id: str) -> str | None:
        """The link the seller opens, which ``thread start`` doesn't print. Nothing depends
        on it, so a failed lookup leaves it unset."""
        thread = self._shown(thread_id)
        return _text(thread, "link") if thread is not None else None

    def _sent(self, argv: list[str], message: str) -> ThreadRun | str:
        """``t3``'s stdout once it took the message, or why it didn't."""
        try:
            result = self._host.run(argv, input_text=message, timeout=_OPENING)
        except (OSError, subprocess.SubprocessError) as exc:
            return ThreadRun("failed", error=str(exc))
        if NOT_RUNNING_MESSAGE in result.stderr or NOT_RUNNING_MESSAGE in result.stdout:
            return ThreadRun("not_running", error=_last_line(result.stderr or result.stdout))
        if result.returncode != 0:
            error = _last_line(result.stderr or result.stdout) or f"t3 exited {result.returncode}"
            return ThreadRun("failed", error=error)
        return result.stdout

    def _shown(self, thread_id: str) -> dict[str, JsonValue] | None:
        executable = self._host.which(self._command)
        if executable is None:
            return None
        try:
            argv = [executable, "thread", "show", thread_id, "--json"]
            shown = self._host.run(argv, timeout=_SHOWING)
        except (OSError, subprocess.SubprocessError):
            return None
        thread = _payload(shown.stdout).get("thread") if shown.returncode == 0 else None
        return thread if isinstance(thread, dict) else None


ProjectFound = Literal["found", "missing", "unknown"]


@dataclass(frozen=True)
class ProjectLookup:
    found: ProjectFound
    error: str | None = None
    """Why ``unknown``: T3 Code isn't running, or ``t3`` failed."""


FOUND_SECONDS: Final = 30.0
MISSING_SECONDS: Final = 5.0
_KEPT_LIMIT: Final = 64

_LookupKey = tuple[int, str, str]


@dataclass(frozen=True)
class _Kept:
    host: CommandHost
    """Kept so the host's ``id`` in the key cannot be reused by another host while this lives."""
    answer: ProjectLookup
    until: float


class FoundProjects:
    """``t3``'s answers per host, command and project: ``found`` trusted for
    :data:`FOUND_SECONDS`, ``missing`` and ``unknown`` for :data:`MISSING_SECONDS`, so a project
    the seller just added, or T3 Code just started, shows within seconds. Callers that arrive
    while ``t3`` runs for their key wait for its answer rather than starting their own."""

    def __init__(
        self,
        *,
        seconds: float = FOUND_SECONDS,
        missing_seconds: float = MISSING_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._seconds = {"found": seconds, "missing": missing_seconds, "unknown": missing_seconds}
        self._clock = clock
        self._lock = threading.Lock()
        self._kept: dict[_LookupKey, _Kept] = {}
        self._asking: KeyedLocks[_LookupKey] = KeyedLocks()
        self._generation = 0

    def lookup(
        self, host: CommandHost, key: _LookupKey, ask: Callable[[], ProjectLookup], *, fresh: bool
    ) -> ProjectLookup:
        kept = None if fresh else self._kept_answer(host, key)
        if kept is not None:
            return kept
        with self._asking.hold(key):
            kept = None if fresh else self._kept_answer(host, key)
            if kept is not None:
                return kept
            with self._lock:
                generation = self._generation
            answer = ask()
            self._remember(host, key, answer, generation)
            return answer

    def forget(self) -> None:
        with self._lock:
            self._kept.clear()
            self._generation += 1

    def _kept_answer(self, host: CommandHost, key: _LookupKey) -> ProjectLookup | None:
        with self._lock:
            kept = self._kept.get(key)
            if kept is None or kept.host is not host or kept.until <= self._clock():
                return None
            return kept.answer

    def _remember(
        self, host: CommandHost, key: _LookupKey, answer: ProjectLookup, generation: int
    ) -> None:
        with self._lock:
            # A forget() while t3 ran may describe a change this answer predates.
            if generation != self._generation:
                self._kept.pop(key, None)
                return
            if len(self._kept) >= _KEPT_LIMIT:
                self._kept.clear()
            self._kept[key] = _Kept(host, answer, self._clock() + self._seconds[answer.found])


FOUND_PROJECTS: Final = FoundProjects()
"""Process-wide, so every check in the app shares one ``t3`` answer."""


def forget_found_projects() -> None:
    """For a change ``t3`` cannot see yet, such as a new ``design_runs.t3_project``."""
    FOUND_PROJECTS.forget()


class T3Projects:
    """Whether a T3 Code project holds a folder, and adding one, through ``t3``."""

    def __init__(
        self, host: CommandHost, *, command: str = "t3", found: FoundProjects = FOUND_PROJECTS
    ) -> None:
        self._host = host
        self._command = command
        self._found = found

    def lookup(self, project: str, *, fresh: bool = False) -> ProjectLookup:
        """``fresh`` asks ``t3`` even when it answered moments ago."""
        key = (id(self._host), self._command, project)
        return self._found.lookup(self._host, key, lambda: self._ask(project), fresh=fresh)

    def _ask(self, project: str) -> ProjectLookup:
        executable = self._host.which(self._command)
        if executable is None:
            return ProjectLookup("unknown", _NOT_INSTALLED)
        argv = [executable, "thread", "list", "--project", project, "--json"]
        try:
            listed = self._host.run(argv, timeout=_SHOWING)
        except (OSError, subprocess.SubprocessError) as exc:
            return ProjectLookup("unknown", str(exc))
        said = f"{listed.stderr or ''}\n{listed.stdout or ''}"
        if listed.returncode == 0:
            return ProjectLookup("found")
        if NO_PROJECT_MESSAGE in said:
            return ProjectLookup("missing")
        if NOT_RUNNING_MESSAGE in said:
            return ProjectLookup("unknown", "T3 Code isn't running.")
        return ProjectLookup("unknown", _last_line(said) or f"t3 exited {listed.returncode}")

    def add(self, root: Path, title: str) -> str | None:
        """Add the project rooted at ``root``; the answer is why it failed, or ``None``."""
        executable = self._host.which(self._command)
        if executable is None:
            return _NOT_INSTALLED
        argv = [executable, "project", "add", str(root), "--title", title]
        try:
            added = self._host.run(argv, timeout=_SHOWING)
        except (OSError, subprocess.SubprocessError) as exc:
            return str(exc)
        if added.returncode == 0:
            self._found.forget()
            return None
        return _last_line(f"{added.stderr or ''}\n{added.stdout or ''}") or (
            f"t3 exited {added.returncode}"
        )


_OPENING: Final = 60.0
"""Seconds ``thread start`` or ``thread send`` may take to answer."""
_SHOWING: Final = 15.0
"""Seconds ``thread show`` or ``thread list`` may take, so a hung T3 can't hold a run's
watch."""


def _argv(executable: str, start: ThreadStart) -> list[str]:
    argv = [executable, "thread", "start", start.project, "-"]
    if start.title:
        argv += ["--title", start.title]
    if start.provider:
        argv += ["--provider", start.provider]
    if start.model:
        argv += ["--model", start.model]
    # t3's help: --option "needs --provider and --model". With either unset the run takes
    # the project's defaults, so the options are left out rather than refused by t3.
    if start.provider and start.model:
        for key, value in start.options.items():
            argv += ["--option", f"{key}={value}"]
    return [*argv, "--json"]


def _waited_run(result: ProcessResult) -> ThreadRun:
    if result.cancelled:
        return ThreadRun("cancelled")
    if result.timed_out:
        return ThreadRun("timed_out")
    said = result.stderr or result.stdout
    if NOT_RUNNING_MESSAGE in result.stderr or NOT_RUNNING_MESSAGE in result.stdout:
        return ThreadRun("not_running", error=_last_line(said))
    payload = _payload(result.stdout)
    thread = _text(payload, "threadId")
    if result.returncode == 0:
        reply = _text(payload, "reply")
        return ThreadRun("completed", thread, output=payload.get("output"), reply=reply)
    said_why = _text(payload, "error") or _text(payload, "reply") if payload else _last_line(said)
    error = said_why or f"t3 exited {result.returncode}"
    return ThreadRun("asking" if result.returncode == _ASKING else "failed", thread, error=error)


_ASKING: Final = 2
"""``--wait``'s exit status when the agent stopped to ask a question."""


def _payload(stdout: str) -> dict[str, JsonValue]:
    try:
        payload = json.loads(stdout)
    except ValueError:
        return {}
    return payload if isinstance(payload, dict) else {}


def _text(payload: Mapping[str, JsonValue], key: str) -> str | None:
    value = payload.get(key)
    return value if isinstance(value, str) and value else None


def _last_line(text: str) -> str | None:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return lines[-1] if lines else None
