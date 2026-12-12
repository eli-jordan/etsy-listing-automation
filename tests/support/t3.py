"""The ``t3`` CLI as T3 Code answers it, for a ``ScriptedCliHost`` (plan P4, P7).

An order (or a listing's samples) has one thread. ``t3 thread start <project> - --json <
brief`` starts it without waiting and prints ``threadId``, ``projectId`` and ``runId``
(T3 Code 0.1.12-nightly, 2026-12-03); ``t3 thread send <thread> - --json < brief`` queues
the next turn. ``t3 thread show <id> --json`` answers ``{"thread": {...}, "messages":
[...]}`` with the thread's ``link``, ``status`` and ``activeRunId``, set while a turn runs
(checked 2026-12-04). With no T3 Code server each fails within a second, exit 1, with "No
running T3 Code server … Start T3 Code, then retry."

:class:`DesignAgent` plays the custom-order-design skill behind those commands: it takes
each turn the app sent and does what the test scripted for its job, ending the turn as
the skill does, with ``etsy-listings design finish`` (in process, through ``agent_api``).
"""

from __future__ import annotations

import io
import itertools
import json
import re
import subprocess
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import yaml
from PIL import Image, ImageDraw
from pydantic import JsonValue

from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.orders.agent_api import finish
from etsy_listings.core.application.orders.design_runs import DesignRuns, TurnEnd
from etsy_listings.core.application.receipts.readings import record_reading
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.orders.runs import load_run
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.cli_host import ManagedAnswer, ScriptedCliHost, completed, finished

T3_PATH = "C:/Users/Admin/AppData/Local/Programs/t3code/t3.exe"
THREAD = "mcp:7a1c9f2e-55b0-4d0e-9a51-6f3c2b8e4d10"
LINK = "https://app.t3.codes/threads/3ed625a1-f57d-4b56-96e0-3220ea610123/mcp%3A7a1c9f2e-55b0-4d0e-9a51-6f3c2b8e4d10"
NOT_RUNNING = "No running T3 Code server was found. Start T3 Code, then retry.\n"


def assert_order_group(brief: str) -> None:
    instructions = brief.partition("\n\n")[0]
    assert "`t3_thread_group`" in instructions
    assert (
        '{"action":"group","group":{"id":"a2734966-1a20-4d5f-8e56-67593727c582",'
        '"name":"Etsy Orders"}}' in instructions
    )


def t3_shown(
    *, thread: str = THREAD, link: str = LINK, busy: bool = False
) -> subprocess.CompletedProcess[str]:
    """``t3 thread show <id> --json``: the thread, with the link the seller opens, and
    ``activeRunId`` while a turn runs."""
    shown = {
        "threadId": thread,
        "link": link,
        "status": "running" if busy else "completed",
        "activeRunId": f"run:thread:{thread}:ordinal:2" if busy else None,
        "runtimeMode": "full-access",
    }
    return completed(json.dumps({"thread": shown, "messages": [], "error": None}))


def t3_opened(*, thread: str = THREAD) -> subprocess.CompletedProcess[str]:
    """``t3 thread start <project> - --json < brief``: exit 0 as soon as the thread has
    started, printing only its ids, as T3 Code 0.1.12-nightly answered on 2026-12-03 (plan
    PR 13)."""
    return completed(
        json.dumps(
            {
                "threadId": thread,
                "projectId": "1673a89e-bc06-4d0c-b8a1-8b9638ac99e0",
                "runId": f"run:thread:{thread}:ordinal:1",
            }
        )
    )


def t3_waited(
    output: JsonValue = None,
    *,
    thread: str = THREAD,
    returncode: int = 0,
    error: str | None = None,
    reply: str = "Done.",
) -> ProcessResult:
    """``t3 thread start|send … --output-schema <file> --wait --json``: the ended turn, as
    T3 Code answered on 2026-12-09; exit 1 when the run failed, 2 when the agent asked."""
    status = {0: "completed", 2: "waiting"}.get(returncode, "failed")
    payload = {
        "threadId": thread,
        "runId": f"run:thread:{thread}:ordinal:1",
        "status": status,
        "reply": reply,
        "error": error,
        "output": output,
    }
    return finished(json.dumps(payload), returncode=returncode)


