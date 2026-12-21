"""Auto-adjust (technical design, *Auto-adjust*; spec, *Which listings get pinned*): after each
read-back the balance leans toward the reasons, and the mix toward the pin types, whose pins
posted in the last 8 weeks earned more outbound clicks a pin. A pure function over the pins'
stats snapshots, so it is tested without the scheduler."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest

from etsy_listings.core.config.pinterest import PinterestSettings, Shares
from etsy_listings.core.pinterest.adjust import (
    AutoValues,
    MixShares,
    adjust,
    effective,
    mix_shares,
    mix_slots,
)
from etsy_listings.core.pinterest.model import (
    MockupSource,
    Pattern,
    Pin,
    PinStats,
    PinStatus,
    SeasonalOccasion,
    ShortlistReasons,
)

NOW = datetime(2026, 12, 28, 9, tzinfo=UTC)
DEFAULT = Shares()
MIX = MixShares(app_made=57, scenes=29, videos=14)
_count = iter(range(1, 10_000))


def _pin(
    clicks: int,
    *reasons: str,
    pattern: Pattern = "mockup",
    posted: datetime = NOW - timedelta(days=10),
    status: PinStatus = "posted",
) -> Pin:
    held: dict[str, Any] = {}
    if "seasonal" in reasons:
        held["seasonal"] = (
            SeasonalOccasion(id="nye", name="New Year's Eve", day=date(2026, 12, 31), days_until=3),
        )
    if "new" in reasons:
        held["created_at"] = NOW - timedelta(days=20)
    if "best" in reasons:
        held["units_sold"] = 2
    snapshot = PinStats(
        read_at=NOW, range_end=date(2026, 12, 27), impressions=100, saves=3, outbound_clicks=clicks
    )
    return Pin(
        id=f"2026-12-14-{next(_count)}",
        week_id=date(2026, 12, 14),
        slot_at=posted,
        listing_name="hike",
        status=status,
        pattern=pattern,
        source=MockupSource(mockup="m.png"),
        reasons=ShortlistReasons(**held),
        title="Hiking Shirt",
        description="A shirt.",
        board="Shirts",
        stats=(snapshot,),
    )


def _shares(values: Shares) -> tuple[int, int, int]:
    return (values.seasonal, values.new, values.best)


def test_under_20_clicks_in_8_weeks_nothing_moves() -> None:
    pins = [_pin(15, "seasonal"), _pin(4, "new")]

    auto = adjust(pins, DEFAULT, MIX, now=NOW)

    assert _shares(auto.shares) == (60, 20, 20)
    assert auto.mix == MIX
    assert auto.clicks == 19
    assert "20" in auto.balance_reason


def test_clicks_older_than_8_weeks_and_unposted_pins_dont_count() -> None:
    pins = [
        _pin(30, "new", posted=NOW - timedelta(weeks=9)),
        _pin(30, "new", status="scheduled"),
        _pin(5, "seasonal"),
    ]

    assert adjust(pins, DEFAULT, MIX, now=NOW).clicks == 5


def test_a_share_moves_at_most_10_points_toward_the_clicks() -> None:
    # New earns everything: its target is far above 20, but it only gains 10.
    pins = [_pin(0, "seasonal"), _pin(40, "new"), _pin(0, "best")]

    auto = adjust(pins, DEFAULT, MIX, now=NOW)

    shares = _shares(auto.shares)
    assert shares[1] == 30
    assert all(abs(now - was) <= 10 for now, was in zip(shares, (60, 20, 20), strict=True))
    assert sum(shares) == 100


def test_shares_stay_between_10_and_70() -> None:
    start = Shares(seasonal=65, new=20, best=15)
    pins = [_pin(60, "seasonal"), _pin(1, "new"), _pin(0, "best")]

    auto = adjust(pins, start, MIX, now=NOW)

    seasonal, new, best = _shares(auto.shares)
    assert seasonal == 70
    assert all(10 <= share <= 70 for share in (seasonal, new, best))
    assert seasonal + new + best == 100


def test_hand_set_shares_outside_the_range_are_brought_inside() -> None:
    pins = [_pin(30, "seasonal"), _pin(30, "new"), _pin(30, "best")]

    auto = adjust(pins, Shares(seasonal=100, new=0, best=0), MIX, now=NOW)

    assert all(10 <= share <= 70 for share in _shares(auto.shares))
    assert sum(_shares(auto.shares)) == 100


def test_a_pin_with_two_reasons_counts_half_to_each() -> None:
    # Seasonal-and-new earns 40: 20 to each, as one half pin each. Best's pin earns 20.
    # Clicks per pin: seasonal 40, new 40, best 20: best loses ground, the others gain.
    pins = [_pin(40, "seasonal", "new"), _pin(20, "best")]

    auto = adjust(pins, Shares(seasonal=40, new=30, best=30), MIX, now=NOW)

    seasonal, new, best = _shares(auto.shares)
    assert best < 30
    assert seasonal > 40 or new > 30


def test_the_reason_says_which_reason_earned_more() -> None:
    pins = [_pin(30, "seasonal"), _pin(10, "best"), _pin(20, "new")]

    auto = adjust(pins, DEFAULT, MIX, now=NOW)

    assert auto.balance_reason == "Seasonal pins earned 3× the clicks of best sellers in 8 weeks"


def test_the_mix_leans_toward_the_type_with_more_clicks_per_pin() -> None:
    pins = [
        _pin(5, "best", pattern="mockup"),
        _pin(5, "best", pattern="artwork"),
        _pin(30, "best", pattern="video"),
        _pin(5, "best", pattern="model"),
    ]

    auto = adjust(pins, DEFAULT, MIX, now=NOW)

    assert auto.mix.videos == 24
    assert auto.mix.app_made + auto.mix.scenes + auto.mix.videos == 100
    assert auto.mix_reason.startswith("Videos earned")


@pytest.mark.parametrize("per_week", [1, 2, 7, 14])
def test_the_mix_keeps_at_least_one_app_made_slot(per_week: int) -> None:
    scenes, videos = mix_slots(MixShares(app_made=10, scenes=45, videos=45), per_week)

    assert per_week - scenes - videos >= 1
    assert scenes >= 0
    assert videos >= 0


def test_the_mix_turns_into_slots_for_the_pins_per_week() -> None:
    assert mix_slots(MIX, 7) == (2, 1)
    assert mix_slots(MIX, 14) == (4, 2)


def test_the_settings_mix_becomes_shares() -> None:
    assert mix_shares(scenes=2, videos=1, per_week=7) == MixShares(
        app_made=57, scenes=29, videos=14
    )


def _auto() -> AutoValues:
    return AutoValues(
        at=NOW,
        clicks=40,
        shares=Shares(seasonal=30, new=20, best=50),
        balance_reason="Best sellers earned 2× the clicks of seasonal pins in 8 weeks",
        mix=MixShares(app_made=30, scenes=10, videos=60),
        mix_reason="Videos earned 3× the clicks of app-made pins in 8 weeks",
    )


def test_auto_adjust_s_values_replace_the_hand_set_ones_while_auto_is_on() -> None:
    settings = PinterestSettings()

    used = effective(settings, _auto())

    assert _shares(used.balance.shares) == (30, 20, 50)
    assert (used.mix.scenes_per_week, used.mix.videos_per_week) == (1, 4)


def test_the_hand_set_values_stay_with_auto_off_or_before_a_read_back() -> None:
    off = PinterestSettings.model_validate({"balance": {"auto": False}, "mix": {"auto": False}})

    assert effective(off, _auto()) == off
    assert effective(PinterestSettings(), None) == PinterestSettings()


def test_a_near_tie_reads_as_about_the_same() -> None:
    pins = [_pin(21, "seasonal"), _pin(20, "new"), _pin(20, "best")]

    auto = adjust(pins, DEFAULT, MIX, now=NOW)

    assert auto.balance_reason == (
        "Seasonal pins and new listings earned about the same clicks a pin in 8 weeks"
    )
