"""Every seeded order: its group on the Custom orders page, and its order page's status tag,
Next step heading and buttons, each with a snapshot and screenshot. Read-only.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/order_statuses.py
"""

from __future__ import annotations

from typing import Any

GROUPS = ("Needs you", "Waiting", "Done")


def run(j: Any) -> None:
    from seed import RECEIPTS  # noqa: PLC0415 -- the runner puts scripts/ on sys.path

    page = j.page
    j.goto("/orders")
    page.get_by_role("region", name="Needs you").wait_for()
    for status, receipt in RECEIPTS.items():
        j.note(f"{status} #{receipt}: listed under {_group(page, receipt)}")
    j.snap("00-orders")
    j.shot("00-orders", full=True)

    for n, (status, receipt) in enumerate(RECEIPTS.items(), start=1):
        j.goto(f"/orders/{receipt}")
        page.get_by_role("heading", name=f"#{receipt}").wait_for()
        card = page.get_by_role("region", name="Next step")
        heading = card.get_by_role("heading").first.inner_text()
        buttons = [b.inner_text() for b in card.get_by_role("button").all() if b.is_visible()]
        j.note(f"{status} #{receipt}: h2 {heading!r}; buttons {buttons}")
        name = f"{n:02d}-{status.lower().replace(' ', '-')}"
        j.snap(name)
        j.shot(name)


def _group(page: Any, receipt: int) -> str:
    for group in GROUPS:
        region = page.get_by_role("region", name=group)
        if region.count() and region.get_by_text(f"#{receipt}").count():
            return group
    return "no group shown"
