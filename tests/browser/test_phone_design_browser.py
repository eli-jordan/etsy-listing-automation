"""The Design section on a phone (plan PR 6; spec R6; interactions *Design*): the split into
light and dark shirts, a slot's design picked from the picker sheet, the colour chips that
show the one design on each shirt, and the ask before a listing designs per order."""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Any

import pytest

from tests.support.browser import listing_yaml, origin, wait_for_listing
from tests.support.builders import edit_listing
from tests.support.mobile import assert_mobile_page_fits

pytestmark = pytest.mark.browser

HIKE = "designs/take-a-hike.png"
LIGHT_INK = "designs/light-ink.png"


def _open_design(page: Any) -> None:
    """The listing's sections, then the Design section by its row."""
    page.goto(f"{origin(page)}/listings/take-a-hike")
    page.get_by_role("list", name="Sections").wait_for(state="visible")
    page.locator(".section-row", has_text=re.compile(r"^Design")).first.click()
    page.get_by_role("heading", name="Design").wait_for(state="visible")
    page.get_by_role("radiogroup", name="Where the design comes from").wait_for(state="visible")


def test_the_split_turns_on_and_a_dark_design_is_picked_from_the_sheet(
    phone_page: Any, workspace_root: Path
) -> None:
    page = phone_page
    shutil.copy(workspace_root / HIKE, workspace_root / LIGHT_INK)
    _open_design(page)

    page.get_by_role("switch", name="Different designs on light & dark shirts").click()
    wait_for_listing(
        page, workspace_root, lambda d: d.get("design") == {"on-light": HIKE, "on-dark": HIKE}
    )
    dark = page.get_by_role("region", name="For dark shirts")
    dark.get_by_role("list", name="Prints on").wait_for(state="visible")
    assert_mobile_page_fits(page)

    dark.get_by_role("button", name="Change design for dark shirts").click()
    sheet = page.get_by_role("dialog", name="Design for dark shirts")
    sheet.wait_for(state="visible")
    assert sheet.get_by_text("Recent designs shown on Black", exact=True).is_visible()
    sheet.get_by_role("button", name=re.compile(r"^light-ink")).click()
    sheet.wait_for(state="detached")

    wait_for_listing(
        page,
        workspace_root,
        lambda d: d.get("design") == {"on-light": HIKE, "on-dark": LIGHT_INK},
    )
    assert "light-ink" in dark.inner_text()
    assert "take-a-hike" in page.get_by_role("region", name="For light shirts").inner_text()


def test_a_colour_chip_shows_the_one_design_on_that_shirt(phone_page: Any) -> None:
    page = phone_page
    _open_design(page)

    chips = page.get_by_role("group", name="Shirt colours").get_by_role("button")
    chips.first.wait_for(state="visible")
    assert chips.first.get_attribute("aria-pressed") == "true"
    last = chips.last
    name = (last.get_attribute("aria-label") or "").removeprefix("See it on ")
    last.click()
    assert last.get_attribute("aria-pressed") == "true"
    assert chips.first.get_attribute("aria-pressed") == "false"
    region = page.get_by_role("region", name="For all shirts")
    assert region.get_by_text(f"See it on {name}", exact=True).is_visible()
    assert_mobile_page_fits(page)


def test_designed_per_order_asks_first_and_cancel_changes_nothing(
    phone_page: Any, workspace_root: Path
) -> None:
    page = phone_page
    _open_design(page)
    source = page.get_by_role("radiogroup", name="Where the design comes from")

    source.get_by_role("radio", name="Designed per order").click()
    ask = page.get_by_role("dialog", name="Design each order?")
    ask.wait_for(state="visible")
    assert "The current design becomes the style reference." in ask.inner_text()
    ask.get_by_role("button", name="Cancel").click()
    ask.wait_for(state="detached")

    assert source.get_by_role("radio", name="Design file").get_attribute("aria-checked") == "true"
    page.wait_for_timeout(500)
    assert listing_yaml(workspace_root).get("kind", "stock") == "stock"


def test_the_source_tabs_are_quiet_and_per_order_has_one_way_to_customisation(
    phone_page: Any, workspace_root: Path
) -> None:
    page = phone_page
    _open_design(page)
    source = page.get_by_role("radiogroup", name="Where the design comes from")
    on = source.get_by_role("radio", name="Design file")
    # The chosen tab is a light pill in the text's ink, not the accent fill.
    assert on.get_attribute("aria-checked") == "true"
    ink = page.evaluate("getComputedStyle(document.body).color")
    assert on.evaluate("el => getComputedStyle(el).color") == ink
    accent = page.evaluate(
        """() => {
            const probe = document.createElement("i");
            probe.style.color = "var(--color-accent)";
            document.body.append(probe);
            const colour = getComputedStyle(probe).color;
            probe.remove();
            return colour;
        }"""
    )
    assert on.evaluate("el => getComputedStyle(el).backgroundColor") != accent

    edit_listing(workspace_root, kind="custom", custom={"questions": []})
    _open_design(page)
    page.get_by_text("A design made from the buyer’s photo").wait_for(state="visible")
    assert page.get_by_role("list", name="Set up").count() == 0
    assert page.get_by_role("button", name="Style reference").count() == 0
    page.get_by_role("button", name="Set up in Customisation").wait_for(state="visible")
    assert_mobile_page_fits(page)
