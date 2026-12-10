"""Browser test for the listings UI (phase 5): the one thing no other layer
covers -- that the React app, the FastAPI listings endpoints and the real
filesystem work *together* in a browser. One full create -> edit -> autosave
sequence, asserted on the `listing.yaml` the UI actually wrote.

Runs against the built SPA served by FastAPI (see `conftest.py`), and skips
cleanly when playwright or its chromium build is missing.
"""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml

from tests.support.browser import editor_tab, listing_yaml, open_listing, origin, wait_for_listing

pytestmark = pytest.mark.browser


def _write_pricing_plan(workspace_root: Path) -> None:
    path = workspace_root / "pricing-plans" / "tee-basic.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        yaml.safe_dump(
            {
                "garment_profile": "comfort-colors-1717",
                "prices": {"S": "249 NOK", "M": "249 NOK"},
                "price_overrides": {},
            }
        ),
        encoding="utf-8",
    )


def test_create_name_and_autosave_a_listing(page, workspace_root: Path) -> None:
    """`+ New listing` opens the editor on nothing, and the listing appears on
    disk the moment it has a name.

    It used to need a price source as well, and this test asserted that: the
    file stayed missing while the head explained what was in the way. That was
    the one incompleteness out of eight that withheld the file rather than
    only the deploy.
    """
    _write_pricing_plan(workspace_root)

    page.goto(f"{origin(page)}/listings")
    page.get_by_role("button", name="+ New listing").click()

    # There is no create *form* -- this is the editor, on a draft the server
    # built (`GET /api/listing-draft`) with nothing chosen. Waiting for the
    # garment-profile select proves that fetch landed and the tabs are live on
    # a listing that does not exist.
    page.get_by_label("Garment profile").wait_for(state="visible")
    assert not (workspace_root / "listings" / "wildflower-crew").exists()

    # Everything still to pick is in the banner, which is the only way an
    # unsaved listing can be told what it is missing.
    issues_text = page.locator(".issues").inner_text().lower()
    assert "garment profile" in issues_text
    assert "design" in issues_text

    page.get_by_label("Listing name").fill("wildflower-crew")
    page.get_by_label("Listing name").press("Enter")

    # Naming it wrote it, with no garment profile, no design, no colours and
    # no price source. All four are still in the banner, where they block
    # deploying it.
    page.wait_for_url("**/listings/wildflower-crew")
    page.get_by_role("heading", name="wildflower-crew").wait_for(state="visible")
    written = listing_yaml(workspace_root, "wildflower-crew")
    assert written["pricing_plan"] is None
    assert written["media"] == []
    assert "pricing plan" in page.locator(".issues").inner_text().lower()

    # And a price source is an ordinary edit from here, not a second create.
    editor_tab(page, "Pricing").click()
    page.get_by_label("Plan", exact=True).select_option(label="tee-basic")
    wait_for_listing(
        page,
        workspace_root,
        lambda written: written.get("pricing_plan") == "pricing-plans/tee-basic.yaml",
        "wildflower-crew",
    )

    # And from here it is an ordinary listing: autosave patches it.
    editor_tab(page, "Variants").click()
    page.get_by_label("Garment profile").select_option("comfort-colors-1717")
    wait_for_listing(
        page,
        workspace_root,
        lambda written: written.get("garment_profile") == "comfort-colors-1717",
        "wildflower-crew",
    )


def test_a_colour_switched_off_stays_off_then_a_rename_moves_the_listing(
    page, workspace_root: Path
) -> None:
    """The bug this covers: the switch snapped straight back on.

    `colors:` alone failed `listing.yaml`'s own validator server-side, which
    answers 200 with the listing *unchanged* -- so the editor re-rendered the
    colour as enabled and the reason never reached the screen. It needs the
    whole stack to reproduce (real validator, real autosave, real file), which
    is exactly what this layer is for.
    """
    cached = workspace_root / ".cache" / "renders" / "take-a-hike" / "flat-lay-01"
    cached.mkdir(parents=True, exist_ok=True)
    (cached / "black.png").write_bytes(b"not really a png")
    open_listing(page)

    switch = page.get_by_role("switch", name="moss")
    # Waiting on the PATCH itself, not on the "Autosaved" caption: that
    # caption is also the *settled* state, so it is already true before the
    # 800ms debounce has fired and reading the file on it would be a race.
    with page.expect_response(
        lambda r: r.url.endswith("/api/listings/take-a-hike") and r.request.method == "PATCH"
    ):
        switch.click()

    saved = listing_yaml(workspace_root, "take-a-hike")
    assert "moss" not in saved["colors"]
    # The mockup that referenced it went with it -- an image for a variant
    # that no longer exists is what the server would have refused.
    assert not any(
        isinstance(entry, dict) and entry.get("colour") == "moss" for entry in saved["media"]
    )

    # Renaming moves the listing's directory and its render cache.
    page.get_by_role("heading", name="take-a-hike").dblclick()
    name = page.get_by_label("Listing name")
    name.fill("hike-away")
    name.press("Enter")

    page.wait_for_url("**/listings/hike-away")
    page.get_by_role("heading", name="hike-away").wait_for(state="visible")
    assert not (workspace_root / "listings" / "take-a-hike").exists()
    assert (workspace_root / "listings" / "hike-away" / "listing.yaml").is_file()
    moved = workspace_root / ".cache" / "renders" / "hike-away" / "flat-lay-01" / "black.png"
    assert moved.read_bytes() == b"not really a png"


def test_the_shade_buttons_need_a_profile_that_classifies_its_colours(
    page, workspace_root: Path
) -> None:
    """Dark/Light are driven by the garment profile's light/dark map, and a
    profile that declares none gives them nothing to act on -- so they are
    not offered at all, rather than offered and silently doing nothing."""
    profile = workspace_root / "garment-profiles" / "comfort-colors-1717.yaml"
    document = yaml.safe_load(profile.read_text(encoding="utf-8"))
    profile.write_text(yaml.safe_dump({**document, "colors": {}}), encoding="utf-8")

    open_listing(page)
    page.get_by_role("switch", name="moss").wait_for(state="visible")

    # Exact: the design strip's "Use different designs on light & dark shirts" is
    # a button whose name contains the word too.
    assert page.get_by_role("button", name="Dark", exact=True).count() == 0
    assert page.get_by_role("button", name="Light", exact=True).count() == 0
