"""Steps the real-run journeys share: deploy and apply a listing, set up the run's T3 project
from Admin, delete the run's own Etsy draft through the API, read the run's ledgers."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import real

from etsy_listings.core.application.dependencies import DEFAULT_CLIENTS

DEPLOY_MS = 15 * 60 * 1000
"""Printify uploads, the publish to Etsy and image uploads take minutes."""
STUCK = re.compile(
    "The plan couldn’t be built|Nothing can run until the blocked step|There is nothing to apply"
)
"""The deploy page's words for a plan that will not apply (DeployHead, ApplyFooter)."""


def require_real(j: Any) -> None:
    j.check(j.state.mode == "real", "a real run (launch without --fake)")


def lock_remote(j: Any, listing: str) -> dict[str, Any]:
    path = j.workspace / "listings" / listing / "state.lock.json"
    return json.loads(path.read_bytes()).get("remote", {}) if path.exists() else {}


def plan(j: Any, listing: str) -> Any:
    """The listing's deploy view with a fresh plan; returns the page."""
    page = j.page
    j.goto(f"/listings/{listing}/deploy")
    again = page.get_by_role("button", name="Plan again")
    if again.count() and again.is_visible():
        again.click()
    return page


def apply_plan(j: Any) -> None:
    page = j.page
    apply = page.get_by_role("button", name=re.compile("^Apply"))
    stuck = page.get_by_text(STUCK)
    j.wait_until(
        lambda: apply.is_enabled() or stuck.count(), "the plan finished", seconds=DEPLOY_MS / 1000
    )
    j.check(not stuck.count(), f"the plan can be applied: {stuck.all_inner_texts()}")
    apply.click()
    page.get_by_text("Deployed.", exact=True).wait_for(timeout=DEPLOY_MS)


def deploy(j: Any, listing: str, name: str) -> dict[str, Any]:
    plan(j, listing)
    apply_plan(j)
    j.snap(name)
    j.shot(name, full=True)
    remote = lock_remote(j, listing)
    j.note(f"{listing} lockfile remote ids: {remote}")
    return remote


def ensure_t3_ready(j: Any) -> None:
    """Admin → Custom designs → Design agent: Set up when the run's project needs it."""
    page = j.page
    j.goto("/admin?section=custom")
    page.get_by_role("tab", name=re.compile("^Design agent")).click()
    status = page.get_by_role("status").filter(has_text=re.compile("Ready|Needs setup"))
    status.wait_for()
    if "Needs setup" in status.inner_text():
        page.get_by_role("button", name="Set up").click()
    page.get_by_role("status").filter(has_text="Ready").wait_for(timeout=120_000)


def real_etsy(j: Any) -> Any:
    """The real Etsy listing client behind the run's guard: it deletes only the run's own."""
    real.never_refresh_sign_in()
    ledger = real.Ledger(Path(j.state.evidence))
    return real.EtsyListingGuard(DEFAULT_CLIENTS.etsy_listing(j.workspace), ledger)


def ledger_lines(j: Any) -> list[dict[str, Any]]:
    path = Path(j.state.evidence) / real.LEDGER
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    return [json.loads(line) for line in lines if line.strip()]


def run_ledgers(folder: Path) -> list[dict[str, Any]]:
    """Every design-run generation the skill reserved under ``folder``."""
    entries: list[dict[str, Any]] = []
    for ledger in folder.rglob("ledger.jsonl"):
        lines = ledger.read_text(encoding="utf-8").splitlines()
        entries += [json.loads(line) | {"run": ledger.parent.name} for line in lines if line]
    return entries
