"""Reading a ``text/event-stream`` body the server's SSE routes wrote."""

from __future__ import annotations

import json
from typing import Any


def parse_sse(raw: str) -> list[dict[str, Any]]:
    """One dict per frame: ``id`` and ``event`` as their lines give them, ``data``
    decoded as JSON. Frames are blank-line-separated, per the SSE wire format."""
    frames = []
    for block in raw.strip("\n").split("\n\n"):
        if not block.strip():
            continue
        frame: dict[str, Any] = {}
        for line in block.splitlines():
            key, _, value = line.partition(": ")
            frame[key] = json.loads(value) if key == "data" else value
        frames.append(frame)
    return frames


def frame_ids(frames: list[dict[str, Any]]) -> list[int]:
    return [int(frame["id"]) for frame in frames]
