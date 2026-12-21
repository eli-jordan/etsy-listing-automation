"""A pin week's slots: its posting times, from the schedule settings (technical design,
*Building a pin week*, step 1; spec, *Pins per week and posting time*)."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Final
from zoneinfo import ZoneInfo

from etsy_listings.core.config.pinterest import WEEKDAYS, ScheduleSettings, Weekday

EASTERN: Final = ZoneInfo("America/New_York")
"""Posting times are US Eastern, when US pinners browse (spec)."""


def _spread(days: tuple[Weekday, ...], count: int) -> list[Weekday]:
    """``count`` of ``days``, evenly apart from the first: 3 of 7 is Monday, Wednesday,
    Friday."""
    return [days[i * len(days) // count] for i in range(count)]


def _at(week: date, day: Weekday, clock: str) -> datetime:
    hour, minute = (int(part) for part in clock.split(":"))
    on = week + timedelta(days=WEEKDAYS.index(day))
    return datetime.combine(on, time(hour, minute), tzinfo=EASTERN)


def week_slots(week: date, schedule: ScheduleSettings) -> tuple[datetime, ...]:
    """The slots of the pin week starting Monday ``week``, in time order.

    One pin a chosen day at ``post_at``, spread when there are fewer pins than days. Pins
    beyond one a day go at ``second_pin_at`` on spread days: the spec's "above 7 a week, some
    days get a second pin at noon", generalised to fewer chosen days. A day holds two at most,
    so a week can have fewer slots than ``pins_per_week``."""
    days = schedule.days
    first = min(schedule.pins_per_week, len(days))
    second = min(schedule.pins_per_week - first, len(days))
    slots = [_at(week, day, schedule.post_at) for day in _spread(days, first)]
    if second:
        slots += [_at(week, day, schedule.second_pin_at) for day in _spread(days, second)]
    return tuple(sorted(slots))
