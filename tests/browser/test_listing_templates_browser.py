"""Browser tests for the Listing templates page and how a template gets
there (batch plan PR 1, PR 6): the listing editor, the *name it* state, the
listing-templates and staging endpoints and the files they write, together in
a real browser.

* Create listing template -> name it -> the card appears on the Listing
  templates page, asserted on the ``template.yaml`` the UI actually wrote.
* Delete from the template editor's action row removes the template's
  folder and lands back on the Listing templates page.
* Dropping PNGs on a card lands on staging with that template chosen,
  skipping New batch (UI doc §2).
* On a phone a card opens the template, whose round Start batch pin opens New
  batch with it chosen (phone editor plan PR 8).
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

from etsy_listings.core.workspace.workspace import Workspace

from tests.support.batches import LISTING_TEMPLATE, a_listing_template, png
from tests.support.browser import origin
from tests.support.mobile import assert_mobile_page_fits

pytestmark = pytest.mark.browser


def test_create_a_listing_template_from_a_listing(page, workspace_root: Path) -> None:
    page.goto(f"{origin(page)}/listings/take-a-hike")

    page.get_by_role("button", name="Create listing template").click()

    # No dialog (UI doc §1): the draft opens straight away, unsaved, with the
    # name field focused, and nothing is on disk yet.
    name = page.get_by_label("Template name")
    name.wait_for(state="visible")
    assert page.get_by_text("Not saved — name this template to save it").is_visible()
    assert not (workspace_root / "listing-templates").exists()

    name.fill("heavyweight-tee")
    name.press("Enter")

    # Naming it writes it, and the editor stays open on it by name (PR 6).
    page.wait_for_url("**/listing-templates/heavyweight-tee")
    # The path is in the auto-save chip's card (UI doc, *The editor head*).
    page.get_by_role("button", name=re.compile("^Saved ")).click()
    page.get_by_text("listing-templates/heavyweight-tee/template.yaml").wait_for()
    page.locator(".page-head__crumb", has_text="Listing templates").click()

    card = page.locator("article.bc-card", has_text="heavyweight-tee")
    card.wait_for(state="visible")
    assert "4 colours" in card.inner_text()
    assert page.get_by_text("1 template").is_visible()

    written = yaml.safe_load(
        (workspace_root / "listing-templates" / "heavyweight-tee" / "template.yaml").read_text(
            encoding="utf-8"
        )
    )
    assert written["colors"] == ["black", "blue-jean", "ivory", "moss"]
    assert "design" not in written
    assert "brief" not in written


def test_dropping_pngs_on_a_card_stages_them_and_the_editor_deletes_the_template(
    page, workspace_root: Path
) -> None:
    a_listing_template(Workspace.discover(root_override=workspace_root))
    folder = workspace_root / "listing-templates" / LISTING_TEMPLATE
    assert folder.is_dir()
    page.goto(f"{origin(page)}/listing-templates")
    card = page.locator("article.bc-card", has_text=LISTING_TEMPLATE)
    card.wait_for()

    # A drag's files, as the browser hands them to the drop handlers.
    transfer = page.evaluate_handle(
        """(designs) => {
            const transfer = new DataTransfer();
            for (const [name, bytes] of designs) {
                transfer.items.add(new File([new Uint8Array(bytes)], name, { type: "image/png" }));
            }
            return transfer;
        }""",
        [["night-hike.png", list(png(1))], ["cedar-trail.png", list(png(2))]],
    )
    card.dispatch_event("dragenter", {"dataTransfer": transfer})
    assert card.get_by_text("Drop to stage 2 PNGs").is_visible()
    card.dispatch_event("drop", {"dataTransfer": transfer})

    page.wait_for_url("**/batches/staging/*")
    page.get_by_role("heading", name="Review 2 designs").wait_for()
    assert page.locator("strong", has_text=LISTING_TEMPLATE).is_visible()

    page.goto(f"{origin(page)}/listing-templates/{LISTING_TEMPLATE}")
    page.get_by_role("group", name="Actions").get_by_role("button", name="Delete").click()
    page.get_by_role("dialog").get_by_role("button", name="Delete").click()

    page.wait_for_url("**/listing-templates")
    assert not folder.exists()


def _middle(box: dict) -> float:
    return box["y"] + box["height"] / 2


def test_a_phone_opens_a_template_from_its_card_and_starts_a_batch_from_its_pin(
    phone_page, workspace_root: Path
) -> None:
    a_listing_template(Workspace.discover(root_override=workspace_root))
    page = phone_page
    page.goto(f"{origin(page)}/listing-templates")
    card = (
        page.get_by_role("list", name="Listing templates")
        .get_by_role("listitem")
        .filter(has_text=LISTING_TEMPLATE)
    )
    card.get_by_role("link", name="Start batch").wait_for(state="visible")
    assert_mobile_page_fits(page)

    # Every ⋯ opens the same glass menu, and a card's opens by that card's ⋯.
    more = card.get_by_role("button", name="More actions")
    trigger = more.bounding_box()
    more.tap()
    menu = page.get_by_role("dialog", name=LISTING_TEMPLATE).locator(".head-more-sheet")
    menu.get_by_role("button", name="Clone").wait_for(state="visible")
    page.wait_for_timeout(400)  # the glass pop's scale settles
    top = menu.bounding_box()["y"]
    assert abs(top - (trigger["y"] + trigger["height"])) < 60
    page.keyboard.press("Escape")
    menu.wait_for(state="hidden")

    card.get_by_role("link", name=f"Open {LISTING_TEMPLATE}").tap()
    page.wait_for_url(f"**/listing-templates/{LISTING_TEMPLATE}")
    page.get_by_role("list", name="Sections").wait_for(state="visible")
    assert page.get_by_text("Listing template", exact=True).is_visible()

    # Plan P5: Start batch where a listing has Deploy, on one line with ⋯ and left of it.
    start = page.get_by_role("group", name="Template actions").get_by_role(
        "button", name="Start batch"
    )
    pin = start.bounding_box()
    more = page.get_by_role("button", name="More actions").bounding_box()
    assert abs(_middle(pin) - _middle(more)) < 4
    assert pin["x"] + pin["width"] <= more["x"]

    start.tap()
    page.wait_for_url(f"**/batches/new?template={LISTING_TEMPLATE}")
    chosen = page.get_by_role("radiogroup", name="Listing template").get_by_role(
        "radio", checked=True
    )
    chosen.wait_for(state="visible")
    assert LISTING_TEMPLATE in chosen.inner_text()
