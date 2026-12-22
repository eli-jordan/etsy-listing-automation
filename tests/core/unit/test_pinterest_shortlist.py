"""``core/pinterest/shortlist.py``: which listings a pin week may use, why, in what order, and
how many of each reason (technical design, *The shortlist*; spec, *Which listings get
pinned*)."""

from __future__ import annotations

from collections import Counter
from datetime import UTC, date, datetime, timedelta

import pytest

from etsy_listings.core.config.pinterest import (
    BalanceSettings,
    Occasion,
    PinterestSettings,
    ScheduleSettings,
    Shares,
)
from etsy_listings.core.pinterest.model import SeasonalOccasion, Shortlist
from etsy_listings.core.pinterest.occasions import ListingText
from etsy_listings.core.pinterest.shortlist import Candidate, build_shortlist, quotas
from etsy_listings.core.pinterest.signals import ListingSignals
from etsy_listings.core.pinterest.slots import EASTERN

WEEK = date(2026, 12, 7)
MONDAY = datetime(2026, 12, 7, tzinfo=EASTERN)
CHRISTMAS = Occasion.model_validate(
    {
        "id": "christmas",
        "name": "Christmas",
        "rule": {"kind": "fixed", "month": 12, "day": 25},
        "lead_days": 60,
        "keywords": ["christmas"],
    }
)
NEW_YEAR = Occasion.model_validate(
    {
        "id": "new-years-eve",
        "name": "New Year's Eve",
        "rule": {"kind": "fixed", "month": 12, "day": 31},
        "lead_days": 30,
        "keywords": ["nye"],
    }
)
EASTER = Occasion.model_validate(
    {"id": "easter", "name": "Easter", "rule": {"kind": "easter"}, "lead_days": 30,
     "keywords": ["easter"]}
)  # fmt: skip
EVEN = Shares(seasonal=34, new=33, best=33)

_ids = iter(range(4_600_000_000, 4_700_000_000))


def _candidate(
    name: str,
    *,
    title: str = "Plain tee",
    units: int = 0,
    created_days_ago: int = 400,
    views: int = 0,
    favourites: int = 0,
    active: bool = True,
    deployed: bool = True,
) -> Candidate:
    return Candidate(
        ListingText(name=name, title=title, tags=(), section=None),
        ListingSignals(
            etsy_id=next(_ids) if deployed else None,
            active=active and deployed,
            created_at=MONDAY.astimezone(UTC) - timedelta(days=created_days_ago),
            views=views,
            favourites=favourites,
            units_sold=units,
        ),
    )


def _shortlist(
    *candidates: Candidate,
    slots: int = 7,
    shares: Shares = EVEN,
    last_pinned: dict[str, datetime] | None = None,
) -> Shortlist:
    settings = PinterestSettings(
        schedule=ScheduleSettings(pins_per_week=slots),
        balance=BalanceSettings(auto=False, shares=shares),
        occasions=(CHRISTMAS, NEW_YEAR, EASTER),
    )
    return build_shortlist(WEEK, settings, candidates, last_pinned or {})


def _names(shortlist: Shortlist) -> list[str]:
    return [entry.listing_name for entry in shortlist.entries]


def test_quotas_round_by_the_largest_remainder() -> None:
    assert quotas(7, Shares(seasonal=45, new=35, best=20)) == {
        "seasonal": 3,
        "best": 1,
        "new": 3,
    }


def test_a_tied_remainder_goes_to_the_earlier_reason() -> None:
    assert quotas(3, Shares()) == {"seasonal": 2, "best": 1, "new": 0}


def test_only_active_deployed_listings_not_pinned_in_the_last_28_days_are_eligible() -> None:
    shortlist = _shortlist(
        _candidate("inactive", units=5, active=False),
        _candidate("undeployed", units=5, deployed=False),
        _candidate("pinned-27-days-ago", units=5),
        _candidate("pinned-29-days-ago", units=5),
        last_pinned={
            "pinned-27-days-ago": MONDAY - timedelta(days=27) + timedelta(hours=20),
            "pinned-29-days-ago": MONDAY - timedelta(days=29) + timedelta(hours=20),
        },
    )

    assert _names(shortlist) == ["pinned-29-days-ago"]