def t3_refused(stderr: str = NOT_RUNNING) -> subprocess.CompletedProcess[str]:
    """A ``thread start`` or ``thread send`` that failed at once: with no T3 Code server,
    exit 1 and the message on stderr."""
    return subprocess.CompletedProcess([], 1, "", stderr)


@dataclass(frozen=True)
class Turn:
    """How the scripted agent ends a turn: ``end`` is what it passes to ``design finish``;
    ``None`` leaves the turn without it (the thread goes idle), and ``busy`` keeps the
    thread running a turn that never ends."""

    end: TurnEnd | None = None
    busy: bool = False


def turn_finished(output: Mapping[str, JsonValue]) -> Turn:
    """``etsy-listings design finish RUN --summary … [--spend …] …`` with ``output``'s keys."""

    def text(key: str) -> str | None:
        value = output.get(key)
        return value if isinstance(value, str) else None

    spend = output.get("spend")
    return Turn(
        TurnEnd(
            summary=text("summary"),
            spend=float(spend) if isinstance(spend, int | float) else None,
            photo_problem=text("photo_problem"),
        )
    )


def turn_asking(question: str = "Which of the two dogs is Maple?") -> Turn:
    return Turn(TurnEnd(asking=question))


def turn_idle() -> Turn:
    """The turn ends without ``design finish``."""
    return Turn()


def turn_busy() -> Turn:
    """A turn that never ends: the thread stays busy."""
    return Turn(busy=True)


JobAnswer = Callable[[str], Turn]
"""What the agent does for one job, given the run id, and how it ends the turn."""
ReadingAnswer = Callable[[str], tuple[str, str]]
"""How the agent reads a reading turn's reply, given the brief: the value and the note."""


@dataclass
class DesignAgent:
    """The custom-order-design skill behind a scripted ``t3``. :meth:`host` answers ``thread
    start``, ``thread send`` and ``thread show``. A turn is taken on the first ``thread
    show`` after the app recorded sending it, as the agent works once T3 has the turn; the
    thread is busy until then, and idle once every turn is taken (or busy for good after a
    :func:`turn_busy`). ``jobs`` says what each job does; ``briefs`` keeps every brief sent,
    ``sent`` each ``(command, thread)`` and ``titles`` each started thread's title.
    ``refuse`` answers ``start`` and ``send`` instead, as T3 Code does when it isn't
    running. A reading turn (ADR-0070) is answered at once with ``design reading``, as
    ``reading`` says."""

    workspace: Workspace
    jobs: Mapping[str, JobAnswer]
    briefs: list[str] = field(default_factory=list)
    sent: list[tuple[str, str]] = field(default_factory=list)
    titles: list[str] = field(default_factory=list)
    starts: list[list[str]] = field(default_factory=list)
    """Each ``thread start`` argv."""
    refuse: subprocess.CompletedProcess[str] | None = None
    clock: Callable[[], datetime] | None = None
    """When the agent finishes its turns; the real time when ``None``."""
    reading: ReadingAnswer | None = None
    thread: str = THREAD
    link: str = LINK
    _pending: list[str] = field(default_factory=list)
    _busy: bool = False
    _host: ScriptedCliHost | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock)
    """Each run's watcher thread polls ``thread show``: one of them takes each turn."""
    _taking: int = 0
    """Turns a watcher has claimed and is still taking: the thread stays busy meanwhile."""

    def host(
        self, *, managed: Mapping[tuple[str, ...], ManagedAnswer] | None = None
    ) -> ScriptedCliHost:
        """The host ``t3`` answers through; ``managed`` scripts the app's other commands."""
        self._host = ScriptedCliHost(
            installed={"t3": T3_PATH},
            runs={
                ("thread", "start"): self._start,
                ("thread", "send"): self._send,
                ("thread", "show"): self._show,
            },
            managed=dict(managed or {}),
        )
        return self._host

    def _brief(self) -> str:
        assert self._host is not None
        brief = self._host.run_calls[-1].input_text
        assert brief is not None
        return brief

    def _start(self, argv: list[str]) -> subprocess.CompletedProcess[str]:
        brief = self._brief()
        if self.refuse is not None:
            return self.refuse
        self.starts.append(argv)
        if "--title" in argv:
            self.titles.append(argv[argv.index("--title") + 1])
        self._took(brief, ("start", self.thread))
        return t3_opened(thread=self.thread)

    def _send(self, argv: list[str]) -> subprocess.CompletedProcess[str]:
        brief = self._brief()
        if self.refuse is not None:
            return self.refuse
        self._took(brief, ("send", argv[3]))
        return completed(json.dumps({"threadId": argv[3], "runId": "run:2"}))

    def _took(self, brief: str, sent: tuple[str, str]) -> None:
        self.briefs.append(brief)
        self.sent.append(sent)
        named = re.search(r"etsy-listings design reading (\d+) (\S+) ", brief)
        if named is None:
            with self._lock:
                self._pending.append(brief)
            return
        if self.reading is None:
            raise AssertionError("the agent was not scripted for a reading turn")
        value, note = self.reading(brief)
        at = self.clock() if self.clock else datetime.now(UTC)
        receipt, message = int(named.group(1)), named.group(2)
        record_reading(self.workspace, receipt, message=message, value=value, note=note, at=at)

    def _show(self, argv: list[str]) -> subprocess.CompletedProcess[str]:
        del argv
        with self._lock:
            sent = [b for b in self._pending if load_run(self.workspace, _line(b, "Run")).sent_at]
            for brief in sent:
                self._pending.remove(brief)
            self._taking += len(sent)
        try:
            for brief in sent:
                self._take(brief, _line(brief, "Run"))
        finally:
            with self._lock:
                self._taking -= len(sent)
        with self._lock:
            busy = self._busy or bool(self._pending) or self._taking > 0
        return t3_shown(thread=self.thread, link=self.link, busy=busy)

    def _take(self, brief: str, run: str) -> None:
        job = _line(brief, "Job")
        if job not in self.jobs:
            raise AssertionError(f"the agent was not scripted for a {job} run")
        turn = self.jobs[job](run)
        self._busy = self._busy or turn.busy
        if turn.end is not None:
            finish(self.workspace, run, turn.end, at=self.clock() if self.clock else None)


