"""Deploy the stock listing to the real shop as an Etsy draft: title it, plan, apply, and read
the Printify product and Etsy draft ids back from its lockfile. Real runs only. Cleanup
deletes both (``evidence/real-cleanup.txt`` says so).

    verify.py journey .claude/skills/verify-etsy-listings/journeys/real_deploy_draft.py
"""

from __future__ import annotations

import json
import re
from typing import Any

LISTING = "take-a-hike-classic"
TITLE = "verify-etsy-listings test draft - safe to delete"
LEAD = "A test draft made by an automated check. It is deleted when the check ends."
STUCK = re.compile(
    "The plan couldn’t be built|Nothing can run until the blocked step|There is nothing to apply"
)
"""The deploy page's words for a plan that will not apply (DeployHead, ApplyFooter)."""
REAL_SECONDS = 15 * 60 * 1000
"""Uploads to Printify, the publish to Etsy and the image uploads take minutes."""


def run(j: Any) -> None:
    j.check(j.state.mode == "real", "a real run (launch without --fake)")
    page = j.page
    j.goto(f"/listings/{LISTING}")
    page.locator(".tabs .line-tab", has_text="Listing Details").click()
    page.locator("#details-title").fill(TITLE)
    page.locator("#details-description-lead").fill(LEAD)
    page.locator("#details-description-lead").blur()
    j.wait_until(lambda: j.listing(LISTING)["etsy"]["title"] == TITLE, "listing.yaml: the title")
    j.wait_until(
        lambda: j.listing(LISTING)["etsy"]["description"]["lead"] == LEAD, "listing.yaml: the lead"
    )

    page.get_by_role("button", name="Deploy changes →").click()
    apply = page.get_by_role("button", name="Apply")
    stuck = page.get_by_text(STUCK)
    j.wait_until(
        lambda: apply.is_enabled() or stuck.count(),
        "the real plan finished",
        seconds=REAL_SECONDS / 1000,
    )
    j.check(not stuck.count(), f"the plan can be applied: {stuck.all_inner_texts()}")
    j.snap("01-real-plan")
    j.shot("01-real-plan", full=True)
    apply.click()
    page.get_by_text("Deployed.", exact=True).wait_for(timeout=REAL_SECONDS)
    j.snap("02-deployed")
    j.shot("02-deployed", full=True)

    lock = json.loads((j.workspace / "listings" / LISTING / "state.lock.json").read_bytes())
    remote = lock.get("remote", {})
    j.note(f"lockfile remote ids: {remote}")
    j.check(remote.get("printify_product_id"), "a real Printify product")
    j.check(remote.get("etsy_listing_id"), "a real Etsy draft")
    ledger = (j.evidence.parent / "real-ledger.jsonl").read_text(encoding="utf-8")
    j.note(f"real ledger:\n{ledger}")
