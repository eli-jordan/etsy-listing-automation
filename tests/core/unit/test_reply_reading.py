"""The reply-reading task: its prompt carries both sides of the conversation and no image, and
only a well-formed answer becomes a reading."""

from __future__ import annotations

import pytest

from etsy_listings.core.ai.reply_reading import (
    ReplyReading,
    ReplyReadingValidationError,
    build_reply_reading_task,
    decode_reply_reading,
)


def test_the_task_quotes_the_check_in_and_every_reply_and_needs_no_image() -> None:
    task = build_reply_reading_task(
        "How do you like it?", ["Love it!", "Though the sleeve is long"]
    )

    assert task.design_image is None
    assert "How do you like it?" in task.prompt_text
    assert "Love it!\n\nThough the sleeve is long" in task.prompt_text
    assert task.response_schema["required"] == ["reading", "note"]


def test_a_reading_is_decoded_with_its_note_tidied() -> None:
    raw = '{"reading": "happy", "note": "  says   they love it "}'

    assert decode_reply_reading(raw) == ReplyReading("happy", "says they love it")


@pytest.mark.parametrize(
    ("raw", "reason"),
    [
        ("not json", "not valid JSON"),
        ("[1]", "expected a JSON object"),
        ('{"reading": "thrilled", "note": ""}', "reading: expected one of"),
        ('{"reading": "happy"}', "note: expected a string"),
    ],
)
def test_anything_else_is_refused_for_a_repair(raw: str, reason: str) -> None:
    with pytest.raises(ReplyReadingValidationError, match=reason):
        decode_reply_reading(raw)
