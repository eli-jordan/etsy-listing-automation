"""`ConversationStore`: one append-only ``conversations/<receipt>.jsonl`` per receipt (ADR-0069):
each Etsy message once by its id, each send the app recorded, each reading in either vocabulary,
a hand-marked send linked to the message the extension later reads, and the retention job's
redaction."""

from __future__ import annotations

import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.conversations import (
    ConversationStore,
    CustomRead,
    FollowUpRead,
    Message,
    Redacted,
    Sent,
)
from etsy_listings.core.workspace.workspace import Workspace

AT = datetime(2026, 12, 4, 10, 0, tzinfo=UTC)
RECEIPT = 4271093384


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> ConversationStore:
    return ConversationStore(workspace)


def _message(message_id: str, text: str, sender: str = "buyer", minutes: int = 0) -> Message:
    at = AT + timedelta(minutes=minutes)
    return Message.model_validate(
        {"message_id": message_id, "sender": sender, "text": text, "at": at, "recorded_at": at}
    )


def _marked(kind: str, text: str) -> Sent:
    return Sent.model_validate(
        {"at": AT, "recorded_at": AT, "kind": kind, "text": text, "how": "marked"}
    )


def test_a_receipt_with_no_conversation_reads_as_empty(store: ConversationStore) -> None:
    assert store.load(RECEIPT).entries == ()


def test_entries_round_trip_oldest_first_as_one_json_line_each(
    store: ConversationStore, workspace: Workspace
) -> None:
    read = CustomRead(
        at=AT, recorded_at=AT, messages=["m1"], by="ai", value="changes", change_notes="Greener"
    )
    store.append(RECEIPT, _message("m1", "Greener eyes?"), read)

    loaded = store.load(RECEIPT)

    assert [type(e) for e in loaded.entries] == [Message, CustomRead]
    assert loaded.custom_reading("m1") == read
    data = workspace.conversation_file(RECEIPT).read_bytes()
    assert data.count(b"\n") == 2
    assert b"\r" not in data
    assert b'"schema":1' in data


def test_each_etsy_message_is_recorded_once_by_its_id(store: ConversationStore) -> None:
    first = store.append(RECEIPT, _message("m1", "Hi"), _message("m2", "Again"))
    again = store.append(RECEIPT, _message("m1", "Hi, edited on Etsy"), _message("m3", "New"))

    assert [e.message_id for e in first if isinstance(e, Message)] == ["m1", "m2"]
    assert [e.message_id for e in again if isinstance(e, Message)] == ["m3"]
    assert [m.text for m in store.load(RECEIPT).messages()] == ["Hi", "Again", "New"]


def test_a_message_the_extension_reported_sending_is_not_recorded_again(
    store: ConversationStore,
) -> None:
    send = Sent(at=AT, recorded_at=AT, kind="proof", message_id="s1", how="extension")
    store.append(RECEIPT, send)

    assert store.append(RECEIPT, _message("s1", "Here's your proof", sender="seller")) == []
    assert store.append(RECEIPT, send.model_copy(update={"id": "other"})) == []


def test_a_hand_marked_send_is_linked_to_the_message_read_later(
    store: ConversationStore,
) -> None:
    marked = _marked("delivered", "Hi Sam, did your tee arrive safely?")
    store.append(RECEIPT, marked)

    store.append(RECEIPT, _message("s9", "Hi Sam, did your tee arrive safely? :)", "seller", 3))

    conversation = store.load(RECEIPT)
    [message] = conversation.messages()
    assert message.sent == marked.id
    assert conversation.send_of(message) == marked
    assert conversation.unmatched_sends() == []


def test_a_seller_message_unlike_the_marked_send_stays_its_own(store: ConversationStore) -> None:
    marked = _marked("delivered", "Hi Sam, did your tee arrive safely?")
    store.append(RECEIPT, marked, _message("s9", "Thanks for the photo!", "seller", 3))

    conversation = store.load(RECEIPT)
    assert conversation.messages()[0].sent is None
    assert conversation.unmatched_sends() == [marked]


def test_the_latest_reading_of_each_vocabulary_is_how_the_message_reads(
    store: ConversationStore,
) -> None:
    ai = CustomRead(at=AT, recorded_at=AT, messages=["m1", "m2"], by="ai", value="changes")
    seller = CustomRead(at=AT, recorded_at=AT, messages=["m2"], by="seller", value="question")
    happy = FollowUpRead(at=AT, recorded_at=AT, messages=["m2"], by="ai", value="happy")
    store.append(RECEIPT, _message("m1", "a"), _message("m2", "b"), ai, seller, happy)

    conversation = store.load(RECEIPT)

    assert conversation.custom_reading("m1") == ai
    assert conversation.custom_reading("m2") == seller
    assert conversation.follow_up_reading("m2") == happy
    assert conversation.follow_up_reading("m1") is None


def test_who_spoke_last(store: ConversationStore) -> None:
    store.append(RECEIPT, _message("m1", "Greener?"))
    assert store.load(RECEIPT).buyer_spoke_last()

    store.append(RECEIPT, _message("s1", "Sure", "seller", 1))
    assert not store.load(RECEIPT).buyer_spoke_last()


def test_redaction_empties_every_word_and_keeps_who_wrote_when(store: ConversationStore) -> None:
    read = CustomRead(
        at=AT, recorded_at=AT, messages=["m1"], by="ai", value="changes", change_notes="Red collar"
    )
    store.append(RECEIPT, _message("m1", "Red collar?"), _marked("shipped", "On its way"), read)

    assert store.redact(RECEIPT, at=AT + timedelta(days=90))
    assert not store.redact(RECEIPT, at=AT + timedelta(days=91))

    conversation = store.load(RECEIPT)
    assert conversation.redacted
    assert [m.text for m in conversation.messages()] == [""]
    assert [s.text for s in conversation.sends()] == [None]
    reading = conversation.custom_reading("m1")
    assert reading is not None
    assert (reading.value, reading.change_notes) == ("changes", None)
    assert isinstance(conversation.entries[-1], Redacted)
    assert store.append(RECEIPT, _message("m1", "Red collar?")) == []


def test_a_torn_last_line_is_skipped_and_the_next_append_replaces_it(
    store: ConversationStore, workspace: Workspace
) -> None:
    store.append(RECEIPT, _message("m1", "Hi"))
    with workspace.conversation_file(RECEIPT).open("ab") as stream:
        stream.write(b'{"schema":1,"type":"mess')

    assert len(store.load(RECEIPT).entries) == 1
    store.append(RECEIPT, _message("m2", "Again"))
    assert [m.message_id for m in store.load(RECEIPT).messages()] == ["m1", "m2"]


def test_concurrent_appends_of_the_same_message_record_it_once(store: ConversationStore) -> None:
    def capture() -> None:
        store.append(RECEIPT, _message("m1", "Hi"))

    threads = [threading.Thread(target=capture) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    assert len(store.load(RECEIPT).messages()) == 1
