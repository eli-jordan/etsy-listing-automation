"""An order blocked on its print file, three ways, each reaching the Printify step for real
and stopping at the guard: Supply a print file (Kim), and Fix with an agent then Print anyway
(Lou). The print file uploads to Printify; creating the order is refused, which blocks the
order with that reason, and nothing is ordered. Real runs only; run real_t3_setup.py first.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/real_print_file.py
"""

from __future__ import annotations

from typing import Any

import real_steps
from PIL import Image, ImageDraw

SUPPLY, ANYWAY = 4271093397, 4271093398
ORDER_STEP_SECONDS = 5 * 60


def run(j: Any) -> None:
    real_steps.require_real(j)
    real_steps.ensure_t3_ready(j)
    supply(j)
    fix_with_agent(j)
    print_anyway(j)
    kinds = [e["kind"] for e in real_steps.ledger_lines(j)]
    j.check("printify_order" not in kinds, "no Printify order was created")
    j.note(f"real ledger kinds: {kinds}")


def _card(j: Any, receipt: int) -> Any:
    j.goto(f"/orders/{receipt}")
    return j.page.get_by_role("region", name="Next step")


def supply(j: Any) -> None:
    card = _card(j, SUPPLY)
    card.get_by_role("button", name="Supply a print file").wait_for()
    j.shot("01-blocked-on-print-file")
    good = j.evidence / "supplied-print.png"
    art = Image.new("RGBA", (4500, 5400), (0, 0, 0, 0))
    ImageDraw.Draw(art).ellipse((400, 400, 4000, 5000), fill=(30, 90, 160, 255))
    art.save(good)
    j.page.get_by_label("Print file", exact=True).set_input_files(str(good))
    _refused_at_order(j, SUPPLY, "02-supplied-refused")


def fix_with_agent(j: Any) -> None:
    card = _card(j, ANYWAY)
    card.get_by_role("button", name="Fix with an agent").click()
    link = card.get_by_role("link", name="Open agent session")
    link.wait_for(timeout=5 * 60 * 1000)
    j.note(f"print-file agent session: {link.get_attribute('href')}")
    j.shot("03-fix-session")


def print_anyway(j: Any) -> None:
    card = _card(j, ANYWAY)
    card.get_by_role("button", name="Print anyway").click()
    dialog = j.page.get_by_role("dialog", name="Print the file anyway?")
    j.shot("04-print-anyway-dialog")
    dialog.get_by_role("button", name="Print anyway").click()
    j.page.get_by_text("Printed anyway", exact=False).first.wait_for()
    _refused_at_order(j, ANYWAY, "05-printed-anyway-refused")


def _refused_at_order(j: Any, receipt: int, name: str) -> None:
    j.wait_until(
        lambda: "creating a Printify order" in str(j.order(receipt).get("blocked_reason")),
        f"#{receipt}: the order guard refused the create",
        seconds=ORDER_STEP_SECONDS,
    )
    j.note(f"#{receipt} blocked: {j.order(receipt)['blocked_reason']}")
    j.goto(f"/orders/{receipt}")
    j.page.get_by_role("heading", name=f"#{receipt}").wait_for()
    j.snap(name)
    j.shot(name)
