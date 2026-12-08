"""The statuses the seller agreed on 2026-12-03, through the built SPA: Preparing print waits
in its own status, and an extra revision request offers Reply with price and Make it anyway,
on a laptop and on a phone (design.md, *Revision limits*)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.conversations import ConversationStore, CustomRead, Message
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.runs import order_runs
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING
from tests.support.orders import SETTINGS, seed_custom_orders

pytestmark = pytest.mark.browser

EXTRA = 4271093390
PREPARING = 4271093391
ASKED = "Could the collar be red after all? Sorry, last one!"
NOTES = "Recolour the collar red; change nothing else."
"""What the classify run kept from ``ASKED``: the notes every revision works from."""


def _order(store: OrderStore, receipt: int, buyer: str, at: datetime) -> None:
    order = CustomPart(
        receipt=receipt,
        listing=FIXTURE_LISTING,
        variant=Variant(colour="Ivory", size="L"),
        answers={"photo": "photo/1.jpg"},
    )
    transitions.intake(
        store,
        order,
        at=at,
        fields=ReceiptFields(
            receipt=receipt, ordered_at=at, buyer_first_name=buyer, ship_by=at + timedelta(days=7)
        ),
    )
    folder = store.workspace.order_dir(receipt)
    for name, colour in (("photo/1.jpg", (120, 100, 80)), ("versions/v1.png", (200, 60, 40))):
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (64, 64), colour).save(folder / name)
    transitions.run_requested(store, receipt, job="photo-check", at=at)
    transitions.photo_checked(store, receipt, problem=None, at=at)
    store.update_custom(
        receipt,
        lambda o: o.model_copy(
            update={"versions": [Version(id="v1", model="nano-banana-2.1", made_at=at)]}
        ),
    )
    transitions.run_finished(store, receipt, at=at, current="v1")
    transitions.proof_sent(store, receipt, at=at, settings=SETTINGS)


def _revise(store: OrderStore, receipt: int, at: datetime) -> None:
    transitions.reply_classified(store, receipt, classification="changes", at=at, settings=SETTINGS)
    transitions.run_requested(store, receipt, job="edit", at=at)
    transitions.run_finished(store, receipt, at=at)
    transitions.proof_sent(store, receipt, at=at, settings=SETTINGS)


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """The seeded orders, plus one whose fourth change request waits on the seller and one
    whose print file is being made."""
    workspace = seed_custom_orders(workspace_root)
    store = OrderStore(workspace)
    at = datetime.now(UTC) - timedelta(days=2)
    _order(store, EXTRA, "Ines", at)
    for _ in range(3):
        _revise(store, EXTRA, at)
    said = Message(message_id="m4", sender="buyer", text=ASKED, at=at, recorded_at=at)
    read = CustomRead(
        at=at, recorded_at=at, messages=["m4"], by="ai", value="changes", change_notes=NOTES
    )
    ConversationStore(workspace).append(EXTRA, said, read)
    transitions.reply_classified(store, EXTRA, classification="changes", at=at, settings=SETTINGS)
    _order(store, PREPARING, "Tomas", at)
    transitions.reply_classified(
        store, PREPARING, classification="approval", at=at, settings=SETTINGS
    )
    return workspace_root


def _store(root: Path) -> OrderStore:
    return OrderStore(Workspace.discover(root_override=root))


def test_the_list_shows_the_new_statuses_in_their_groups(page, calibrator_server: str) -> None:
    page.goto(f"{calibrator_server}/orders")

    needs_you = page.get_by_role("region", name="Needs you")
    needs_you.get_by_role("row").filter(has_text="Ines").get_by_text(
        "Extra revision requested"
    ).wait_for()
    waiting = page.get_by_role("region", name="Waiting")
    waiting.get_by_role("row").filter(has_text="Tomas").get_by_text("Preparing print").wait_for()


def test_preparing_print_waits_with_a_disabled_button(page, calibrator_server: str) -> None:
    page.goto(f"{calibrator_server}/orders/{PREPARING}")

    card = page.get_by_role("region", name="Next step")
    card.get_by_role("heading", name="Approved: making the print file").wait_for()
    assert card.get_by_role("button", name="Preparing print…").is_disabled()


def test_make_it_anyway_runs_the_edit_on_the_stored_change_notes(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    page.goto(f"{calibrator_server}/orders/{EXTRA}")
    card = page.get_by_role("region", name="Next step")
    card.get_by_role("heading", name="Ines asked for an extra revision").wait_for()
    assert card.get_by_role("button", name="Reply with price").is_enabled()

    card.get_by_role("button", name="Make it anyway").click()

    card.get_by_role("heading", name="The design agent is working").wait_for()
    store = _store(workspace_root)
    assert store.require_custom(EXTRA).status == "generating"
    run = order_runs(store.workspace, EXTRA)[-1]
    assert (run.job, run.notes) == ("edit", NOTES)


def test_on_a_phone_reply_with_price_waits_for_the_computer_and_make_it_anyway_works(
    phone_page, calibrator_server: str, workspace_root: Path
) -> None:
    phone_page.goto(f"{calibrator_server}/orders/{EXTRA}")
    card = phone_page.get_by_role("region", name="Next step")
    card.get_by_role("heading", name="Ines asked for an extra revision").wait_for()

    card.get_by_role("button", name="Send from your computer").tap()
    card.get_by_text(
        "Ready on your computer: open this order there and press Reply with price.", exact=False
    ).wait_for()
    card.get_by_role("button", name="Make it anyway").tap()

    card.get_by_role("heading", name="The design agent is working").wait_for()
    assert _store(workspace_root).require_custom(EXTRA).status == "generating"
