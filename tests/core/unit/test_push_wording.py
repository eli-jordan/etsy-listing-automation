"""The test push's words (interactions, *Actions*: **Send a test**)."""

from __future__ import annotations

from etsy_listings.core.push.sender import Push
from etsy_listings.core.push.wording import turned_on


def test_the_test_push_counts_what_needs_the_seller() -> None:
    assert turned_on(4) == Push(
        title="Notifications are on", body="Orders that need you: 4", path="/orders", badge=4
    )
    assert turned_on(0).body == "Nothing needs you right now"
