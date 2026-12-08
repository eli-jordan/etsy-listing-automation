"""The rule that gives a seller message its kind (spec, *How a message the seller sent gets its
type*, steps 1-2): the panel's kind while the words read alike its draft, else the closest
draft of what the order could send now, else the seller's own words when it could send
nothing, else undecided."""

from __future__ import annotations

import pytest

from etsy_listings.core.application.receipts.sent import OWN_WORDS, Candidate, Placed, classify

PROOF = Candidate(
    "proof", "Hi Lena, here is the proof of Biscuit's portrait. Reply here to approve it."
)
REMINDER = Candidate(
    "reminder", "Hi Lena, just checking in about the proof. Reply when you get a chance!"
)
SHIPPED = Candidate(
    "shipped", "Hi Lena, your order is on its way with USPS: track it at the link below."
)
OWN = "Thanks Lena, I will look at the colours tomorrow and get back to you."


def _edited(c: Candidate) -> str:
    assert c.draft is not None
    return c.draft.replace("Hi Lena,", "Hey Lena!") + " Thanks!"


CASES: list[tuple[str, str, Candidate | None, list[Candidate], Placed | None]] = [
    ("panel kind kept", PROOF.draft or "", PROOF, [PROOF, REMINDER], "proof"),
    ("panel kind kept though not sendable now", REMINDER.draft or "", REMINDER, [], "reminder"),
    (
        "panel kind rewritten into another draft",
        REMINDER.draft or "",
        PROOF,
        [REMINDER],
        "reminder",
    ),
    ("panel kind rewritten into own words", OWN, PROOF, [PROOF, REMINDER], None),
    ("pasted draft", SHIPPED.draft or "", None, [PROOF, SHIPPED], "shipped"),
    ("phone draft edited", _edited(PROOF), None, [PROOF, REMINDER], "proof"),
    ("own words, something could be sent", OWN, None, [PROOF], None),
    ("own words, nothing could be sent", OWN, None, [], OWN_WORDS),
    ("rewritten panel kind, nothing could be sent", OWN, REMINDER, [], OWN_WORDS),
]


@pytest.mark.parametrize(
    ("text", "inserted", "candidates", "expected"),
    [case[1:] for case in CASES],
    ids=[case[0] for case in CASES],
)
def test_a_seller_message_gets_its_kind(
    text: str, inserted: Candidate | None, candidates: list[Candidate], expected: Placed | None
) -> None:
    assert classify(text, candidates, inserted) == expected


def test_the_closest_draft_wins() -> None:
    near = Candidate("revised-proof", "Hi Lena, here is revision 1 of Biscuit's portrait.")
    nearer = Candidate("proof", "Hi Lena, here is the proof of Biscuit's portrait.")
    said = "Hi Lena, here is the proof of Biscuit's portrait!"

    assert classify(said, [near, nearer], None) == "proof"


def test_a_tie_goes_to_the_message_the_buyer_meets_first() -> None:
    words = "Hi Lena, your order is on its way."
    first, second = Candidate("shipped", words), Candidate("delivered", words)

    assert classify(words, [first, second], None) == "shipped"
    assert classify(words, [second, first], None) == "shipped"


def test_a_panel_kind_whose_draft_cant_be_filled_is_trusted() -> None:
    """The panel only inserts filled text; a template edited since can't be checked."""
    assert classify(OWN, [PROOF], Candidate("photo-request", None)) == "photo-request"
