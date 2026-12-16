"""An approved custom order with its design cut out to print, for fulfilment's print file
(plan PR 16), and the upscaler double that saves one."""

from __future__ import annotations

import io
import tempfile
from datetime import UTC, datetime, timedelta
from functools import cache
from pathlib import Path

from PIL import Image, ImageDraw

from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.imaging.checks import MAGENTA
from etsy_listings.core.imaging.cutout import cut_out
from etsy_listings.core.imaging.realesrgan import UpscaleError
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


@cache
def cut_design(*, hatched: bool = False, canvas: tuple[int, int] = (4500, 5400)) -> bytes:
    """:func:`key_design` as the app saves a version: cut out at the print area's size."""
    with tempfile.TemporaryDirectory() as folder:
        raw, cut = Path(folder) / "raw.png", Path(folder) / "cut.png"
        raw.write_bytes(key_design(hatched=hatched))
        cut_out(raw, cut, canvas)
        return cut.read_bytes()


class FakeUpscaler:
    """Copies the design at its own size, or fails as the real one does. A real 4x of a 2K
    design takes the cutout seconds and gigabytes."""

    def __init__(self, failure: str | None = None) -> None:
        self.failure = failure
        self.calls = 0

    def upscale(self, source: Path, target: Path) -> None:
        self.calls += 1
        if self.failure is not None:
            raise UpscaleError(self.failure)
        target.write_bytes(source.read_bytes())


def approved_order(store: OrderStore, receipt: int, design: bytes) -> None:
    ordered = AT - timedelta(days=2)
    order = CustomPart(
        receipt=receipt,
        listing=FIXTURE_LISTING,
        variant=Variant(colour="Ivory", size="M"),
    )
    transitions.intake(store, order, at=ordered)
    transitions.run_requested(store, receipt, job="photo-check", at=ordered)
    transitions.photo_checked(store, receipt, problem=None, at=ordered)
    version = Version(id="v1", model="nano-banana-2.1", made_at=ordered)
    store.update_custom(receipt, lambda o: o.model_copy(update={"versions": [version]}))
    folder = store.workspace.order_dir(receipt) / layout.ORDER_VERSIONS_DIR
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "v1.png").write_bytes(design)
    transitions.run_finished(store, receipt, at=ordered, current="v1")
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
