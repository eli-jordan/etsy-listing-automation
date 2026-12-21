"""``core/pinterest/slots.py``: a pin week's posting times from the schedule settings (technical
design, *Building a pin week*, step 1; spec, *Pins per week and posting time*)."""

from __future__ import annotations

from datetime import date, datetime
from zoneinfo import ZoneInfo

from etsy_listings.core.config.pinterest import ScheduleSettings
from etsy_listings.core.pinterest.slots import week_slots

EASTERN = ZoneInfo("America/New_York")
WEEK = date(2027, 3, 8)
"""A Monday; daylight saving starts on its Sunday, March 14."""


def _at(day: int, hour: int) -> datetime:
    return datetime(2027, 3, day, hour, 0, tzinfo=EASTERN)


def _slots(**schedule: object) -> tuple[datetime, ...]:
    return week_slots(WEEK, ScheduleSettings.model_validate(schedule))


def test_three_a_week_spread_over_every_day() -> None:
    assert _slots(pins_per_week=3) == (_at(8, 20), _at(10, 20), _at(12, 20))


def test_seven_a_week_post_once_a_day_at_the_posting_time() -> None:
    assert _slots(pins_per_week=7, post_at="09:00") == tuple(_at(d, 9) for d in range(8, 15))


def test_ten_a_week_give_three_days_a_second_pin_at_noon() -> None:
    slots = _slots(pins_per_week=10)

    assert len(slots) == 10
    assert [s for s in slots if s.hour == 12] == [_at(8, 12), _at(10, 12), _at(12, 12)]
    assert [s for s in slots if s.hour == 20] == [_at(d, 20) for d in range(8, 15)]
    assert list(slots) == sorted(slots)


def test_pins_go_only_on_the_chosen_days() -> None:
    slots = _slots(pins_per_week=3, days=["sat", "tue", "thu"])

    assert slots == (_at(9, 20), _at(11, 20), _at(13, 20))


def test_more_pins_than_chosen_days_double_up_at_the_second_time() -> None:
    slots = _slots(pins_per_week=5, days=["mon", "wed", "fri"], second_pin_at="13:00")

    assert slots == (_at(8, 13), _at(8, 20), _at(10, 13), _at(10, 20), _at(12, 20))


def test_a_day_holds_two_pins_at_most() -> None:
    assert len(_slots(pins_per_week=14, days=["mon", "tue"])) == 4


def test_slots_keep_eastern_time_across_the_clock_change() -> None:
    slots = _slots(pins_per_week=7)

    assert slots[5].utcoffset() != slots[6].utcoffset()
    assert {s.hour for s in slots} == {20}
