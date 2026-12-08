"""An order's reading turns change only through its own methods, each within one vocabulary,
leaving the other vocabularies' turns as they were."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from etsy_listings.core.orders import ReceiptFields
from etsy_listings.core.orders.model import ReadingVocabulary, ReplyTurn

ORDERED = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


def _turn(message_id: str, vocabulary: ReadingVocabulary, attempts: int = 0) -> ReplyTurn:
    return ReplyTurn(message_id=message_id, vocabulary=vocabulary, read_attempts=attempts)


def _fields(*turns: ReplyTurn) -> ReceiptFields:
    return ReceiptFields(receipt=1, ordered_at=ORDERED, replies=list(turns))


def _ids(fields: ReceiptFields) -> list[tuple[str, str]]:
    return [(t.message_id, t.vocabulary) for t in fields.replies]


def test_adding_skips_a_message_a_turn_already_reads() -> None:
    fields = _fields(_turn("s1", "sent"))

    added = fields.with_turns_added([_turn("s1", "sent"), _turn("m1", "custom")] * 2)

    assert _ids(added) == [("s1", "sent"), ("m1", "custom")]


def test_replacing_keeps_other_vocabularies_and_the_kept_turns_places() -> None:
    fields = _fields(
        _turn("m1", "follow_up"),
        _turn("s1", "sent"),
        _turn("m2", "follow_up"),
        _turn("c1", "custom"),
    )

    replaced = fields.with_turns_replaced(
        "follow_up", [_turn("m3", "follow_up"), _turn("m2", "follow_up", attempts=1)]
    )

    assert _ids(replaced) == [
        ("s1", "sent"),
        ("m2", "follow_up"),
        ("c1", "custom"),
        ("m3", "follow_up"),
    ]
    assert replaced.turns("follow_up")[0].read_attempts == 1


def test_replacing_with_another_vocabularys_turn_is_refused() -> None:
    with pytest.raises(ValueError, match="follow_up"):
        _fields().with_turns_replaced("follow_up", [_turn("s1", "sent")])
