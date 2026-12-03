"""Studio assist on synthetic Etsy pages: the popup connects to the run's app, and the panel
appears on a conversation fixture for Hannah's order. Needs ``launch --extension``.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/extension_panel.py

The conversation page is ``src/browser-extension/chrome/src/etsy/fixtures/conversation.html``
answered for an etsy.com URL by the journey's route; Chromium also resolves every Etsy host
to nothing, so no request reaches Etsy.
"""

from __future__ import annotations

from typing import Any

RECEIPT = 4271093384
CONVERSATION = "https://www.etsy.com/messages/1234567890"


def run(j: Any) -> None:
    from journey_kit import ETSY_FIXTURES, EXTENSION_ID  # noqa: PLC0415 -- the runner's module

    j.check(j.state.extension_dir, "the run loaded the extension (launch --extension)")
    context = j.page.context

    popup = context.new_page()
    popup.goto(f"chrome-extension://{EXTENSION_ID}/popup.html")
    panel = popup.get_by_role("region", name="Studio assist")
    panel.get_by_text("Connected to", exact=False).wait_for()
    j.check(popup.get_by_label("App URL").input_value() == j.state.url, "App URL is the run's app")
    j.snap("01-popup", popup)
    j.shot("01-popup", popup)
    popup.close()

    j.etsy_fixture(context, CONVERSATION, ETSY_FIXTURES / "conversation.html")
    page = context.new_page()
    page.goto(CONVERSATION)
    assist = page.get_by_role("region", name="Studio assist")
    assist.get_by_text("Connected", exact=True).wait_for()
    assist.get_by_text(f"Order #{RECEIPT}").wait_for()
    j.snap("02-panel", page)
    j.shot("02-panel", page)
    j.wait_until(
        lambda: "buyer_message" in _events(j), "the panel captured the thread into events.jsonl"
    )
    page.close()


def _events(j: Any) -> str:
    return (j.workspace / "orders" / str(RECEIPT) / "events.jsonl").read_text(encoding="utf-8")
