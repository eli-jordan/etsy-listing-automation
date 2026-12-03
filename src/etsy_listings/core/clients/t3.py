"""The ``t3`` CLI that ships with T3 Code, run through the injected ``CliHost`` as
AGENTS.md asks of external commands (technical design, *Starting a run*; ADR-0065).

What it answers is spike 10's: ``--wait --json`` prints one JSON object with
``output`` (matching ``--output-schema``), ``status``, ``error`` and the thread;
exit 0 is a finished run, 1 a failed one, 2 an agent that stopped to ask. With
no T3 Code server it fails at once, exit 1, with :data:`NOT_RUNNING_MESSAGE`.

Checked against T3 Code 0.1.12-nightly on 2026-12-02 (plan PR 8b): the object's
keys are ``threadId``, ``runId``, ``status``, ``reply``, ``error`` and
``output``, with no link; ``t3 thread show <id> --json`` has it as
``thread.link``. ``t3 thread`` has no command that interrupts or stops a thread
(only ``list``, ``start``, ``send`` and ``show``), so a run stopped here leaves
its T3 thread to finish or be stopped in T3 Code.

Without ``--wait``, ``thread start --json`` exits 0 once the thread has started
and prints only ``threadId``, ``projectId`` and ``runId`` (checked 2026-12-03,
plan PR 13): the design editor's *Work on this with an agent* opens a session
that way and never waits on it.

``--wait`` gives the thread only when the run ends, so a run is started with a ``--title``
of its own and its thread looked up by that title in ``t3 thread list --project <project>
--json`` while it goes: a JSON array, newest first, of objects with ``threadId``,
``title`` and ``link`` among others (checked 2026-12-03, plan PR 30). That lets the seller
open a run's session while it is still working.

``t3 project`` has only ``add``, ``remove`` and ``rename``: there is no list. ``thread
start`` and ``thread list --project`` take a path inside a project, and ``thread list``
exits 1 with :data:`NO_PROJECT_MESSAGE` when no project holds that path (checked
2026-12-03), so that is how the app asks whether the workspace has a project.
"""

from __future__ import annotations

import itertools
import json
import logging
import subprocess
import threading
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Final, Literal

from pydantic import JsonValue

from etsy_listings.core.ai.host import CliHost, CommandHost
from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import CliProcessError, ProcessResult

logger = logging.getLogger(__name__)

NOT_RUNNING_MESSAGE: Final = "No running T3 Code server"
NO_PROJECT_MESSAGE: Final = "No T3 Code project matches"
_NOT_INSTALLED: Final = "The t3 command isn't installed. Install T3 Code, then retry."

Outcome = Literal[
    "completed", "failed", "asking", "not_running", "timed_out", "cancelled", "started"
]
"""``started``: a session :meth:`T3Client.open_thread` opened, still going in T3 Code."""


@dataclass(frozen=True)
class ThreadStart:
    project: str
    """The T3 project the run starts in: runs start in its folder, not the caller's."""
    brief: str
    output_schema: Path | None = None
    """What a headless run answers with; a session the seller works in has none."""
    provider: str | None = None
    model: str | None = None
    options: Mapping[str, str] = field(default_factory=dict)
    """Each passed as ``--option key=value``, only with both provider and model set. Unset
    provider and model leave the project's."""
    title: str | None = None
    """The thread's title in T3 Code, by which :meth:`T3Client.start_thread` finds the
    thread while the run goes; unique to the run, or the lookup may find another's."""


@dataclass(frozen=True)
class ThreadRun:
    outcome: Outcome
    thread_id: str | None = None
    link: str | None = None
    output: JsonValue = None
    error: str | None = None


ThreadFound = Callable[[str, str | None], None]
"""Told a running thread's id and link (``None`` when T3 gave none) once it is found."""


def poll_delays() -> Iterator[float]:
    """Seconds between ``thread list`` looks for a run's thread: every few seconds for its
    first minute, then less often. T3 Code makes the thread within a second or two."""
    yield 2.0
    yield from itertools.repeat(3.0, 20)
    yield from itertools.repeat(15.0)


