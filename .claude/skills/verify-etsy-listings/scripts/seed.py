"""The throwaway workspace a run drives: the test fixture, a second standard listing, and
custom orders in every status the order page shows (tests/support/orders.py plus six more)."""

from __future__ import annotations

import shutil
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING

import yaml
from PIL import Image, ImageDraw
from runs import FIXTURE, REPO

if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from etsy_listings.core.conversations import ConversationStore, CustomRead, CustomReading, Message
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    Parcel,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import orders
from tests.support.builders import FIXTURE_LISTING
from tests.support.marigold import marigold_template

if TYPE_CHECKING:
    from collections.abc import Callable

MARIGOLD_TEMPLATE = "marigold-shirt"
"""A one-photo template for the Marigold editor (switch its Renderer to marigold)."""

PRICING_PLAN = "tee-basic"

STANDARD_LISTING = "take-a-hike-classic"
"""A copy of the fixture listing that stays a standard (one design file) listing."""

RECEIPTS: dict[str, int] = {
    "Needs a clearer photo": orders.NEEDS_PHOTO,
    "Generating": orders.GENERATING,
    "Pick a proof": orders.PICK,
    "Proof sent": orders.PROOF_SENT,
    "Review revision": orders.REVISION,
    "Buyer asked a question": 4271093392,
    "Extra revision requested": 4271093390,
    "Preparing print": 4271093391,
    "Approve in Printify": orders.PRINTIFY,
    "In production": 4271093393,
    "Shipped": 4271093394,
    "Blocked": orders.BLOCKED,
    "Cancelled": 4271093395,
    "No reply yet": 4271093396,
    "Blocked on its print file (supply)": 4271093397,
    "Blocked on its print file (print anyway)": 4271093398,
}
"""The order page's status → the seeded receipt that shows it."""

BUYERS = {
    "Buyer asked a question": "Ada",
    "Extra revision requested": "Ines",
    "Preparing print": "Tomas",
    "In production": "Ravi",
    "Shipped": "Mei",
    "Cancelled": "Olu",
    "No reply yet": "Kai",
    "Blocked on its print file (supply)": "Kim",
    "Blocked on its print file (print anyway)": "Lou",
}


def build_workspace(dest: Path) -> Workspace:
    shutil.copytree(FIXTURE, dest)
    shutil.copytree(dest / "listings" / FIXTURE_LISTING, dest / "listings" / STANDARD_LISTING)
    workspace = orders.seed_custom_orders(dest, orders.BOARD)
    _seed_later_statuses(OrderStore(workspace), datetime.now(UTC) - timedelta(days=2))
    _use_scripted_design_runs(dest)
    _pricing_plan(dest)
    marigold_template(dest, "single", name=MARIGOLD_TEMPLATE, renderer="photo-warp")
    return Workspace.discover(root_override=dest)


def _use_scripted_design_runs(root: Path) -> None:
    """Design runs need a T3 project name; serve.py answers ``t3`` with a script."""
    settings = root / "settings.yaml"
    document = yaml.safe_load(settings.read_text(encoding="utf-8")) if settings.exists() else None
    document = document or {}
    document.setdefault("custom_designs", {})["design_runs"] = {"t3_project": "shop-workspace"}
    settings.write_bytes(yaml.safe_dump(document).encode())


def _pricing_plan(root: Path) -> None:
    plan = {"garment_profile": "comfort-colors-1717", "prices": {"S": "249 NOK", "M": "249 NOK"}}
    path = root / "pricing-plans" / f"{PRICING_PLAN}.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(yaml.safe_dump({**plan, "price_overrides": {}}).encode())


def _proofed_order(store: OrderStore, status: str, at: datetime) -> int:
    """An order whose first proof went to the buyer."""
    receipt = RECEIPTS[status]
    order = CustomPart(
        receipt=receipt,
        listing=FIXTURE_LISTING,
        variant=Variant(colour="Ivory", size="L"),
        answers={"photo": "photo/1.jpg", "name": "Pepper"},
    )
    fields = ReceiptFields(
        receipt=receipt,
        ordered_at=at,
        buyer_first_name=BUYERS[status],
        ship_by=at + timedelta(days=7),
    )
    transitions.intake(store, order, at=at, fields=fields)
    folder = store.workspace.order_dir(receipt)
    (folder / "photo").mkdir(parents=True, exist_ok=True)
    (folder / "versions").mkdir(exist_ok=True)
    (folder / "photo" / "1.jpg").write_bytes(orders.SYNTHETIC.photo(receipt))
    (folder / "versions" / "v1.png").write_bytes(orders.SYNTHETIC.design(receipt, 1))
    transitions.run_requested(store, receipt, job="photo-check", at=at)
    transitions.photo_checked(store, receipt, problem=None, at=at)
    version = Version(id="v1", model="nano-banana-2.1", made_at=at)
    store.update_custom(receipt, lambda o: o.model_copy(update={"versions": [version]}))
    transitions.run_finished(store, receipt, at=at, current="v1")
    transitions.proof_sent(store, receipt, at=at, settings=orders.SETTINGS)
    proof = Message(
        message_id="proof-1", sender="seller", text="Here is your proof.", at=at, recorded_at=at
    )
    ConversationStore(store.workspace).append(receipt, proof)
    return receipt