def _line(brief: str, name: str) -> str:
    found = re.search(rf"^{name}: (\S+)$", brief, re.MULTILINE)
    if found is None:
        raise AssertionError(f"the brief has no {name}: line:\n{brief}")
    return found.group(1)


def key_design(
    size: tuple[int, int] = (1856, 2304), key: str = "#ff00ff", art: str = "#202020"
) -> bytes:
    """A design as the generator returns it: artwork in the middle of a flat key colour,
    at the generator's 2K 4:5 size."""
    image = Image.new("RGB", size, key)
    width, height = size
    ImageDraw.Draw(image).ellipse(
        (width // 4, height // 4, width * 3 // 4, height * 3 // 4), fill=art
    )
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def nothing_saved(_run: str) -> Turn:
    """A job the test leaves alone, such as a seeded order's run."""
    return turn_finished({"summary": "Nothing saved."})


def name_t3_project(root: Path) -> None:
    """Names the T3 project design runs start their threads in, in ``settings.yaml``."""
    settings = root / "settings.yaml"
    document = (yaml.safe_load(settings.read_bytes()) if settings.exists() else None) or {}
    document.setdefault("custom_designs", {})["design_runs"] = {"t3_project": "shop-workspace"}
    settings.write_bytes(yaml.safe_dump(document).encode())


def design_run_queue(
    jobs: Callable[[Workspace], Mapping[str, JobAnswer]],
) -> Callable[[Workspace, ClientFactories], tuple[TimedJob, ...]]:
    """``create_app``'s ``timed_jobs``: the design-run queue every half second, over a ``t3``
    whose agent does each job as ``jobs(workspace)`` scripts it."""

    def timed_jobs(workspace: Workspace, _clients: ClientFactories) -> tuple[TimedJob, ...]:
        agent = DesignAgent(workspace, jobs(workspace))
        runs = DesignRuns(
            workspace,
            T3Client(agent.host()),
            delays=lambda: itertools.repeat(0.05),
            idle_grace=0,
        )
        return (TimedJob("design_runs", timedelta(seconds=0.5), runs.tick, label="Design runs"),)

    return timed_jobs
