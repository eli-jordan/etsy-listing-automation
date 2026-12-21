"""Occasion dates for a year, their active windows, and which listings match an occasion
(technical design, *Occasions and matching*)."""

from __future__ import annotations

import calendar
import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta

from etsy_listings.core.config.pinterest import (
    WEEKDAYS,
    EasterRule,
    FixedRule,
    MonthRule,
    NthWeekdayRule,
    Occasion,
    Rule,
)


@dataclass(frozen=True)
class Occurrence:
    """One year's occasion: pinning runs from ``start`` to ``day``."""

    start: date
    """The active window's first day: ``lead_days`` before ``first``."""
    first: date
    """The occasion's first day: ``day``, except for a whole month, where it is the 1st."""
    day: date
    """The occasion's day, which ends the window; a whole month's last day."""


def easter_sunday(year: int) -> date:
    """Western Easter Sunday (the anonymous Gregorian algorithm)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (b - (b + 8) // 25 + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    weekday = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * weekday) // 451
    month, day = divmod(h + weekday - 7 * m + 114, 31)
    return date(year, month, day + 1)


def _nth_weekday(rule: NthWeekdayRule, year: int) -> date:
    weekday = WEEKDAYS.index(rule.weekday)
    if rule.n > 0:
        first = date(year, rule.month, 1)
        found = first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (rule.n - 1))
        if found.month != rule.month:
            # A 5th weekday the month doesn't have: its last one.
            found -= timedelta(days=7)
    else:
        last = date(year, rule.month, calendar.monthrange(year, rule.month)[1])
        found = last - timedelta(days=(last.weekday() - weekday) % 7)
    return found + timedelta(days=rule.offset_days)


def _span(rule: Rule, year: int) -> tuple[date, date]:
    match rule:
        case FixedRule(month=month, day=day):
            return date(year, month, day), date(year, month, day)
        case MonthRule(month=month):
            return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])
        case EasterRule():
            easter = easter_sunday(year)
            return easter, easter
        case NthWeekdayRule():
            found = _nth_weekday(rule, year)
            return found, found


def occurrence(occasion: Occasion, year: int) -> Occurrence:
    first, day = _span(occasion.rule, year)
    return Occurrence(start=first - timedelta(days=occasion.lead_days), first=first, day=day)


def next_occurrence(occasion: Occasion, today: date) -> Occurrence:
    """This year's occurrence until its day has passed, then next year's: This Year's rows."""
    found = occurrence(occasion, today.year)
    return found if found.day >= today else occurrence(occasion, today.year + 1)


def in_season(occasion: Occasion, week: date) -> Occurrence | None:
    """The occurrence whose active window overlaps the pin week starting Monday ``week``, if
    any: a week touching only the window's first or last day counts."""
    sunday = week + timedelta(days=6)
    # A window opens up to 180 days early, so a week sees at most this year's and next year's
    # windows, or last year's across a year end.
    for year in (week.year - 1, week.year, week.year + 1):
        found = occurrence(occasion, year)
        if found.start <= sunday and week <= found.day:
            return found
    return None


@dataclass(frozen=True)
class ListingText:
    """What an occasion matches a listing on, from its ``listing.yaml``."""

    name: str
    title: str
    tags: tuple[str, ...]
    section: str | None


@dataclass(frozen=True)
class ListingMatch:
    listing: ListingText
    reason: str
    """Why it matches: ``Always``, ``Section <name>`` or ``Keyword <keyword>``."""


def _has_word(text: str, keyword: str) -> bool:
    # Whole words: "nye" must not match "canyon". Lookarounds rather than \b, which would never
    # match a keyword that ends in a symbol, such as "mr. & mrs.".
    pattern = rf"(?<!\w){re.escape(keyword.strip())}(?!\w)"
    return re.search(pattern, text, re.IGNORECASE) is not None


def match_reason(occasion: Occasion, listing: ListingText) -> str | None:
    """Why ``listing`` matches ``occasion``, or ``None``; Never wins over everything."""
    if listing.name in occasion.never:
        return None
    if listing.name in occasion.always:
        return "Always"
    if listing.section is not None and listing.section in occasion.sections:
        return f"Section {listing.section}"
    texts = (listing.title, *listing.tags)
    keyword = next((k for k in occasion.keywords if any(_has_word(t, k) for t in texts)), None)
    return None if keyword is None else f"Keyword {keyword}"


def matches(occasion: Occasion, listings: Iterable[ListingText]) -> list[ListingMatch]:
    """The listings ``occasion`` matches, in the order given. This Year's counts, its matched
    list and the shortlist all use it, so they can't drift apart."""
    found = ((listing, match_reason(occasion, listing)) for listing in listings)
    return [ListingMatch(listing, reason) for listing, reason in found if reason is not None]
