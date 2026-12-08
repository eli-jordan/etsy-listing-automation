"""Order logs and follow-ups as the app wrote them before the conversation had its own record
(ADR-0069): message and reading lines in ``events.jsonl``, and schema-1 follow-ups holding the
replies' and messages' words. Then the records as they were before one order record per receipt
(ADR-0070): a schema-1 ``order.json`` for a custom order alone and a schema-2 follow-up in
``follow-ups/``. Written as raw JSON, as the old app wrote them."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from etsy_listings.core.application.conversation_migration import follow_up_file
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
    path = follow_up_file(workspace, raw["receipt"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(json.dumps(raw, indent=2).encode() + b"\n")


def custom_order(receipt: int, ordered_at: datetime, **fields: Any) -> dict[str, Any]:
    """A schema-1 ``order.json``: a custom order alone, every field as the old app dumped it."""
    return {
        "schema": 1,
        "receipt": receipt,
        "listing": "western-pet-portrait-tee",
        "ordered_at": ordered_at.isoformat(),
        "buyer_first_name": "Lena",
        "variant": {"colour": "Ivory", "size": "M"},
        "quantity": 1,
        "ship_by": None,
        "answers": {"photo": "photo/1.jpg"},
        "status": "paid",
        "versions": [],
        "current_version": None,
        "mockup": None,
        "revisions_used": 0,
        "proofs_sent": [],
        "photo_problem": None,
        "printify_order_id": None,
        "printify_order_label": None,
        "printify_create_started": None,
        "printify_cancel_needed": False,
        "tracking": [],
        "deadlines": None,
        "blocked_reason": None,
        "buyer_data_deleted_at": None,
        **fields,
    }


def write_order(workspace: Workspace, raw: dict[str, Any]) -> None:
    path = workspace.order_file(raw["receipt"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(json.dumps(raw, indent=2).encode() + b"\n")


def follow_up_v2(receipt: int, ordered_at: datetime, **fields: Any) -> dict[str, Any]:
    """A schema-2 follow-up, as ``follow-ups/<receipt>.json`` held it after ADR-0069."""
    return {
        "schema": 2,
        "receipt": receipt,
        "ordered_at": ordered_at.isoformat(),
        "buyer_first_name": "Sam",
        "buyer_user_id": None,
        "items": [],
        "ship_by": None,
        "conversation_id": None,
        "shipped_at": None,
        "printify_approval_url": None,
        "parcels": [],
        "delivered_at": None,
        "cancelled_at": None,
        "messages": {},
        "replies": [],
        "review": None,
        "review_request_queued_at": None,
        "thread": None,
        "handled_at": None,
        **fields,
    }
