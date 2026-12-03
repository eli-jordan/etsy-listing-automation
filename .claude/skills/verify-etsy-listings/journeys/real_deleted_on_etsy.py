"""The custom listing deployed as a real Etsy draft, deleted on Etsy through the API (the
run's own draft only), then both remedies: Create it again (a new draft) and, after a second
delete, Unlink. Real runs only; cleanup deletes the recreated draft.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/real_deleted_on_etsy.py
"""

from __future__ import annotations

from typing import Any

import real_steps

LISTING = "take-a-hike"
DELETED = "This listing was deleted on Etsy."


def run(j: Any) -> None:
    real_steps.require_real(j)
    page = j.page
    first = real_steps.deploy(j, LISTING, "01-deployed")["etsy_listing_id"]
    _delete_on_etsy(j, first)
    real_steps.plan(j, LISTING)
    page.get_by_text(DELETED, exact=True).wait_for(timeout=real_steps.DEPLOY_MS)
    j.snap("02-deleted-callout")
    j.shot("02-deleted-callout", full=True)

    page.get_by_role("button", name="Create it again").click()
    real_steps.apply_plan(j)
    second = real_steps.lock_remote(j, LISTING)["etsy_listing_id"]
    j.check(second != first, f"a new Etsy draft {second} replaced {first}")
    j.shot("03-recreated", full=True)

    _delete_on_etsy(j, second)
    real_steps.plan(j, LISTING)
    page.get_by_text(DELETED, exact=True).wait_for(timeout=real_steps.DEPLOY_MS)
    page.get_by_role("button", name="Unlink").click()
    page.wait_for_url(f"**/listings/{LISTING}")
    lock = j.workspace / "listings" / LISTING / "state.lock.json"
    j.wait_until(lambda: "etsy_listing_id" not in real_steps.lock_remote(j, LISTING), "unlinked")
    j.note(
        f"lockfile after Unlink: {lock.read_text(encoding='utf-8') if lock.exists() else 'gone'}"
    )
    j.shot("04-unlinked")


def _delete_on_etsy(j: Any, listing_id: int) -> None:
    etsy = real_steps.real_etsy(j)
    etsy.delete_listing(int(listing_id))
    j.check(
        int(listing_id) not in etsy.listing_states([int(listing_id)]), f"draft {listing_id} gone"
    )
