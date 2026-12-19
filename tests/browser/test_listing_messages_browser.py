"""A custom listing's Buyer messages tab through the built SPA: a common-copy file's edit
lands in ``common-copy/``, and text written for the listing lands in its ``custom.messages``."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.application.buyer_messages import BUYER_MESSAGES
from etsy_listings.core.application.message_files import write_missing_defaults

from tests.support.browser import eventually, listing_yaml, open_listing
from tests.support.builders import edit_listing, write_sample
from tests.support.mobile import assert_mobile_page_fits

pytestmark = pytest.mark.browser

PROOF = "common-copy/buyer_messages/default-proof.md"
QUESTIONS = [
    {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"},
    {"id": "name", "type": "text", "label": "Name on the shirt", "fills": "name"},
]


@pytest.fixture
def custom_root(workspace_root: Path) -> Path:
    edit_listing(workspace_root, kind="custom", design={}, custom={"questions": QUESTIONS})
    write_missing_defaults(BUYER_MESSAGES, workspace_root)
    return workspace_root


def _messages(root: Path) -> dict[str, Any]:
    messages: dict[str, Any] = (listing_yaml(root).get("custom") or {}).get("messages") or {}
    return messages


def test_text_for_this_listing_saves_with_it_and_a_new_common_copy_file_saves_itself(
    page, custom_root: Path
) -> None:
    before = (custom_root / PROOF).read_bytes()
    open_listing(page, tab="Buyer messages")
    page.get_by_role("radiogroup", name="View").get_by_role("radio", name="Edit").click()
    picker = page.locator(".bm-picker .description-source-picker__trigger")
    picker.click()
    page.get_by_role("option", name="Written for this listing").click()
    text = page.get_by_label("Proof text")
    text.fill("Hi {buyer_first_name}\nThe banner reads {name}.")
    text.blur()

    eventually(page, lambda: "banner" in str(_messages(custom_root).get("proof")), "the text")
    assert _messages(custom_root)["proof"] == {
        "text": "Hi {buyer_first_name}\nThe banner reads {name}."
    }
    assert (custom_root / PROOF).read_bytes() == before
    assert page.get_by_text("This listing has no samples yet").is_visible()

    picker.click()
    page.get_by_role("button", name="New common-copy file from this text").click()
    made = custom_root / "common-copy" / "buyer_messages" / "proof-2.md"
    eventually(page, made.is_file, "the new common-copy file")
    # The file is on disk before the page hears back; text typed until then edits the old source.
    picker.filter(has_text="common-copy/buyer_messages/proof-2.md").wait_for()
    text.fill("Hi {buyer_first_name}, here is {name}'s proof.")
    text.blur()

    eventually(page, lambda: "{name}'s proof" in made.read_text(encoding="utf-8"), "the edit")
    assert made.read_text(encoding="utf-8").startswith("---\ntitle: Proof 2\n")
    assert _messages(custom_root) == {"proof": {"ref": "common-copy/buyer_messages/proof-2.md"}}


# Labels long enough that the sample chips can't all fit across a phone.
PETS = ["Tank (French bulldog)", "Mochi (calico cat)", "Salem (black cat)", "Biscuit (beagle)"]


def _assert_fits(page) -> None:
    """No sideways scroll, and the layout viewport is still the phone's: an emulated phone
    widens it to whatever overflows, as an iPhone does, so the page zooms out."""
    sizes = page.evaluate("({inner: innerWidth, scroll: document.documentElement.scrollWidth})")
    assert sizes["inner"] == 390, sizes
    assert sizes["scroll"] <= sizes["inner"], sizes
    assert_mobile_page_fits(page)


def _assert_inside(page, locator) -> None:
    box = locator.bounding_box()
    width = page.evaluate("innerWidth")
    assert box is not None
    assert box["x"] >= 0, (box, width)
    assert box["x"] + box["width"] <= width + 0.5, (box, width)


def test_buyer_messages_fit_a_phone_in_the_list_and_in_one_message(
    phone_page, custom_root: Path
) -> None:
    """The list, then one message in Preview and in Edit, are one column inside a 390px screen:
    the sample chips scroll inside their own row and the file path truncates."""
    for at, pet in enumerate(PETS):
        write_sample(custom_root, f"s{at}", label=pet, proofs={"p1": ("2026-12-01", (200, 90, 40))})
    page = phone_page
    open_listing(page, tab="Buyer messages")
    messages = page.get_by_role("list", name="Buyer messages")
    messages.wait_for(state="visible")
    _assert_fits(page)
    for item in messages.get_by_role("button").all():
        _assert_inside(page, item)

    messages.get_by_role("button").first.click()
    back = page.get_by_role("button", name="All messages")
    back.wait_for(state="visible")
    chips = page.get_by_role("radiogroup", name="Sample order")
    chips.get_by_role("radio", name=PETS[0]).wait_for(state="visible")
    _assert_fits(page)
    for shown in (back, page.get_by_role("heading", level=3), chips, page.locator(".bm-picker")):
        _assert_inside(page, shown)
    assert chips.evaluate("row => row.scrollWidth > row.clientWidth")
    last = chips.get_by_role("radio", name=PETS[-1])
    last.click()
    eventually(page, lambda: last.get_attribute("aria-checked") == "true", "the last sample")

    page.get_by_role("radiogroup", name="View").get_by_role("radio", name="Edit").click()
    path = page.get_by_text("common-copy/buyer_messages/", exact=False).last
    path.wait_for(state="visible")
    _assert_fits(page)
    _assert_inside(page, path)
    _assert_inside(page, page.get_by_role("textbox"))
