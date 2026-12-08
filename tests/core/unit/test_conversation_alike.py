"""A seller message reads alike a draft when it is the draft touched up, however long."""

from __future__ import annotations

from etsy_listings.core.conversations.conversation import alike

DRAFT = (
    "Hi Lena,\n\nJust checking in about the proof for your shirt. There's still time to ask "
    "for changes: reply with what you'd like different.\n\nIf I don't hear back, I'll print "
    "the design as shown.\n\nThanks,\nTakeAHikeTees"
)


def test_a_long_draft_touched_up_reads_alike() -> None:
    assert len(DRAFT) > 200
    assert alike(DRAFT.replace("Hi ", "Hey ", 1) + "\nThanks!", DRAFT)


def test_other_words_dont() -> None:
    assert not alike("Sounds good! I'll have another look at the colours tonight.", DRAFT)
