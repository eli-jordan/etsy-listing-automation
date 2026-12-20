"""AI Mode on the custom listing with the real AI copy providers (the signed-in Codex, Claude
or Grok CLIs): one run, and its title, tag and lead suggestions appear without changing the
listing. Real runs only; spends the seller's AI plans, not money.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/real_ai_mode.py
"""

from __future__ import annotations

from typing import Any

import real_steps

LISTING = "take-a-hike"
AI_MS = 20 * 60 * 1000


def run(j: Any) -> None:
    real_steps.require_real(j)
    page = j.page
    before = j.listing(LISTING)["etsy"]
    j.goto(f"/listings/{LISTING}")
    page.locator(".tabs .line-tab", has_text="Listing Details").click()
    ai = page.get_by_role("button", name="AI Mode")
    j.wait_until(ai.is_enabled, "AI Mode is ready (a sample and a ready provider)")
    ai.click()
    j.shot("01-ai-running")
    for drawer in ("title", "tag", "description lead"):
        page.get_by_role("region", name=f"{drawer} AI suggestions").wait_for(timeout=AI_MS)
    j.snap("02-suggestions")
    j.shot("02-suggestions", full=True)
    j.check(j.listing(LISTING)["etsy"] == before, "listing.yaml unchanged until accepted")
    proposals = [p.relative_to(j.workspace).as_posix() for p in j.workspace.rglob("*proposal*")]
    j.note(f"proposal files in the run's workspace: {proposals}")
