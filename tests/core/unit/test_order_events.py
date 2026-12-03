"""Every ``events.jsonl`` line the stack has written reads as its typed variant (ADR-0063: the
log is append-only, so old lines are never rewritten). The shapes are the ones the test
fixtures and seeders write, which include those earlier versions left."""

from __future__ import annotations

import ast
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import JsonValue

from etsy_listings.core.orders import Event, EventBody
from etsy_listings.core.orders.events import (
    AgentRunStep,
    AppNote,
    AttachmentSaved,
    BuyerMessage,
    Changed,
    Drafted,
    OrderPlaced,
    ReplyRead,
    ReplyReclassified,
    RunProgress,
    SellerMessage,
    StatusChanged,
    Unreadable,
    Warned,
)

AT = datetime(2026, 12, 2, 9, 41, tzinfo=UTC)
SRC = Path(__file__).resolve().parents[3] / "src" / "etsy_listings"

OLD_LINES: list[tuple[str, dict[str, JsonValue], type[EventBody]]] = [
    ("order", {"title": "Order placed", "colour": "Ivory", "size": "L", "photos": 1}, OrderPlaced),
    (
        "order",
        {"title": "Order placed", "colour": "Ivory", "size": "L", "photos": 2, "answers": {}},
        OrderPlaced,
    ),
    ("buyer_message", {"text": "He's called Biscuit!", "at_checkout": True}, BuyerMessage),
    ("buyer_message", {"message_id": "m4", "text": "Greener eyes?"}, BuyerMessage),
    ("buyer_message", {"etsy_message_id": "m1", "text": "Love it!"}, BuyerMessage),
    (
        "buyer_message",
        {"text": "Greener eyes?", "classification": "changes", "action": "Revision 0 edited"},
        BuyerMessage,
    ),
    (
        "buyer_message",
        {"message_id": "m5", "text": "", "attachments": ["https://i/1.jpg"]},
        BuyerMessage,
    ),
    ("seller_message", {"text": "Here is your proof. Does it look right?"}, SellerMessage),
    (
        "seller_message",
        {"message_id": "1", "text": "Proof", "message": "proof", "proof": 1, "versions": ["v1"]},
        SellerMessage,
    ),
    (
        "agent_run",
        {
            "run": "4271093384-2",
            "job": "generate",
            "outcome": "completed",
            "link": "https://t3.example/thread/4271093384",
            "summary": "2 saved, checks run on each",
            "spend": 0.06,
            "versions": ["v1", "v2"],
        },
        AgentRunStep,
    ),
    (
        "agent_run",
        {"run": "1-3", "job": "edit", "outcome": "interactive", "thread": "t"},
        AgentRunStep,
    ),
    ("warning", {"title": "T3 Code isn't running", "detail": "Nothing was generated."}, Warned),
    ("warning", {"title": "Answers", "unmatched": ["Main photo: photo/1.jpg"]}, Warned),
    ("warning", {"title": "Items", "items": [{"listing": "x", "transaction": 5}]}, Warned),
    ("status", {"from": None, "to": "paid", "trigger": "intake"}, StatusChanged),
    ("status", {"to": "paid", "trigger": "test"}, StatusChanged),
    ("status", {"to": "on_hold_in_printify"}, StatusChanged),
    (
        "status",
        {
            "from": "proof_sent",
            "to": "silent",
            "trigger": "deadline_passed",
            "deadline": "reminder",
        },
        StatusChanged,
    ),
    ("changed", {"what": "mockup"}, Changed),
    ("changed", {"what": "run", "run": "4271093384-2"}, Changed),
    ("app", {"title": "Photo checked and cropped to the pet"}, AppNote),
    ("app", {"title": "Print file ready", "detail": "Upscaled, background removed"}, AppNote),
    ("app", {"note": "Closed: no delivery was reported."}, AppNote),
    ("app", {"run": "1-2", "note": "Saved.", "problems": ["Too small."]}, AppNote),
    ("app", {"note": "Printed anyway.", "override": True, "problems": ["Too small."]}, AppNote),
    ("app", {"run": "1-2", "step": "Checking likeness"}, RunProgress),
    ("app", {"run": "1-2", "step": "Saved version v1.", "version": "v1"}, RunProgress),
    (
        "app",
        {"title": "Reminder drafted", "detail": "No reply.", "drafted": "reminder", "text": None},
        Drafted,
    ),
    (
        "app",
        {"classified": ["m4"], "classification": "changes", "change_notes": "Greener"},
        ReplyRead,
    ),
    (
        "app",
        {"classified": ["130219"], "classification": "note", "summary": None, "action": "Logged"},
        ReplyRead,
    ),
    (
        "app",
        {"reclassified": "ask", "classification": "question", "note": "Re-run as Question."},
        ReplyReclassified,
    ),
    (
        "app",
        {
            "reclassified": "e1",
            "classification": "changes",
            "previous": None,
            "note": "x",
            "change_notes": "y",
        },
        ReplyReclassified,
    ),
    (
        "app",
        {
            "note": "The buyer sent a photo.",
            "message": "m5",
            "attachment": "https://i/1.jpg",
            "photo": "photo/message-1.jpg",
        },
        AttachmentSaved,
    ),
    (
        "app",
        {
            "note": "The buyer sent a new photo.",
            "photo": "photo/message-1.jpg",
            "replaced": "photo/1.jpg",
        },
        AttachmentSaved,
    ),
]


@pytest.mark.parametrize(("kind", "payload", "variant"), OLD_LINES)
def test_an_old_line_reads_as_its_variant_and_keeps_every_key(
    kind: str, payload: dict[str, JsonValue], variant: type[EventBody]
) -> None:
    line = Event.model_validate_json(
        Event.model_validate(
            {"id": "e", "at": AT.isoformat(), "kind": kind, "payload": payload}
        ).model_dump_json()
    )

    assert type(line.body) is variant
    assert line.body.payload() == payload


def test_a_line_no_variant_reads_is_kept_and_asked_nothing() -> None:
    line = Event(id="e", at=AT, kind="agent_run", payload={"run": "1-2"})

    assert isinstance(line.body, Unreadable)
    assert line.body.payload() == {"run": "1-2"}


def test_a_status_line_keeps_from_as_written() -> None:
    body = StatusChanged.model_validate({"from": "paid", "to": "photo_check", "trigger": "x"})

    assert body.from_status == "paid"
    assert body.payload() == {"from": "paid", "to": "photo_check", "trigger": "x"}


def test_a_written_line_holds_only_what_its_writer_set() -> None:
    body = AgentRunStep(run="1-2", job="edit", outcome="completed", versions=["v3"])

    assert body.payload() == {
        "run": "1-2",
        "job": "edit",
        "outcome": "completed",
        "versions": ["v3"],
    }


def _untyped_writes(path: Path) -> list[int]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    return [
        node.lineno
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and getattr(node.func, "id", None) == "new_event"
        and node.args
        and isinstance(node.args[0], ast.Constant)
    ]


def test_the_app_writes_every_event_as_its_typed_variant() -> None:
    untyped = {
        str(path.relative_to(SRC)): lines
        for path in SRC.rglob("*.py")
        if (lines := _untyped_writes(path))
    }

    assert untyped == {}
