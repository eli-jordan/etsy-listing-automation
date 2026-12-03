"""Real Marigold preparation of the seeded one-photo template on the seller's installed worker.
Real runs only; needs `etsy-listings marigold setup` done on this machine
(~/.etsy-listings/marigold/current.json).

    verify.py journey .claude/skills/verify-etsy-listings/journeys/real_marigold.py
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import real_steps

TEMPLATE = "marigold-shirt"
PREPARE_MS = 30 * 60 * 1000


def run(j: Any) -> None:
    real_steps.require_real(j)
    installed = Path(j.state.real_home) / ".etsy-listings" / "marigold" / "current.json"
    j.check(installed.is_file(), f"the Marigold worker is installed ({installed})")
    page = j.page
    j.goto("/templates")
    page.locator(f".template-rail__item[data-template={TEMPLATE}]").click()
    page.get_by_label("Renderer").select_option("marigold")
    j.wait_until(lambda: "marigold" in _config(j), "template.yaml: renderer marigold")
    page.get_by_role("button", name="Prepare template").click()
    j.shot("01-preparing")
    page.locator(".mg-preparation .mg-status").filter(has_text="Ready").wait_for(timeout=PREPARE_MS)
    j.snap("02-prepared")
    j.shot("02-prepared")
    state = page.request.get(j.url(f"/api/templates/{TEMPLATE}/preparation")).json()
    j.note(f"preparation state: {state}")


def _config(j: Any) -> str:
    return (j.workspace / "mockup-templates" / TEMPLATE / "template.yaml").read_text(
        encoding="utf-8"
    )