def test_each_reason_and_its_detail() -> None:
    shortlist = _shortlist(
        _candidate("christmas-tree", title="Christmas tree tee"),
        _candidate("fresh", created_days_ago=59),
        _candidate("seller", units=2),
        _candidate("old-and-unsold", created_days_ago=61),
        _candidate("easter-bunny", title="Easter bunny tee"),
    )

    by_name = {entry.listing_name: entry for entry in shortlist.entries}
    assert set(by_name) == {"christmas-tree", "fresh", "seller"}
    assert by_name["christmas-tree"].taken_as == "seasonal"
    assert by_name["christmas-tree"].reasons.seasonal == (
        SeasonalOccasion(id="christmas", name="Christmas", day=date(2026, 12, 25), days_until=18),
    )
    assert by_name["fresh"].taken_as == "new"
    assert by_name["fresh"].reasons.created_at == MONDAY.astimezone(UTC) - timedelta(days=59)
    assert by_name["seller"].taken_as == "best"
    assert by_name["seller"].reasons.units_sold == 2


def test_each_reason_ranks_its_listings() -> None:
    shortlist = _shortlist(
        _candidate("nye", title="NYE tee"),
        _candidate("xmas-1", title="Christmas tee", units=1),
        _candidate("xmas-3", title="Christmas tee", units=3),
        _candidate("best-3-few-views", units=3, views=10),
        _candidate("best-3-many-views", units=3, views=90),
        _candidate("best-1-faves", units=1, views=5, favourites=9),
        _candidate("best-1", units=1, views=5),
        _candidate("best-9", units=9),
        _candidate("new-30", created_days_ago=30),
        _candidate("new-2", created_days_ago=2),
        slots=5,
        shares=Shares(seasonal=60, new=20, best=20),
    )

    assert _names(shortlist) == [
        "xmas-3",
        "xmas-1",
        "nye",
        "best-9",
        "best-3-many-views",
        "best-3-few-views",
        "best-1-faves",
        "best-1",
        "new-2",
        "new-30",
    ]


def test_a_short_reason_passes_its_quota_on_seasonal_then_best_then_new() -> None:
    seasonal = [_candidate(f"xmas-{n}", title="Christmas tee") for n in range(2)]
    best = [_candidate(f"best-{n}", units=10 - n) for n in range(10)]
    new = [_candidate(f"new-{n}", created_days_ago=n + 1) for n in range(10)]

    shortlist = _shortlist(*seasonal, *best, *new, slots=5, shares=Shares())

    taken = Counter(entry.taken_as for entry in shortlist.entries)
    assert taken == {"seasonal": 2, "best": 10, "new": 3}
    assert shortlist.quotas == {"seasonal": 2, "best": 2, "new": 1}


def test_a_short_last_reason_passes_its_quota_back_round() -> None:
    best = [_candidate(f"best-{n}", units=20 - n) for n in range(20)]

    shortlist = _shortlist(*best, slots=4, shares=Shares(seasonal=10, new=80, best=10))

    assert len(shortlist.entries) == 12
    assert shortlist.quotas == {"seasonal": 0, "best": 4, "new": 0}


def test_a_listing_with_two_reasons_is_taken_once_under_the_first() -> None:
    shortlist = _shortlist(
        _candidate("xmas-seller", title="Christmas tee", units=4, created_days_ago=3)
    )

    [entry] = shortlist.entries
    assert entry.taken_as == "seasonal"
    assert entry.reasons.kinds == ("seasonal", "best", "new")


@pytest.mark.parametrize("slots", [3, 7, 10])
def test_the_shortlist_holds_three_listings_a_slot(slots: int) -> None:
    candidates = [
        *(_candidate(f"xmas-{n}", title="Christmas tee") for n in range(40)),
        *(_candidate(f"best-{n}", units=n + 1) for n in range(40)),
        *(_candidate(f"new-{n}", created_days_ago=n + 1) for n in range(40)),
    ]

    shortlist = _shortlist(*candidates, slots=slots, shares=Shares())

    assert len(shortlist.entries) == 3 * slots
    assert len(set(_names(shortlist))) == 3 * slots
