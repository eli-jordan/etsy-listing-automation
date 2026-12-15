"""A custom listing's Buyer messages tab through the built SPA: a common-copy file's edit
lands in ``common-copy/``, and text written for the listing lands in its ``custom.messages``."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.application.buyer_messages import BUYER_MESSAGES
from etsy_listings.core.application.message_files import write_missing_defaults

from tests.support.browser import eventually, listing_yaml, open_listing
from tests.support.builders import edit_listing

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
