"""A custom listing's Buyer messages tab through the built SPA: a shop file's edit lands in
``common-copy/``, and text written for the listing lands in its ``custom.messages``."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.application.buyer_messages import copy_default_buyer_messages

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser

PROOF = "common-copy/buyer_messages/default-proof.md"
QUESTIONS = [
    {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"},
    {"id": "name", "type": "text", "label": "Name on the shirt", "fills": "name"},
]


@pytest.fixture
def custom_root(workspace_root: Path) -> Path:
    edit_listing(workspace_root, kind="custom", design={}, custom={"questions": QUESTIONS})
    copy_default_buyer_messages(workspace_root)
    return workspace_root


def _messages(root: Path) -> dict[str, Any]:
    listing = read_workspace_yaml(root / "listings" / FIXTURE_LISTING / "listing.yaml")
    messages: dict[str, Any] = (listing.get("custom") or {}).get("messages") or {}
    return messages


def _wait(page, check) -> None:
    for _ in range(100):
        if check():
            return
        page.wait_for_timeout(100)
    raise AssertionError("the edit never landed")


def _open(page, server: str) -> None:
    page.goto(f"{server}/listings/{FIXTURE_LISTING}")
    page.locator(".tabs .seg-opt", has_text="Buyer messages").click()
    page.get_by_role("radiogroup", name="View").get_by_role("radio", name="Edit").click()


def test_editing_the_shop_proof_saves_its_file(
    page, custom_root: Path, calibrator_server: str
) -> None:
    _open(page, calibrator_server)
    text = page.get_by_label("Proof text")
    text.fill("Hi {buyer_first_name}, here is {name}'s proof.")
    text.blur()

    _wait(page, lambda: "{name}'s proof" in (custom_root / PROOF).read_text(encoding="utf-8"))
    assert (custom_root / PROOF).read_text(encoding="utf-8").startswith("---\ntitle: Proof\n")
    assert _messages(custom_root) == {}


def test_text_for_this_listing_saves_with_the_listing(
    page, custom_root: Path, calibrator_server: str
) -> None:
    before = (custom_root / PROOF).read_bytes()
    _open(page, calibrator_server)
    page.locator(".bm-picker .description-source-picker__trigger").click()
    page.get_by_role("option", name="Written for this listing").click()
    text = page.get_by_label("Proof text")
    text.fill("Hi {buyer_first_name}\nThe banner reads {name}.")
    text.blur()

    _wait(page, lambda: "banner" in str(_messages(custom_root).get("proof")))
    assert _messages(custom_root)["proof"] == {
        "text": "Hi {buyer_first_name}\nThe banner reads {name}."
    }
    assert (custom_root / PROOF).read_bytes() == before
    assert page.get_by_text("This listing has no samples yet").is_visible()
