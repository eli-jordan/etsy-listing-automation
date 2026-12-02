"""The ``t3`` CLI as spike 10 saw it, for a ``ScriptedCliHost`` (plan P4, P7).

``t3 thread start <project> - … --output-schema … --wait --json < brief`` blocks
until the run ends, then exits 0 with the schema's ``output`` beside ``status``
and ``error`` in its ``--json`` object, 1 for a failed run, or 2 when the agent
stopped to ask. With no T3 Code server it fails within a second, exit 1, with
"No running T3 Code server … Start T3 Code, then retry." Every run is a thread,
so its id and link come back too.
"""

from __future__ import annotations

import json

from pydantic import JsonValue

from etsy_listings.core.ai.process import ProcessResult

from tests.support.cli_host import finished

T3_PATH = "C:/Users/Admin/AppData/Local/Programs/t3code/t3.exe"
THREAD = "7a1c9f2e-55b0-4d0e-9a51-6f3c2b8e4d10"
NOT_RUNNING = "No running T3 Code server was found. Start T3 Code, then retry.\n"


def _payload(status: str, output: JsonValue, error: str | None, thread: str) -> str:
    return json.dumps(
        {
            "threadId": thread,
            "link": f"t3code://threads/{thread}",
            "status": status,
            "output": output,
            "error": error,
        }
    )


def t3_completed(output: JsonValue, *, thread: str = THREAD) -> ProcessResult:
    return finished(_payload("completed", output, None, thread))


def t3_failed(error: str, *, thread: str = THREAD) -> ProcessResult:
    return finished(_payload("failed", None, error, thread), returncode=1)


def t3_asking(*, thread: str = THREAD) -> ProcessResult:
    return finished(_payload("waiting", None, None, thread), returncode=2)


T3_NOT_RUNNING = finished(stderr=NOT_RUNNING, returncode=1)
