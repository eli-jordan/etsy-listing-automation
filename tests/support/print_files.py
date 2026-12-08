"""An approved custom order with its design on the key colour, for fulfilment's print file
(plan PR 16)."""

from __future__ import annotations

import io
from datetime import UTC, datetime, timedelta

from PIL import Image, ImageDraw

from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.imaging.checks import MAGENTA
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, Version, transitions
from etsy_listings.core.workspace import layout

from tests.support.builders import FIXTURE_LISTING

AT = datetime(2026, 12, 3, 9, 0, tzinfo=UTC)
SETTINGS = CustomDesignsSettings()


def key_design(*, hatched: bool = False, background: tuple[int, int, int] = MAGENTA) -> bytes:
    """A design on its key colour, as the generator answers (Nano Banana's 1K is 928x1152)."""
    image = Image.new("RGB", (928, 1152), background)
    draw = ImageDraw.Draw(image)
    if hatched:
        for x in range(150, 780, 2):
            draw.line((x, 150, x, 1000), fill=(20, 20, 20))
    else:
        draw.ellipse((150, 150, 780, 1000), fill=(200, 120, 40))
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def approved_order(store: OrderStore, receipt: int, design: bytes) -> None:
    order = CustomPart(
        receipt=receipt,
        listing=FIXTURE_LISTING,
        ordered_at=AT - timedelta(days=2),
        variant=Variant(colour="Ivory", size="M"),
    )
    transitions.intake(store, order, at=order.ordered_at)
    transitions.run_requested(store, receipt, job="photo-check", at=order.ordered_at)
    transitions.photo_checked(store, receipt, problem=None, at=order.ordered_at)
    version = Version(id="v1", model="nano-banana-2.1", made_at=order.ordered_at)
    store.update(receipt, lambda o: o.model_copy(update={"versions": [version]}))
    folder = store.workspace.order_dir(receipt) / layout.ORDER_VERSIONS_DIR
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "v1.png").write_bytes(design)
    transitions.run_finished(store, receipt, at=order.ordered_at, current="v1")
    transitions.proof_sent(store, receipt, at=AT - timedelta(days=1), settings=SETTINGS)
    transitions.reply_classified(
        store, receipt, classification="approval", at=AT - timedelta(hours=1), settings=SETTINGS
    )


def finishing_order(store: OrderStore, receipt: int, design: bytes) -> bytes:
    """An approved order whose print file passed its gates (``finishing``): the bytes in
    ``print/print.png``, what fulfilment step 4 uploads."""
    approved_order(store, receipt, design)
    folder = store.workspace.order_dir(receipt) / layout.ORDER_PRINT_DIR
    folder.mkdir(parents=True, exist_ok=True)
    (folder / layout.ORDER_PRINT_FILE).write_bytes(design)
    transitions.print_file_ready(store, receipt, at=AT)
    return design