def _buyer(text: str, at: datetime, message_id: str = "reply") -> Message:
    return Message(message_id=message_id, sender="buyer", text=text, at=at, recorded_at=at)


def _reply(
    store: OrderStore,
    receipt: int,
    message: Message,
    kind: CustomReading,
    *,
    notes: str | None = None,
) -> None:
    read = CustomRead(
        at=message.at,
        recorded_at=message.recorded_at,
        messages=[message.message_id],
        by="ai",
        value=kind,
        change_notes=notes,
    )
    ConversationStore(store.workspace).append(receipt, message, read)
    transitions.reply_classified(
        store,
        receipt,
        classification=kind,
        at=message.at,
        settings=orders.SETTINGS,
    )


def _question(store: OrderStore, at: datetime) -> None:
    receipt = _proofed_order(store, "Buyer asked a question", at)
    _reply(
        store, receipt, _buyer("Will the colours look the same on a white shirt?", at), "question"
    )


def _extra_revision(store: OrderStore, at: datetime) -> None:
    receipt = _proofed_order(store, "Extra revision requested", at)
    for _ in range(3):
        transitions.reply_classified(
            store, receipt, classification="changes", at=at, settings=orders.SETTINGS
        )
        transitions.run_requested(store, receipt, job="edit", at=at)
        transitions.run_finished(store, receipt, at=at)
        transitions.proof_sent(store, receipt, at=at, settings=orders.SETTINGS)
    asked = "Could the collar be red after all? Sorry, last one!"
    notes = "Recolour the collar red; change nothing else."
    _reply(store, receipt, _buyer(asked, at, "m4"), "changes", notes=notes)


def _approved(store: OrderStore, status: str, at: datetime) -> int:
    receipt = _proofed_order(store, status, at)
    _reply(store, receipt, _buyer("Love it, go ahead!", at), "approval")
    return receipt


def _in_printify(store: OrderStore, status: str, at: datetime) -> int:
    receipt = _approved(store, status, at)
    transitions.print_file_ready(store, receipt, at=at)
    for state in ("on_hold", "in_production"):
        transitions.printify_status(
            store,
            receipt,
            status=state,  # type: ignore[arg-type]  # -- one of the PrintifyStatus literals
            printify_order_id=f"P{receipt}",
            at=at,
        )
    return receipt


def _shipped(store: OrderStore, at: datetime) -> None:
    receipt = _in_printify(store, "Shipped", at)
    parcel = Parcel(number="9400111899223197428490", carrier="USPS", pushed_at=at)
    transitions.shipment(store, receipt, parcel=parcel, at=at)


def _silent(store: OrderStore, at: datetime) -> None:
    """Past the stated reply time: the order falls silent and a reminder is drafted."""
    receipt = _proofed_order(store, "No reply yet", at)
    transitions.deadline_passed(store, receipt, deadline="reminder", now=datetime.now(UTC))


def _cancelled(store: OrderStore, at: datetime) -> None:
    receipt = _proofed_order(store, "Cancelled", at)
    transitions.cancelled(store, receipt, at=at)


PRINT_PROBLEM = "31.0% of it is semi-transparent."


def _blocked_on_print_file(store: OrderStore, status: str, at: datetime) -> None:
    """Approved, then its print file failed the checks; ``print/cut.png`` is that failed file,
    which Print anyway sends as it is."""
    receipt = _approved(store, status, at)
    folder = store.workspace.order_dir(receipt) / layout.ORDER_PRINT_DIR
    folder.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGBA", (2400, 2880), (0, 0, 0, 0))
    ImageDraw.Draw(image).ellipse((300, 300, 2100, 2580), fill=(40, 90, 160, 120))
    image.save(folder / "cut.png")
    transitions.blocked(
        store,
        receipt,
        cause="print_file",
        detail=f"The print file failed its checks: {PRINT_PROBLEM}",
        problems=[PRINT_PROBLEM],
        at=at,
    )


def _seed_later_statuses(store: OrderStore, at: datetime) -> None:
    seeders: list[Callable[[], object]] = [
        lambda: _question(store, at),
        lambda: _extra_revision(store, at),
        lambda: _approved(store, "Preparing print", at),
        lambda: _in_printify(store, "In production", at),
        lambda: _shipped(store, at),
        lambda: _cancelled(store, at),
        lambda: _silent(store, at),
        lambda: _blocked_on_print_file(store, "Blocked on its print file (supply)", at),
        lambda: _blocked_on_print_file(store, "Blocked on its print file (print anyway)", at),
    ]
    for seeder in seeders:
        seeder()
