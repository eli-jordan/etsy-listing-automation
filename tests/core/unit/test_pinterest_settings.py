"""``core/config/pinterest.py``: ``pinterest.yaml``'s models and their defaults (technical
design, *Configuration: pinterest.yaml*; spec, *Pins per week and posting time*, *Which
listings get pinned*, *What a pin looks like*)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from etsy_listings.core.config.pinterest import PinterestSettings


def test_an_empty_document_takes_the_specs_defaults() -> None:
    settings = PinterestSettings.model_validate({})

    schedule = settings.schedule
    assert (schedule.pins_per_week, schedule.post_at, schedule.prepare) == (7, "20:00", "sat-09:00")
    assert len(schedule.days) == 7
    shares = settings.balance.shares
    assert (settings.balance.auto, shares.seasonal, shares.new, shares.best) == (True, 60, 20, 20)
    assert (settings.mix.scenes_per_week, settings.mix.videos_per_week) == (2, 1)
    assert settings.scenes.monthly_budget == 15
    assert settings.agent.timeout_minutes == 60


def test_the_common_occasions_are_seeded_with_new_year_s_eve_first() -> None:
    names = [occasion.name for occasion in PinterestSettings().occasions]

    assert names[0] == "New Year's Eve"
    for name in (
        "Valentine's Day",
        "Black History Month",
        "St Patrick's Day",
        "Easter",
        "Mother's Day",
        "Pride",
        "Father's Day",
        "Halloween",
        "Thanksgiving",
        "Black Friday",
        "Christmas",
        "Teacher Appreciation Day",
        "Back to School",
        "Wedding and Bachelorette Season",
    ):
        assert name in names
    assert len(names) == len(set(names))


def test_occasions_written_empty_means_none() -> None:
    assert PinterestSettings.model_validate({"occasions": None}).occasions == ()


def test_shares_that_dont_total_100_are_refused() -> None:
    with pytest.raises(ValidationError, match="total 90%"):
        PinterestSettings.model_validate(
            {"balance": {"shares": {"seasonal": 50, "new": 20, "best": 20}}}
        )


def test_two_occasions_with_one_id_are_refused() -> None:
    row = {"id": "pi-day", "name": "Pi Day", "rule": {"kind": "fixed", "month": 3, "day": 14}}

    with pytest.raises(ValidationError, match="unique: pi-day"):
        PinterestSettings.model_validate({"occasions": [{**row, "lead_days": 7}] * 2})


def test_a_date_the_month_doesnt_have_is_refused() -> None:
    row = {"id": "x", "name": "X", "lead_days": 1, "rule": {"kind": "fixed", "month": 2, "day": 30}}

    with pytest.raises(ValidationError, match="February has no day 30"):
        PinterestSettings.model_validate({"occasions": [row]})


def test_a_second_pin_at_the_posting_time_is_refused() -> None:
    """Two slots at one time would post two pins at once (technical design, *Words*: a slot is
    one posting time)."""
    with pytest.raises(ValidationError, match="second pin needs its own time"):
        PinterestSettings.model_validate(
            {"schedule": {"post_at": "12:00", "second_pin_at": "12:00"}}
        )
