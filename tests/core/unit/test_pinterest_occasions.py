"""``core/pinterest/occasions.py``: each occasion's day for a year, its active window, whether a
pin week is in season, and which listings match it (technical design, *Occasions and
matching*)."""

from __future__ import annotations

from datetime import date

import pytest

from etsy_listings.core.config.pinterest import Occasion
from etsy_listings.core.pinterest.occasions import (
    ListingText,
    in_season,
    matches,
    next_occurrence,
    occurrence,
)


def _occasion(rule: dict[str, object], lead_days: int = 30, **fields: object) -> Occasion:
    return Occasion.model_validate(
        {"id": "o", "name": "O", "rule": rule, "lead_days": lead_days, **fields}
    )


@pytest.mark.parametrize(("year", "easter"), [(2027, date(2027, 3, 28)), (2028, date(2028, 4, 16))])
def test_easter_falls_on_western_easter_sunday(year: int, easter: date) -> None:
    assert occurrence(_occasion({"kind": "easter"}), year).day == easter


@pytest.mark.parametrize(("year", "day"), [(2027, date(2027, 5, 9)), (2028, date(2028, 5, 14))])
def test_mothers_day_is_the_second_sunday_in_may(year: int, day: date) -> None:
    rule = {"kind": "nth_weekday", "month": 5, "weekday": "sun", "n": 2}

    assert occurrence(_occasion(rule), year).day == day


@pytest.mark.parametrize(("year", "day"), [(2027, date(2027, 11, 25)), (2028, date(2028, 11, 23))])
def test_thanksgiving_is_the_fourth_thursday_in_november(year: int, day: date) -> None:
    rule = {"kind": "nth_weekday", "month": 11, "weekday": "thu", "n": 4}

    assert occurrence(_occasion(rule), year).day == day


def test_black_friday_is_the_day_after_thanksgiving() -> None:
    rule = {"kind": "nth_weekday", "month": 11, "weekday": "thu", "n": 4, "offset_days": 1}

    assert occurrence(_occasion(rule), 2027).day == date(2027, 11, 26)


@pytest.mark.parametrize(("year", "day"), [(2027, date(2027, 5, 31)), (2028, date(2028, 5, 29))])
def test_a_last_weekday_rule_is_the_months_last_one(year: int, day: date) -> None:
    rule = {"kind": "nth_weekday", "month": 5, "weekday": "mon", "n": -1}  # Memorial Day

    assert occurrence(_occasion(rule), year).day == day


@pytest.mark.parametrize("year", [2027, 2028])
def test_a_fixed_date_falls_on_it_every_year(year: int) -> None:
    found = occurrence(_occasion({"kind": "fixed", "month": 2, "day": 14}, 45), year)

    assert (found.start, found.day) == (date(year - 1, 12, 31), date(year, 2, 14))


def test_a_month_is_active_from_its_lead_until_the_months_last_day() -> None:
    # Black History Month 2028, a leap year: the window ends on February 29.
    found = occurrence(_occasion({"kind": "month", "month": 2}, 30), 2028)

    assert (found.start, found.first, found.day) == (
        date(2028, 1, 2),
        date(2028, 2, 1),
        date(2028, 2, 29),
    )


NYE = {"kind": "fixed", "month": 12, "day": 31}


def test_new_years_eve_is_in_season_for_the_week_across_the_year_end() -> None:
    # The pin week of Monday 2026-12-28 runs to Sunday 2027-01-03.
    found = in_season(_occasion(NYE, 30), date(2026, 12, 28))

    assert found is not None
    assert (found.start, found.day) == (date(2026, 12, 1), date(2026, 12, 31))


def test_new_years_eve_is_out_of_season_the_week_after() -> None:
    assert in_season(_occasion(NYE, 30), date(2027, 1, 4)) is None


def test_a_week_that_only_touches_the_windows_first_day_is_in_season() -> None:
    # The window opens on Sunday 2027-12-26, the week's last day.
    christmas_eve_week = date(2027, 12, 20)

    assert in_season(_occasion(NYE, 5), christmas_eve_week) is not None


def test_a_week_that_only_touches_the_occasions_day_is_in_season() -> None:
    # Valentine's Day 2027 is Sunday 2027-02-14, the week's last day.
    valentines = _occasion({"kind": "fixed", "month": 2, "day": 14}, 0)

    assert in_season(valentines, date(2027, 2, 8)) is not None
    assert in_season(valentines, date(2027, 2, 15)) is None


def test_a_week_before_the_window_opens_is_out_of_season() -> None:
    assert in_season(_occasion(NYE, 5), date(2027, 12, 13)) is None


def test_next_year_s_valentines_window_opens_on_new_years_eve() -> None:
    valentines = _occasion({"kind": "fixed", "month": 2, "day": 14}, 45)

    assert in_season(valentines, date(2026, 12, 28)) == occurrence(valentines, 2027)


def test_a_month_occasion_is_in_season_for_its_last_week() -> None:
    bhm = _occasion({"kind": "month", "month": 2}, 30)

    assert in_season(bhm, date(2027, 2, 22)) is not None
    assert in_season(bhm, date(2027, 3, 1)) is None


def test_the_next_occurrence_is_this_years_until_its_day_has_passed() -> None:
    christmas = _occasion({"kind": "fixed", "month": 12, "day": 25}, 60)

    assert next_occurrence(christmas, date(2026, 12, 25)).day == date(2026, 12, 25)
    assert next_occurrence(christmas, date(2026, 12, 26)).day == date(2027, 12, 25)


CANYON = ListingText("canyon-sunset", "Grand Canyon Sunset Tee", ("canyon", "hiking"), "Artistic")
NYE_TEE = ListingText("nye-2027", "Cheers to 2027 Shirt", ("NYE party", "new year"), None)
PARTY = ListingText("party-tee", "Happy New Year Party Shirt", (), "New Years Eve")
SPACE = ListingText("space-cat", "Space Cat Tee", ("cat", "galaxy"), "Geek Humor")
SHOP = (CANYON, NYE_TEE, PARTY, SPACE)


def _matched(occasion: Occasion) -> dict[str, str]:
    return {match.listing.name: match.reason for match in matches(occasion, SHOP)}


def test_a_listing_in_a_linked_section_matches() -> None:
    nye = _occasion(NYE, sections=("New Years Eve",))

    assert _matched(nye) == {"party-tee": "Section New Years Eve"}


def test_a_keyword_matches_a_tag_as_a_whole_word_not_a_substring() -> None:
    # "nye" is inside "canyon", and must not match it.
    nye = _occasion(NYE, keywords=("nye",))

    assert _matched(nye) == {"nye-2027": "Keyword nye"}


def test_a_keyword_of_two_words_matches_a_title_in_any_case() -> None:
    nye = _occasion(NYE, keywords=("NEW YEAR",))

    assert _matched(nye) == {"nye-2027": "Keyword NEW YEAR", "party-tee": "Keyword NEW YEAR"}


def test_always_matches_a_listing_nothing_else_would() -> None:
    nye = _occasion(NYE, keywords=("nye",), always=("space-cat",))

    assert _matched(nye) == {"nye-2027": "Keyword nye", "space-cat": "Always"}


def test_never_removes_a_listing_its_section_matches() -> None:
    nye = _occasion(NYE, sections=("New Years Eve",), keywords=("nye",), never=("party-tee",))

    assert _matched(nye) == {"nye-2027": "Keyword nye"}


def test_never_wins_over_always() -> None:
    nye = _occasion(NYE, always=("space-cat",), never=("space-cat",))

    assert _matched(nye) == {}
