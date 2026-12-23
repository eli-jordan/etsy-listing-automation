"""The order page in Pick a proof: choose a candidate, refine it in the design editor, adjust
the mockup, then approve the proof message for the extension to send, and cancel it.

    verify.py journey .claude/skills/verify-etsy-listings/journeys/order_pick_a_proof.py
"""

from __future__ import annotations

from typing import Any

RECEIPT = 4271093384
"""Hannah's order: seeded in Pick a proof with candidates v1 and v2."""
REAL_RUN_SECONDS = 25 * 60
"""A real design run (T3 Code, then Kittl or Kie) takes minutes; the scripted one, seconds."""


def run(j: Any) -> None:
    page = j.page
    j.goto(f"/orders/{RECEIPT}")
    page.get_by_role("heading", name=f"#{RECEIPT}").wait_for()
    card = page.get_by_role("region", name="Next step")
    card.get_by_role("heading", name="Pick the design for Hannah's proof").wait_for()
    j.snap("01-pick-a-proof")
    j.shot("01-pick-a-proof")

    pick_a_candidate(j)
    refine_in_the_design_editor(j)
    adjust_the_mockup(j)
    approve_then_cancel(j)


def pick_a_candidate(j: Any) -> None:
    page = j.page
    page.get_by_role("radio", name="Candidate B").click()
    page.get_by_role("img", name="Candidate B", exact=True).wait_for()
    j.wait_until(
        lambda: j.order(RECEIPT)["current_version"] == "v2", "the order record: v2 is current"
    )
    j.check(page.get_by_text("Stray lettering in the lower corner").is_visible(), "v2's warning")
    j.shot("02-candidate-b")
    page.get_by_role("radio", name="Candidate A").click()
    j.wait_until(
        lambda: j.order(RECEIPT)["current_version"] == "v1", "the order record: v1 is current"
    )


def refine_in_the_design_editor(j: Any) -> None:
    page = j.page
    before = len(j.order(RECEIPT)["versions"])
    page.get_by_role("region", name="Next step").get_by_role("button", name="Refine design").click()
    editor = page.get_by_role("dialog", name="Design editor")
    editor.get_by_label("Notes for the agent").fill("Make his ears a little bigger.")
    j.shot("03-design-editor")
    editor.get_by_role("button", name="Run design agent").click()
    editor.get_by_role("status", name="Design agent working").wait_for()
    j.shot("04-design-agent-working")
    j.wait_until(
        lambda: len(j.order(RECEIPT)["versions"]) >= before + 1,
        "the order record: a new version",
        seconds=REAL_RUN_SECONDS if j.state.mode == "real" else 60,
    )
    editor.get_by_role("button", name="Run design agent").wait_for()
    order = j.order(RECEIPT)
    j.check(
        order["status"] == "awaiting_review", f"status back to awaiting_review: {order['status']}"
    )
    j.check(order["current_version"] == order["versions"][-1]["id"], "the new version is current")
    j.snap("05-design-editor-done")
    j.shot("05-design-editor-done")
    editor.get_by_role("button", name="Done").click()


def adjust_the_mockup(j: Any) -> None:
    page = j.page
    page.get_by_role("region", name="Next step").get_by_role("button", name="Adjust mockup").click()
    dialog = page.get_by_role("dialog", name="Mockup")
    dialog.get_by_role("switch", name="Adjust position").click()
    handle = dialog.get_by_role(
        "button", name="Design position — drag to move, arrow keys to nudge"
    )
    for _ in range(3):
        handle.press("ArrowRight")
    j.wait_until(lambda: j.order(RECEIPT).get("mockup"), "the order record: the order has a mockup")
    j.note(f"the order record's mockup: {j.order(RECEIPT)['mockup']}")
    j.shot("06-mockup")
    dialog.get_by_role("button", name="Done").click()


def approve_then_cancel(j: Any) -> None:
    page = j.page
    status = j.order(RECEIPT)["status"]
    card = page.get_by_role("region", name="Next step")
    card.get_by_role("button", name="Review the proof ↓").click()
    draft = page.get_by_role("listitem", name="Message to send")
    draft.get_by_text("Draft", exact=True).wait_for()
    j.note(f"the draft says: {draft.inner_text()!r}")
    j.snap("07-draft")
    j.shot("07-draft")
    draft.get_by_role("button", name="Send", exact=True).click()
    card.get_by_role("heading", name="Proof on its way to Hannah").wait_for()
    j.wait_until(
        lambda: (j.outbox(RECEIPT) or {}).get("state") == "approved",
        "the outbox: the proof message is approved",
    )
    j.check(j.order(RECEIPT)["status"] == status, "status unchanged until the message is read back")
    j.snap("08-on-its-way")
    j.shot("08-on-its-way")
    draft.get_by_role("button", name="Cancel").click()
    card.get_by_role("button", name="Review the proof ↓").wait_for()
    j.wait_until(lambda: j.outbox(RECEIPT) is None, "the outbox: the approval is withdrawn")
    j.check(not j.etsy_requests, f"no Etsy request was made: {j.etsy_requests}")
    j.shot("09-cancelled")
