"""On the stock listing the run deployed (real_deploy_draft.py first): Designed per order is
locked, and Mark for deletion shows Pending delete, then Undo clears it. Real runs only.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/real_lock_and_mark.py
"""

from __future__ import annotations

import re
from typing import Any

import real_steps

LISTING = "take-a-hike-classic"


def run(j: Any) -> None:
    real_steps.require_real(j)
    remote = real_steps.lock_remote(j, LISTING)
    j.check(remote.get("printify_product_id"), "deployed first (real_deploy_draft.py)")
    page = j.page
    j.goto(f"/listings/{LISTING}")
    switch = page.get_by_role("radiogroup", name="Where the design comes from")
    j.check(switch.get_by_role("radio", name="Designed per order").is_disabled(), "the lock holds")
    j.shot("01-design-locked")

    actions = page.get_by_role("group", name="Actions")
    actions.get_by_role("button", name="Mark for deletion").click()
    confirm = page.get_by_role("dialog")
    if confirm.count():
        confirm.get_by_role("button", name=re.compile("Mark|Delete")).last.click()
    page.get_by_text("Pending delete", exact=False).first.wait_for()
    j.wait_until(lambda: j.listing(LISTING).get("lifecycle"), "listing.yaml: lifecycle set")
    j.note(f"lifecycle: {j.listing(LISTING).get('lifecycle')}")
    j.snap("02-pending-delete")
    j.shot("02-pending-delete")
    actions.get_by_role("button", name=re.compile("^Undo mark")).click()
    j.wait_until(lambda: not j.listing(LISTING).get("lifecycle"), "listing.yaml: lifecycle cleared")
    j.shot("03-undone")
