"""How an order's log reads on the order page's timeline (interactions, *Timeline*). The
expected words are the ones the order page showed when it read the log itself."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from pydantic import JsonValue

from etsy_listings.core.orders import Event, Order, Variant
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.timeline import BuyerReading, EntryPhoto, TimelineEntry, timeline

AT = datetime(2026, 12, 2, 14, 0, tzinfo=UTC)
RUN = "4271093384-1"


def _order(**fields: object) -> Order:
    values: dict[str, object] = {
        "receipt": 4271093384,
        "listing": "western-pet-portrait-tee",
        "ordered_at": AT - timedelta(days=1),
        "buyer_first_name": "Hannah",
        "variant": Variant(colour="Ivory", size="L"),
    }
    return Order.model_validate(values | fields)


def _event(kind: str, n: int = 0, **payload: JsonValue) -> Event:
    return Event.model_validate(
        {"id": f"{kind}-{n}", "at": AT + timedelta(minutes=n), "kind": kind, "payload": payload}
    )


def _entries(*events: Event, order: Order | None = None) -> list[TimelineEntry]:
    return timeline(order or _order(), OrderLog(events))


def _shown(*events: Event, order: Order | None = None) -> list[TimelineEntry]:
    return [e for e in _entries(*events, order=order) if not e.hidden]


PLACED = _event("order", 0, title="Order placed", colour="Ivory", size="L", photos=1)
CHECKOUT = _event("buyer_message", 1, text="Can his ears stay floppy?", at_checkout=True)
RAN = _event(
    "agent_run",
    2,
    run=RUN,
    job="generate",
    outcome="finished",
    link="https://t3.example/thread/abc",
    summary="Two versions; one regenerated for stray text.",
    spend=0.11,
    versions=["v1", "v2"],
)
THANKS = _event("seller_message", 3, text="Thanks Hannah!")


def test_messages_and_the_app_s_steps_read_as_the_page_shows_them() -> None:
    shown = [
        (e.who, e.icon, e.message, e.title, e.detail, e.at_checkout, e.versions, e.link)
        for e in _shown(PLACED, CHECKOUT, RAN, THANKS)
    ]

    assert shown == [
        ("Etsy", "etsy", None, "Order placed", "Ivory · L · 1 photo", False, [], None),
        ("Hannah", "buyer", "Can his ears stay floppy?", None, None, True, [], None),
        (
            "App",
            "app",
            None,
            "Design agent run · 2 versions",
            "Two versions; one regenerated for stray text. · $0.11",
            False,
            ["v1", "v2"],
            "https://t3.example/thread/abc",
        ),
        ("You", "seller", "Thanks Hannah!", None, None, False, [], None),
    ]


def test_a_buyer_without_a_first_name_is_the_buyer() -> None:
    [entry] = _shown(CHECKOUT, order=_order(buyer_first_name=None))

    assert entry.who == "The buyer"


def test_status_changes_silent_changes_and_readings_are_hidden() -> None:
    events = (
        _event("status", 0, to="paid", trigger="intake"),
        _event("changed", 1, what="mockup"),
        _event("changed", 2, what="run", run=RUN),
        _event("app", 3, classified=["m1"], classification="approval", action="Approved"),
    )

    assert [e.hidden for e in _entries(*events)] == [True, True, True, True]


def test_a_finished_run_s_progress_lines_fold_into_its_summary() -> None:
    step = _event("app", 1, run=RUN, step="Checking likeness")

    assert [e.title for e in _shown(step)] == ["Checking likeness"]
    assert [e.title for e in _shown(step, RAN)] == ["Design agent run · 2 versions"]


def test_a_session_keeps_its_progress_lines() -> None:
    session = _event("agent_run", 0, run=RUN, job="edit", outcome="interactive", thread="t")
    step = _event("app", 1, run=RUN, step="Saved version v3.", version="v3")

    assert [(e.title, e.versions) for e in _shown(session, step)] == [
        ("Design session opened in T3 Code", []),
        ("Saved version v3.", ["v3"]),
    ]


def test_each_run_outcome_has_its_title() -> None:
    def title(**payload: JsonValue) -> str | None:
        return _shown(_event("agent_run", 0, run=RUN, **payload))[0].title

    assert title(job="edit", outcome="asking") == "Design agent run stopped to ask a question"
    assert title(job="classify", outcome="completed") == "Design agent read the buyer's message"
    assert title(job="classify", outcome="failed") == (
        "Design agent couldn't read the buyer's message"
    )
    assert title(job="edit", outcome="timed_out") == "Design agent run failed"
    assert title(job="edit", outcome="completed", versions=["v3"]) == "Design agent run · 1 version"
    assert title(job="session", outcome="completed", versions=["v4", "v5"]) == (
        "Design session in T3 Code · 2 versions"
    )


def test_a_failed_run_says_its_error() -> None:
    failed = _event("agent_run", 0, run=RUN, job="edit", outcome="failed", error="It stopped.")

    assert _shown(failed)[0].detail == "It stopped."


def test_a_buyer_message_shows_how_it_reads_now() -> None:
    reply = _event("buyer_message", 0, message_id="13021991552", text="Could his collar be red?")
    read = _event(
        "app",
        1,
        classified=["13021991552"],
        classification="changes",
        summary="Wants a red collar.",
        action="Revision 1 of 2 free: the design agent edits it",
    )
    rerun = _event("app", 2, reclassified=reply.id, classification="question", note="Re-run.")

    [message] = _shown(reply, read)
    assert message.reading == BuyerReading(
        classification="changes", action="Revision 1 of 2 free: the design agent edits it"
    )
    [message, note] = _shown(reply, read, rerun)
    assert message.reading == BuyerReading(classification="question", action=None)
    assert note.title == "Re-run."


def test_a_message_read_before_readings_had_their_own_line_reads_as_it_recorded() -> None:
    reply = _event("buyer_message", 0, text="Greener?", classification="changes", action="Edited")

    assert _shown(reply)[0].reading == BuyerReading(classification="changes", action="Edited")


def test_an_unread_message_has_no_reading() -> None:
    assert _shown(_event("buyer_message", 0, message_id="m1", text="Hi"))[0].reading is None


def test_the_photo_the_buyer_sent_shows_with_the_one_it_replaced() -> None:
    sent = _event(
        "app",
        0,
        note="The buyer sent a new photo in Etsy Messages; the photo check runs again.",
        photo="photo/message-1.jpg",
        replaced="photo/1.jpg",
    )

    [entry] = _shown(sent)
    assert entry.title == "The buyer sent a new photo in Etsy Messages; the photo check runs again."
    assert entry.photos == [
        EntryPhoto(path="photo/message-1.jpg", alt="The photo the buyer sent"),
        EntryPhoto(path="photo/1.jpg", alt="The photo it replaced"),
    ]


def test_a_sent_proof_shows_its_design() -> None:
    proof = _event(
        "seller_message", 0, text="Here is your proof", message="proof", proof=1, versions=["v1"]
    )

    assert _shown(proof)[0].versions == ["v1"]


def test_warnings_drafts_and_notes_show_their_title_and_detail() -> None:
    events = (
        _event("warning", 0, title="T3 Code isn't running", detail="Nothing was generated."),
        _event(
            "app", 1, title="Reminder drafted", detail="Send it.", drafted="reminder", text="Hi"
        ),
        _event("app", 2, note="Closed: no delivery was reported."),
        _event("app", 3, title="Print file ready", detail="Upscaled"),
    )

    assert [(e.icon, e.title, e.detail) for e in _shown(*events)] == [
        ("warning", "T3 Code isn't running", "Nothing was generated."),
        ("app", "Reminder drafted", "Send it."),
        ("app", "Closed: no delivery was reported.", None),
        ("app", "Print file ready", "Upscaled"),
    ]


def test_an_unreadable_line_shows_what_it_says() -> None:
    odd = _event("agent_run", 0, title="Something", run=RUN)

    assert _shown(odd)[0].title == "Something"


def test_an_order_cleared_by_retention_shows_no_pictures() -> None:
    sent = _event("app", 1, note="Sent.", photo="photo/message-1.jpg")
    cleared = _order(buyer_data_deleted_at=AT)

    assert [(e.versions, e.photos) for e in _shown(RAN, sent, order=cleared)] == [
        ([], []),
        ([], []),
    ]
