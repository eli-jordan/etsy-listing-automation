"""The ``custom_designs:`` section of ``settings.yaml`` (customizable designs
technical design, *Shop-wide settings*; plan P5 for the reply and
print-anyway hours)."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.settings import Settings

PATH = Path("settings.yaml")


@pytest.mark.parametrize("text", ["", "custom_designs:\n", "custom_designs: {}\n"])
def test_an_absent_or_empty_section_takes_the_defaults(text: str) -> None:
    custom = Settings.from_text(PATH, text).custom_designs

    assert (custom.reply_within_hours, custom.print_anyway_after_hours) == (24, 48)
    assert custom.free_revisions == 2
    assert str(custom.extra_revision_price) == "5.50"  # US dollars, the seller's choice
    assert custom.processing_profile_id is None
    assert (custom.design_runs.max_concurrent, custom.design_runs.timeout_minutes) == (10, 20)
    assert custom.design_runs.t3_project is None
    assert (custom.design_runs.provider, custom.design_runs.model) == (None, None)
    assert custom.design_runs.options == {}
    assert (custom.budget.max_generations, str(custom.budget.max_spend)) == (8, "0.60")
    assert custom.upscaler.model == "realesrgan-x4plus"  # the upscaler spike (plan PR 16)
    assert custom.print_files.semi_transparent_limit == 0.025  # engraving styles pass
    assert custom.providers == ["kittl", "kie"]  # Kie when Kittl is out of credits
    assert custom.kittl_reserve_per_day == 10  # credits a day kept for using Kittl by hand
    assert custom.messages == {
        "proof": "common-copy/buyer-message-proof.md",
        "revised-proof": "common-copy/buyer-message-revised-proof.md",
        "extra-revised-proof": "common-copy/buyer-message-extra-revised-proof.md",
        "extra-revision-price": "common-copy/buyer-message-extra-revision-price.md",
        "photo-request": "common-copy/buyer-message-photo-request.md",
        "reminder": "common-copy/buyer-message-reminder.md",
        "printing-notice": "common-copy/buyer-message-printing-notice.md",
    }


def test_a_written_section_overrides_the_defaults() -> None:
    text = """\
custom_designs:
  reply_within_hours: 12
  print_anyway_after_hours: 36
  design_runs:
    max_concurrent: 3
    t3_project: naturally-inked
    provider: claudeAgent
    model: claude-opus-5-5
    options: {effort: medium}
  messages:
    reminder: common-copy/my-reminder.md
"""
    custom = Settings.from_text(PATH, text).custom_designs

    assert (custom.reply_within_hours, custom.print_anyway_after_hours) == (12, 36)
    assert custom.design_runs.max_concurrent == 3
    assert custom.design_runs.options == {"effort": "medium"}
    assert custom.messages["reminder"] == "common-copy/my-reminder.md"
    assert custom.messages["proof"] == "common-copy/buyer-message-proof.md"


def test_the_extra_revision_price_is_written_in_us_dollars_or_cleared() -> None:
    text = "custom_designs:\n  free_revisions: 3\n  extra_revision_price: 4.5\n"

    custom = Settings.from_text(PATH, text).custom_designs

    assert (custom.free_revisions, str(custom.extra_revision_price)) == (3, "4.5")
    cleared = Settings.from_text(PATH, "custom_designs:\n  extra_revision_price: null\n")
    assert cleared.custom_designs.extra_revision_price is None


def test_printing_anyway_before_the_stated_reply_time_is_refused() -> None:
    text = "custom_designs:\n  reply_within_hours: 48\n  print_anyway_after_hours: 24\n"

    with pytest.raises(ConfigLoadError, match="print_anyway_after_hours"):
        Settings.from_text(PATH, text)


def test_printing_anyway_at_the_stated_reply_time_is_allowed() -> None:
    text = "custom_designs:\n  reply_within_hours: 24\n  print_anyway_after_hours: 24\n"

    assert Settings.from_text(PATH, text).custom_designs.print_anyway_after_hours == 24


@pytest.mark.parametrize(
    ("line", "key"),
    [
        ("reply_within_hours: 0", "custom_designs.reply_within_hours"),
        ("free_revisions: -1", "custom_designs.free_revisions"),
        ("extra_revision_price: 0", "custom_designs.extra_revision_price"),
        ("extra_revision_price: 4.995", "custom_designs.extra_revision_price"),
        ("design_runs: {max_concurrent: 0}", "custom_designs.design_runs.max_concurrent"),
        ("messages: {thank-you: common-copy/thanks.md}", "custom_designs.messages.thank-you"),
        ("messages: {proof: listings/take-a-hike/listing.yaml}", "under common-copy/"),
        ("colour: red", "custom_designs.colour"),
        ("providers: []", "custom_designs.providers"),
        ("providers: [kie, kie]", "custom_designs.providers"),
        ("providers: [midjourney]", "custom_designs.providers.0"),
        ("kittl_reserve_per_day: -1", "custom_designs.kittl_reserve_per_day"),
        ("kittl_reserve_per_day: 2.5", "custom_designs.kittl_reserve_per_day"),
    ],
)
def test_a_bad_value_is_refused(line: str, key: str) -> None:
    with pytest.raises(ConfigLoadError, match=re.escape(key)):
        Settings.from_text(PATH, "custom_designs:\n  " + line + "\n")


def test_the_upscaler_model_is_one_the_pinned_release_ships() -> None:
    def model(name: str) -> str:
        text = f"custom_designs:\n  upscaler:\n    model: {name}\n"
        return Settings.from_text(PATH, text).custom_designs.upscaler.model

    assert model("realesrgan-x4plus-anime") == "realesrgan-x4plus-anime"
    with pytest.raises(ConfigLoadError, match=re.escape("custom_designs.upscaler.model")):
        model("ultrasharp-4x")