class T3Client:
    def __init__(
        self,
        host: CliHost,
        *,
        command: str = "t3",
        delays: Callable[[], Iterator[float]] = poll_delays,
    ) -> None:
        self._host = host
        self._command = command
        self._delays = delays

    def start_thread(
        self,
        start: ThreadStart,
        *,
        cwd: Path,
        deadline: Deadline,
        cancel: threading.Event | None = None,
        on_thread: ThreadFound | None = None,
    ) -> ThreadRun:
        """Blocks until the run ends. Past ``deadline`` or on ``cancel`` the host kills the
        process tree; the T3 thread itself is left for the seller to open (``t3`` cannot
        stop it). With a ``start.title``, ``on_thread`` hears the thread as soon as ``thread
        list`` shows it, on another thread and always before this returns, so the answer
        here is the last word."""
        executable = self._host.which(self._command)
        if executable is None:
            return ThreadRun("not_running", error=_NOT_INSTALLED)
        stop = threading.Event()
        watcher = None
        if on_thread is not None and start.title:
            watcher = threading.Thread(
                target=self._watch,
                args=(executable, start, on_thread, stop),
                name=f"t3-thread-{start.title}",
                daemon=True,
            )
            watcher.start()
        try:
            result = self._host.run_managed(
                _argv(executable, start),
                cwd=cwd,
                input_text=start.brief,
                deadline=deadline,
                cancel_event=cancel,
            )
        except CliProcessError as exc:
            return ThreadRun("failed", error=str(exc))
        finally:
            stop.set()
            if watcher is not None:
                watcher.join()
        run = _ended(result)
        if run.thread_id is None:
            return run
        return replace(run, link=self._link(executable, run.thread_id))

    def open_thread(self, start: ThreadStart) -> ThreadRun:
        """Start a thread the seller carries on in T3 Code, without waiting on it: the
        answer is the thread and its link, or why it did not start."""
        executable = self._host.which(self._command)
        if executable is None:
            return ThreadRun("not_running", error=_NOT_INSTALLED)
        try:
            result = self._host.run(
                _argv(executable, start, wait=False), input_text=start.brief, timeout=_OPENING
            )
        except (OSError, subprocess.SubprocessError) as exc:
            return ThreadRun("failed", error=str(exc))
        if NOT_RUNNING_MESSAGE in result.stderr or NOT_RUNNING_MESSAGE in result.stdout:
            return ThreadRun("not_running", error=_last_line(result.stderr or result.stdout))
        thread = _text(_payload(result.stdout), "threadId")
        if result.returncode != 0 or thread is None:
            error = _last_line(result.stderr) or f"t3 exited {result.returncode}"
            return ThreadRun("failed", error=error)
        return ThreadRun("started", thread, self._link(executable, thread))

    def _watch(
        self, executable: str, start: ThreadStart, found: ThreadFound, stop: threading.Event
    ) -> None:
        """Look for the run's thread by its title until it shows or the run ends."""
        try:
            for delay in self._delays():
                if stop.wait(delay):
                    return
                thread = self._listed(executable, start)
                if thread is not None and not stop.is_set():
                    thread_id, link = thread
                    found(thread_id, link or self._link(executable, thread_id))
                    return
        except Exception:
            # The run doesn't depend on its link showing early: its end still gives one.
            logger.exception("looking up the T3 thread %r failed", start.title)

    def _listed(self, executable: str, start: ThreadStart) -> tuple[str, str | None] | None:
        """The thread titled ``start.title`` in the project's ``thread list``, if it is there."""
        argv = [executable, "thread", "list", "--project", start.project, "--json"]
        try:
            listed = self._host.run(argv, timeout=_SHOWING)
        except (OSError, subprocess.SubprocessError):
            return None
        return _titled(listed.stdout, start.title) if listed.returncode == 0 else None

    def _link(self, executable: str, thread_id: str) -> str | None:
        """The link the seller opens, which ``thread start`` doesn't print. A run's outcome
        doesn't depend on it, so a failed lookup leaves it unset."""
        try:
            argv = [executable, "thread", "show", thread_id, "--json"]
            shown = self._host.run(argv, timeout=_SHOWING)
        except (OSError, subprocess.SubprocessError):
            return None
        thread = _payload(shown.stdout).get("thread") if shown.returncode == 0 else None
        return _text(thread, "link") if isinstance(thread, dict) else None


ProjectFound = Literal["found", "missing", "unknown"]


@dataclass(frozen=True)
class ProjectLookup:
    found: ProjectFound
    error: str | None = None
    """Why ``unknown``: T3 Code isn't running, or ``t3`` failed."""


class T3Projects:
    """Whether a T3 Code project holds a folder, and adding one, through ``t3``."""

    def __init__(self, host: CommandHost, *, command: str = "t3") -> None:
        self._host = host
        self._command = command

    def lookup(self, project: str) -> ProjectLookup:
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
            return None
        return _last_line(f"{added.stderr or ''}\n{added.stdout or ''}") or (
            f"t3 exited {added.returncode}"
        )


_OPENING: Final = 60.0
"""Seconds ``thread start`` without ``--wait`` may take to answer."""
_SHOWING: Final = 15.0
"""Seconds ``thread show`` or ``thread list`` may take: past the run's own deadline, a hung
T3 would otherwise hold the run's slot in the queue."""

_EXITS: Final[dict[int | None, Outcome]] = {0: "completed", 2: "asking"}
"""Spike 10's exit codes; any other is a failed run."""


def _ended(result: ProcessResult) -> ThreadRun:
    if result.timed_out or result.cancelled:
        return ThreadRun("timed_out" if result.timed_out else "cancelled")
    if NOT_RUNNING_MESSAGE in result.stderr or NOT_RUNNING_MESSAGE in result.stdout:
        return ThreadRun("not_running", error=_last_line(result.stderr or result.stdout))
    payload = _payload(result.stdout)
    outcome = _EXITS.get(result.returncode, "failed")
    if outcome == "completed":
        output, error = payload.get("output"), None
    else:
        output = None
        error = _text(payload, "error") or _last_line(result.stderr)
        error = error or (f"t3 exited {result.returncode}" if outcome == "failed" else None)
    return ThreadRun(outcome, _text(payload, "threadId"), None, output, error)


def _argv(executable: str, start: ThreadStart, *, wait: bool = True) -> list[str]:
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
    if start.output_schema is not None:
        argv += ["--output-schema", str(start.output_schema)]
    return [*argv, "--wait", "--json"] if wait else [*argv, "--json"]


def _titled(stdout: str, title: str | None) -> tuple[str, str | None] | None:
    """The id and link of the thread titled ``title`` in ``thread list --json``'s array."""
    try:
        threads = json.loads(stdout)
    except ValueError:
        return None
    for thread in threads if isinstance(threads, list) else []:
        if not isinstance(thread, dict) or thread.get("title") != title:
            continue
        thread_id = _text(thread, "threadId")
        if thread_id is not None:
            return thread_id, _text(thread, "link")
    return None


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
