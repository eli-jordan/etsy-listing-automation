"""The questions the order's jobs, page and panel ask of its event log."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from pydantic import JsonValue

from etsy_listings.core.orders import Event
from etsy_listings.core.orders.log import OrderLog, Reading

AT = datetime(2026, 12, 2, 14, 0, tzinfo=UTC)


def _event(kind: str, n: int = 0, **payload: JsonValue) -> Event:
    return Event.model_validate(
        {"id": f"{kind}-{n}", "at": AT + timedelta(minutes=n), "kind": kind, "payload": payload}
    )


ASKED = _event("buyer_message", 0, message_id="m1", text="Greener eyes?")
READ = _event("app", 1, classified=["m1"], classification="changes", action="Edits it")


def test_the_messages_on_the_order_are_known_by_their_etsy_ids() -> None:
    log = OrderLog(
        [
            ASKED,
            _event("seller_message", 1, message_id="s1", text="Hi"),
            _event("buyer_message", 2, text="At checkout"),
        ]
    )

    assert log.known_message_ids() == {"m1", "s1"}


def test_a_message_reads_as_the_seller_s_last_rerun_else_the_classify_run() -> None:
    rerun = _event("app", 2, reclassified=ASKED.id, classification="question", note="Re-run.")
    message = OrderLog([ASKED]).latest_buyer_message()
    assert message is not None

    assert OrderLog([ASKED, READ]).reading(message) == Reading(
        "changes", "Edits it", by_seller=False
    )
    assert OrderLog([ASKED, READ, rerun]).reading(message) == Reading(
        "question", None, by_seller=True
    )


def test_the_change_notes_are_what_the_reading_kept_else_the_buyer_s_words() -> None:
    kept = _event("app", 1, classified=["m1"], classification="changes", change_notes="Greener")

    assert OrderLog([ASKED, kept]).change_notes() == "Greener"
    assert OrderLog([ASKED, READ]).change_notes() == "Greener eyes?"
    approved = _event("app", 2, classified=["m1"], classification="approval", action="Prints")
    assert OrderLog([ASKED, READ, approved]).change_notes() == ""


def test_a_draft_is_pending_until_its_kind_is_sent_or_the_order_moves_on() -> None:
    drafted = _event("app", 0, title="Reminder drafted", detail="x", drafted="reminder", text="Hi")
    sent = _event("seller_message", 1, message_id="s1", text="Hi", message="reminder")

    assert OrderLog([drafted]).pending_draft("silent") is not None
    assert OrderLog([drafted]).pending_draft("question") is None
    assert OrderLog([drafted, sent]).pending_draft("silent") is None


def test_an_attachment_is_missing_until_it_is_saved() -> None:
    sent = _event(
        "buyer_message",
        0,
        message_id="m5",
        text="",
        attachments=["https://i/1.jpg", "https://i/2.jpg"],
    )
    saved = _event(
        "app",
        1,
        note="Saved.",
        message="m5",
        attachment="https://i/1.jpg",
        photo="photo/message-1.jpg",
    )

    assert OrderLog([sent, saved]).missing_attachments() == [("m5", "https://i/2.jpg")]
    assert OrderLog([sent, saved]).saved_attachments() == {("m5", "https://i/1.jpg")}


def test_the_last_move_to_a_status_is_found() -> None:
    first = _event("status", 0, to="shipped", trigger="shipment")
    again = _event("status", 5, to="shipped", trigger="shipment")

    assert OrderLog([first, again]).last_moved_to("shipped") == again.at
    assert OrderLog([first]).last_moved_to("closed") is None


def test_a_warning_is_known_by_its_title() -> None:
    log = OrderLog([_event("warning", 0, title="Etsy refused tracking")])

    assert log.warned("Etsy refused tracking")
    assert not log.warned("Something else")


def test_who_spoke_last() -> None:
    reply = _event("seller_message", 2, message_id="s1", text="Thanks")

    assert OrderLog([ASKED, READ]).buyer_spoke_last()
    assert not OrderLog([ASKED, READ, reply]).buyer_spoke_last()
