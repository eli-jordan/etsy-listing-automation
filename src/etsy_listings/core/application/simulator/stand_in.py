"""A custom order bought with its design skipped: taken in at once, proofed with a stand-in
design and approved by the buyer, so the real print-file job and the fake Printify take it from
there. It costs no design run and no credits; the order's timeline says it was a stand-in."""

from __future__ import annotations

import io
from datetime import datetime

from PIL import Image, ImageDraw

from etsy_listings.core.application.orders.design_files import print_area
from etsy_listings.core.application.simulator.shop import ShopListing
from etsy_listings.core.orders import CustomPart, OrderStore, new_event, transitions
from etsy_listings.core.orders.events import AppNote, OrderPlaced
from etsy_listings.core.orders.model import ReceiptFields, Variant, Version
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

VERSION = "v1"
NOTE = "Simulator: the design was skipped; a stand-in proof was approved without a design run."


def stand_in_design(size: tuple[int, int]) -> bytes:
    """A plain shape on transparency, ready to print as a design run's version is."""
    width, height = size
    image = Image.new("RGBA", size)
    box = (width // 6, height // 30, width * 5 // 6, height * 5 // 6)
    ImageDraw.Draw(image).ellipse(box, fill=(200, 120, 40, 255))
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def approve_with_stand_in(  # noqa: PLR0913 -- the order as the receipt describes it
    workspace: Workspace,
    receipt: int,
    listing: ShopListing,
    *,
    buyer: str,
    variant: Variant,
    answers: dict[str, str],
    ship_by: datetime,
    now: datetime,
) -> CustomPart:
    """The order made before intake reads the receipt, so intake leaves it be."""
    store = OrderStore(workspace)
    order = CustomPart(receipt=receipt, listing=listing.name, variant=variant, answers=answers)
    fields = ReceiptFields(
        receipt=receipt,
        ordered_at=now,
        buyer_first_name=buyer.split()[0] if buyer.strip() else None,
        ship_by=ship_by,
    )
    placed = OrderPlaced(title=listing.title, colour=variant.colour, size=variant.size, photos=0)
    transitions.intake(store, order, at=now, events=[new_event(placed, now)], fields=fields)
    store.append(receipt, new_event(AppNote(note=NOTE), now))
    transitions.run_requested(store, receipt, job="photo-check", at=now)
    transitions.photo_checked(store, receipt, problem=None, at=now)
    folder = workspace.order_dir(receipt) / layout.ORDER_VERSIONS_DIR
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{VERSION}.png").write_bytes(
        stand_in_design(print_area(workspace, listing.name).canvas)
    )
    version = Version(id=VERSION, model="stand-in", made_at=now)
    store.update_custom(receipt, lambda o: o.model_copy(update={"versions": [version]}))
    transitions.run_finished(store, receipt, at=now, current=VERSION)
    settings = workspace.capture_settings().custom_designs
    transitions.proof_sent(store, receipt, at=now, settings=settings)
    return transitions.reply_classified(
        store, receipt, classification="approval", at=now, settings=settings
    )
