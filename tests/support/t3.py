"""The ``t3`` CLI as spike 10 saw it, for a ``ScriptedCliHost`` (plan P4, P7).

``t3 thread start <project> - … --output-schema … --wait --json < brief`` blocks
until the run ends, then exits 0 with the schema's ``output`` beside ``status``
and ``error`` in its ``--json`` object, 1 for a failed run, or 2 when the agent
stopped to ask. With no T3 Code server it fails within a second, exit 1, with
"No running T3 Code server … Start T3 Code, then retry." Every run is a thread:
its id comes back as ``threadId`` (with ``runId`` and the agent's ``reply``), and
its link only from ``t3 thread show <id> --json``, as T3 Code 0.1.12-nightly
answered on 2026-12-02 (plan PR 8b). While the run goes, ``t3 thread list --project
<project> --json`` shows it by the ``--title`` it started with, link and all (checked
2026-12-03, plan PR 30).
"""

from __future__ import annotations

import io
import json
import re
import subprocess
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image, ImageDraw
from pydantic import JsonValue

from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import ProcessResult

from tests.support.cli_host import completed, finished

T3_PATH = "C:/Users/Admin/AppData/Local/Programs/t3code/t3.exe"
THREAD = "mcp:7a1c9f2e-55b0-4d0e-9a51-6f3c2b8e4d10"
LINK = "https://app.t3.codes/threads/3ed625a1-f57d-4b56-96e0-3220ea610123/mcp%3A7a1c9f2e-55b0-4d0e-9a51-6f3c2b8e4d10"
NOT_RUNNING = "No running T3 Code server was found. Start T3 Code, then retry.\n"


def _payload(status: str, output: JsonValue, error: str | None, thread: str) -> str:
    return json.dumps(
        {
            "threadId": thread,
            "runId": f"run:thread:{thread}:ordinal:1",
            "status": status,
            "reply": "Done.",
            "error": error,
            "output": output,
        }
    )


def t3_shown(*, thread: str = THREAD, link: str = LINK) -> subprocess.CompletedProcess[str]:
    """``t3 thread show <id> --json``: the thread, with the link the seller opens."""
    shown = {"threadId": thread, "link": link, "status": "completed", "runtimeMode": "full-access"}
    return completed(json.dumps({"thread": shown, "messages": [], "error": None}))


def t3_listed(*titles: str, thread: str = THREAD, link: str = LINK) -> str:
    """``t3 thread list --project <p> --json``'s stdout: a JSON array, newest first, of the
    project's threads, here one per title (each the same ``thread``)."""
    return json.dumps(
        [
            {
                "threadId": thread,
                "projectId": "1673a89e-bc06-4d0c-b8a1-8b9638ac99e0",
                "title": title,
                "link": link,
                "createdBy": "mcp",
                "creationSource": "mcp",
                "status": "running",
            }
            for title in reversed(titles)
        ]
    )


def started_title(argv: list[str]) -> str | None:
    """The ``--title`` a ``thread start`` argv names."""
    return argv[argv.index("--title") + 1] if "--title" in argv else None


def t3_completed(output: JsonValue, *, thread: str = THREAD) -> ProcessResult:
    return finished(_payload("completed", output, None, thread))


def t3_failed(error: str, *, thread: str = THREAD) -> ProcessResult:
    return finished(_payload("failed", None, error, thread), returncode=1)


def t3_asking(*, thread: str = THREAD) -> ProcessResult:
    return finished(_payload("waiting", None, None, thread), returncode=2)


T3_NOT_RUNNING = finished(stderr=NOT_RUNNING, returncode=1)


def t3_opened(*, thread: str = THREAD) -> subprocess.CompletedProcess[str]:
    """``t3 thread start <project> - --json < brief`` without ``--wait``: exit 0 as soon as the
    thread has started, printing only its ids, as T3 Code 0.1.12-nightly answered on
    2026-12-03 (plan PR 13)."""
    return completed(
        json.dumps(
            {
                "threadId": thread,
                "projectId": "1673a89e-bc06-4d0c-b8a1-8b9638ac99e0",
                "runId": f"run:thread:{thread}:ordinal:1",
            }
        )
    )


def t3_refused(stderr: str = NOT_RUNNING) -> subprocess.CompletedProcess[str]:
    """A ``thread start`` without ``--wait`` that failed at once: with no T3 Code server,
    exit 1 and the message on stderr."""
    return subprocess.CompletedProcess([], 1, "", stderr)


JobAnswer = Callable[[str], ProcessResult]
"""What the agent does for one job, given the run id, and how ``t3`` answers."""


@dataclass
class DesignAgent:
    """A ``managed`` answer for ``("thread", "start")`` that reads the brief as the
    custom-order-design skill does: the job and run id from its ``Job:`` and ``Run:``
    lines. ``jobs`` says what each job does while it runs; ``briefs`` keeps every brief.
    :meth:`listed` answers ``("thread", "list")`` with every thread started so far, from
    the moment it starts, as T3 Code does."""

    jobs: Mapping[str, JobAnswer]
    briefs: list[str] = field(default_factory=list)
    titles: list[str] = field(default_factory=list)

    def listed(self, argv: list[str]) -> subprocess.CompletedProcess[str]:
        del argv
        return completed(t3_listed(*self.titles))

    def __call__(
        self,
        argv: list[str],
        *,
        cwd: Path,
        input_text: str,
        deadline: Deadline,
        cancel_event: threading.Event | None,
    ) -> ProcessResult:
        del cwd, deadline, cancel_event
        self.briefs.append(input_text)
        title = started_title(argv)
        if title is not None:
            self.titles.append(title)
        job = _line(input_text, "Job")
        if job not in self.jobs:
            raise AssertionError(f"the agent was not scripted for a {job} run")
        return self.jobs[job](_line(input_text, "Run"))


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
