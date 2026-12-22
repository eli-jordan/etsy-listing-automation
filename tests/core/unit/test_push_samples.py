"""The simulator's sample pushes: one of each kind, in the real wording, each its own tag so no
sample replaces another."""

from __future__ import annotations

from datetime import UTC, datetime

from etsy_listings.core.push.samples import SAMPLE_KINDS, sample_push

NOW = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)
IMAGE = "https://i.etsystatic.com/1/il_570xN.jpg"
ETSY = "https://sim.test:8100"


def test_every_kind_has_a_sample_with_its_own_tag() -> None:
    pushes = [sample_push(kind, image=IMAGE, now=NOW, etsy_url=ETSY) for kind in SAMPLE_KINDS]

    assert all(push.title and push.body for push in pushes)
    assert len({push.tag for push in pushes}) == len(pushes)


def test_only_the_printify_and_templated_message_samples_have_a_button() -> None:
    buttons = {
        kind: sample_push(kind, image=None, now=NOW, etsy_url=ETSY).action_url
        for kind in SAMPLE_KINDS
    }

    assert {kind for kind, url in buttons.items() if url} == {"printify", "follow_up"}
    assert buttons["follow_up"].startswith(f"{ETSY}/your/orders/sold?order_id=")


def test_an_order_sample_shows_the_picture_and_the_order_card_line() -> None:
    push = sample_push("order", image=IMAGE, now=NOW, etsy_url=ETSY)

    assert push.title == "🎨 Pick the design for Sarah's proof"
    assert push.body == "Take a Hike Tee · Sand · XL\n🟠 Pick a proof · Ship by 27 Dec"
    assert push.image == IMAGE
    assert sample_push("order", image=None, now=NOW, etsy_url=ETSY).image is None


def test_the_alert_sample_names_a_date_twelve_days_on() -> None:
    assert "January 3" in sample_push("alert", image=None, now=NOW, etsy_url=ETSY).body
