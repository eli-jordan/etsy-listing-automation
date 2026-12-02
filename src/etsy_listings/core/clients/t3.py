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
"""

from __future__ import annotations

import json
import subprocess
import threading
from collections.abc import Mapping
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Final, Literal

from pydantic import JsonValue

from etsy_listings.core.ai.host import CliHost
from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import CliProcessError, ProcessResult

NOT_RUNNING_MESSAGE: Final = "No running T3 Code server"
_NOT_INSTALLED: Final = "The t3 command isn't installed. Install T3 Code, then retry."

Outcome = Literal["completed", "failed", "asking", "not_running", "timed_out", "cancelled"]


@dataclass(frozen=True)
class ThreadStart:
    project: str
    """The T3 project the run starts in: runs start in its folder, not the caller's."""
    brief: str
    output_schema: Path
    provider: str | None = None
    model: str | None = None
    options: Mapping[str, str] = field(default_factory=dict)
    """Each passed as ``--option key=value``, only with both provider and model set. Unset
    provider and model leave the project's."""


@dataclass(frozen=True)
class ThreadRun:
    outcome: Outcome
    thread_id: str | None = None
    link: str | None = None
    output: JsonValue = None
    error: str | None = None


class T3Client:
    def __init__(self, host: CliHost, *, command: str = "t3") -> None:
        self._host = host
        self._command = command

    def start_thread(
        self,
        start: ThreadStart,
        *,
        cwd: Path,
        deadline: Deadline,
        cancel: threading.Event | None = None,
    ) -> ThreadRun:
        """Blocks until the run ends. Past ``deadline`` or on ``cancel`` the host kills the
        process tree; the T3 thread itself is left for the seller to open (``t3`` cannot
        stop it)."""
        executable = self._host.which(self._command)
        if executable is None:
            return ThreadRun("not_running", error=_NOT_INSTALLED)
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
        run = _ended(result)
        if run.thread_id is None:
            return run
        return replace(run, link=self._link(executable, run.thread_id))

    def _link(self, executable: str, thread_id: str) -> str | None:
        """The link the seller opens, which ``thread start`` doesn't print. A run's outcome
        doesn't depend on it, so a failed lookup leaves it unset."""
        try:
            shown = self._host.run([executable, "thread", "show", thread_id, "--json"])
        except (OSError, subprocess.SubprocessError):
            return None
        thread = _payload(shown.stdout).get("thread") if shown.returncode == 0 else None
        return _text(thread, "link") if isinstance(thread, dict) else None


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


def _argv(executable: str, start: ThreadStart) -> list[str]:
    argv = [executable, "thread", "start", start.project, "-"]
    if start.provider:
        argv += ["--provider", start.provider]
    if start.model:
        argv += ["--model", start.model]
    # t3's help: --option "needs --provider and --model". With either unset the run takes
    # the project's defaults, so the options are left out rather than refused by t3.
    if start.provider and start.model:
        for key, value in start.options.items():
            argv += ["--option", f"{key}={value}"]
    return [*argv, "--output-schema", str(start.output_schema), "--wait", "--json"]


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
