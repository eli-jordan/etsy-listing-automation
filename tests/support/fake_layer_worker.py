"""A stand-in for the Node layer renderer (P6): replays recorded answers over the same JSON-lines
protocol, so the worker client is tested without Node.

    python fake_layer_worker.py <answers.json>

``answers.json`` maps each op to a list of answers, used in turn across restarts (the calls so
far are counted in ``<answers.json>.calls``); the last answer repeats. An answer may instead be
``{"crash": "<stderr text>"}`` (exit at once) or ``{"hang": true}`` (never answer). A render
answer with ``fill`` writes that RGBA colour over the requested size to the request's ``out``;
an ``issues`` answer with ``echo`` answers the request's layers and components as its
``resolved`` nodes.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

RECORDED_VERSION = {
    "ok": True,
    "renderer": "570c6d7d516a17e601cecd4628b4fe93f558462a08b689bb8a7c9224330e0d12",
    "konva": "10.14.0",
    "canvas": "1.2.1",
}
"""The real renderer's answer to ``version``, recorded 2026-12-13."""


def _answer(answers: Path, op: str) -> dict:
    calls = answers.with_name(answers.name + ".calls")
    seen = calls.read_text().split() if calls.is_file() else []
    with calls.open("a") as log:
        log.write(op + "\n")
    replies = json.loads(answers.read_text()).get(op, [{"ok": False, "error": f"no {op}"}])
    return replies[min(seen.count(op), len(replies) - 1)]


def main(answers: Path) -> None:
    for line in sys.stdin:
        request = json.loads(line)
        answer = _answer(answers, request["op"])
        if "crash" in answer:
            sys.stderr.write(answer["crash"])
            sys.stderr.flush()
            sys.exit(3)
        if answer.get("hang"):
            time.sleep(3600)
        if answer.get("echo"):
            answer = {**answer, "resolved": request["layers"] + request["components"]}
            del answer["echo"]
        if "fill" in answer:
            size = request["size"]
            pixel = bytes(answer.pop("fill"))
            Path(request["out"]).write_bytes(pixel * (size["width"] * size["height"]))
            answer = {**answer, "out": request["out"]}
        sys.stdout.write(json.dumps(answer) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main(Path(sys.argv[1]))
