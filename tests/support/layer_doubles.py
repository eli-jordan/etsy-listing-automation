"""The shared layer renderer, replaced by the fake worker (P6) for every test that doesn't ask
for the real one. Nothing starts until a layered listing asks, and :func:`calls` says what it
was asked."""

from __future__ import annotations

import json
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from etsy_listings.core.layers.renderer import LayerRenderer

from tests.support import fake_layer_worker

FAKE_IDENTITY = "fake-renderer-1"
INSPECTED: dict[str, Any] = {
    "ok": True,
    "issues": [],
    "needs": {"srcs": [], "fonts": []},
    "echo": True,
}
"""Sound layers needing no files; ``echo`` answers the request's layers and components as
resolved, so an edited layer file or component resolves differently."""
FILLED: dict[str, Any] = {"ok": True, "issues": [], "fill": [200, 40, 90, 255]}
DEFAULT_ANSWERS: dict[str, list[dict[str, Any]]] = {"issues": [INSPECTED], "render": [FILLED]}


def fake_renderer(folder: Path, answers: Mapping[str, Any] | None = None) -> LayerRenderer:
    folder.mkdir(parents=True, exist_ok=True)
    recorded = folder / "answers.json"
    recorded.write_text(json.dumps(dict(answers or DEFAULT_ANSWERS)))
    script = Path(fake_layer_worker.__file__)
    return LayerRenderer(
        lambda: [sys.executable, str(script), str(recorded)], identity=lambda: FAKE_IDENTITY
    )


def answer(renderer_folder: Path, op: str, *replies: dict[str, Any]) -> None:
    """Records new replies for ``op``; a running fake reads them at its next request."""
    recorded = renderer_folder / "answers.json"
    answers = json.loads(recorded.read_text())
    answers[op] = list(replies)
    recorded.write_text(json.dumps(answers))


def calls(renderer_folder: Path) -> list[str]:
    log = renderer_folder / "answers.json.calls"
    return log.read_text().split() if log.is_file() else []
