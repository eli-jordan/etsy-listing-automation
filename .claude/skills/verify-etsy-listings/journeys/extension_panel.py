"""Studio assist on synthetic Etsy pages: the popup connects to the run's app and lists the
orders waiting on the seller, and on a conversation fixture for Hannah's order the chip in
Etsy's reply toolbar opens the tray with her proof. Needs ``launch --extension``.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/extension_panel.py

The conversation page is ``src/browser-extension/chrome/src/etsy/fixtures/conversation.html``
answered for an etsy.com URL by the journey's route; Chromium also resolves every Etsy host
to nothing, so no request reaches Etsy.
"""

from __future__ import annotations

import json
from typing import Any

RECEIPT = 4271093384
CONVERSATION = "https://www.etsy.com/messages/1234567890"
FIXTURE_MESSAGE = "Just ordered the western tee"
"""The buyer's line in the conversation fixture, which the seed's events don't have."""


def run(j: Any) -> None:
    from journey_kit import ETSY_FIXTURES, EXTENSION_ID  # noqa: PLC0415 -- the runner's module

    j.check(j.state.extension_dir, "the run loaded the extension (launch --extension)")
    context = j.page.context

    popup = context.new_page()
    popup.goto(f"chrome-extension://{EXTENSION_ID}/popup.html")
    panel = popup.get_by_role("region", name="Studio assist")
    panel.get_by_text("Connected to", exact=False).wait_for()
    panel.get_by_text("Waiting on you", exact=False).wait_for()
    j.check(popup.get_by_label("App URL").input_value() == j.state.url, "App URL is the run's app")
    j.snap("01-popup", popup)
    j.shot("01-popup", popup)
    popup.close()

    j.check(FIXTURE_MESSAGE not in _conversation(j), "the seed doesn't hold the fixture's message")
    j.etsy_fixture(context, CONVERSATION, ETSY_FIXTURES / "conversation.html")
    page = context.new_page()
    page.goto(CONVERSATION)
    # Etsy's reply box is recognised, so Studio assist is a chip in its toolbar that opens a
    # tray above the box (a floating panel is only the fallback).
    chip = page.get_by_role("button", name="Studio assist: Pick a proof")
    chip.wait_for()
    if chip.get_attribute("aria-expanded") != "true":
        chip.click()
    page.get_by_text(f"#{RECEIPT}", exact=True).wait_for()  # the tray's order number
    page.get_by_role("img", name=f"proof-{RECEIPT}.png").wait_for()
    page.get_by_role("button", name="Insert proof").wait_for()
    j.snap("02-tray", page)
    j.shot("02-tray", page)
    j.wait_until(
        lambda: FIXTURE_MESSAGE in _conversation(j),
        "opening the conversation captured its messages",
    )
    page.close()


def _conversation(j: Any) -> str:
    """The receipt's stored conversation as text, empty before anything is stored."""
    try:
        return json.dumps(j.conversation(RECEIPT))
    except OSError:
        return ""
