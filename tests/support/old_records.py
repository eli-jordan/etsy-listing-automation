"""Order logs and follow-ups as the app wrote them before the conversation had its own record
(ADR-0069): message and reading lines in ``events.jsonl``, and schema-1 follow-ups holding the
replies' and messages' words. Written as raw JSON, as the old app wrote them."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from etsy_listings.core.workspace.workspace import Workspace


def line(event_id: str, at: datetime, kind: str, **payload: Any) -> dict[str, Any]:
    return {"id": event_id, "at": at.isoformat(), "kind": kind, "payload": payload}


def write_log(workspace: Workspace, receipt: int, *lines: dict[str, Any]) -> None:
    """``orders/<receipt>/events.jsonl`` holding ``lines``."""
    folder = workspace.order_dir(receipt)
    folder.mkdir(parents=True, exist_ok=True)
    data = b"".join(json.dumps(item).encode() + b"\n" for item in lines)
    workspace.order_events_file(receipt).write_bytes(data)


def follow_up(receipt: int, ordered_at: datetime, **fields: Any) -> dict[str, Any]:
    """A schema-1 follow-up: ``custom``, messages with their ``text``, replies with theirs."""
    return {
        "schema": 1,
        "receipt": receipt,
        "ordered_at": ordered_at.isoformat(),
        "buyer_first_name": "Sam",
        "custom": False,
        **fields,
    }


def sent(at: datetime, *, text: str | None = None, message_id: str | None = None) -> dict[str, Any]:
    return {"sent_at": at.isoformat(), "message_id": message_id, "text": text, "skipped": None}


def reply(message_id: str, text: str, at: datetime, **fields: Any) -> dict[str, Any]:
    return {"message_id": message_id, "text": text, "at": at.isoformat(), **fields}


def write_follow_up(workspace: Workspace, raw: dict[str, Any]) -> None:
    path = workspace.follow_up_file(raw["receipt"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(json.dumps(raw, indent=2).encode() + b"\n")
