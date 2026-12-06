"""The questions the order's jobs, page and panel ask of its event log."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from pydantic import JsonValue

from etsy_listings.core.conversations import Conversation, Sent
from etsy_listings.core.orders import Event
from etsy_listings.core.orders.log import OrderLog

AT = datetime(2026, 12, 2, 14, 0, tzinfo=UTC)


def _event(kind: str, n: int = 0, **payload: JsonValue) -> Event:
    return Event.model_validate(
        {"id": f"{kind}-{n}", "at": AT + timedelta(minutes=n), "kind": kind, "payload": payload}
    )


def _sent(kind: str, minutes: float) -> Sent:
    at = AT + timedelta(minutes=minutes)
    return Sent.model_validate(
        {"at": AT, "recorded_at": at, "kind": kind, "message_id": "s1", "how": "extension"}
    )


def test_a_draft_is_pending_until_its_kind_is_sent_or_the_order_moves_on() -> None:
    drafted = _event("app", 0, title="Reminder drafted", detail="x", drafted="reminder", text="Hi")
    log = OrderLog([drafted])

    assert log.pending_draft("silent", Conversation()) is not None
    assert log.pending_draft("question", Conversation()) is None
    assert log.pending_draft("silent", Conversation([_sent("reminder", 1)])) is None


def test_a_send_recorded_before_the_draft_leaves_it_pending() -> None:
    """Etsy's shown send time may be rounded, so the app's own recording time decides."""
    drafted = _event("app", 5, title="Reminder drafted", detail="x", drafted="reminder", text="Hi")
    earlier = Conversation([_sent("reminder", 1)])
    other_kind = Conversation([_sent("proof", 9)])

    assert OrderLog([drafted]).pending_draft("silent", earlier) is not None
    assert OrderLog([drafted]).pending_draft("silent", other_kind) is not None


def test_a_saved_attachment_is_known_by_its_message_and_url() -> None:
    saved = _event(
        "app",
        1,
        note="Saved.",
        message="m5",
        attachment="https://i/1.jpg",
        photo="photo/message-1.jpg",
    )

    assert OrderLog([saved]).saved_attachments() == {("m5", "https://i/1.jpg")}


def test_the_last_move_to_a_status_is_found() -> None:
    first = _event("status", 0, to="shipped", trigger="shipment")
    again = _event("status", 5, to="shipped", trigger="shipment")

    assert OrderLog([first, again]).last_moved_to("shipped") == again.at
    assert OrderLog([first]).last_moved_to("closed") is None


def test_a_warning_is_known_by_its_title() -> None:
    log = OrderLog([_event("warning", 0, title="Etsy refused tracking")])

    assert log.warned("Etsy refused tracking")
    assert not log.warned("Something else")
