"""Fulfilment steps 1 to 3 (technical design, *Print files and fulfilment*; plan PR 16): an
approved order's design is upscaled, cut out of its key colour and checked with the print
gates, then moves on to ``finishing``. A failed step blocks the order with its reason, and a
print file the design agent supplied skips the upscale and cutout. The upscaler is a fake;
the cutout and gates are the real ones."""

from __future__ import annotations

import io
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from etsy_listings.core.application.orders.fulfilment import make_print_file, make_print_files
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.imaging.checks import MAGENTA, NOT_TRANSPARENT, print_gate_problems
from etsy_listings.core.imaging.realesrgan import UpscaleError
from etsy_listings.core.orders import Order, OrderStore, Variant, Version, transitions
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing

RECEIPT = 4271093384
OTHER = 4270811257
AT = datetime(2026, 12, 3, 9, 0, tzinfo=UTC)
SETTINGS = CustomDesignsSettings()


class FakeUpscaler:
    """Doubles the image with a plain resize, or fails as the real one does."""

    def __init__(self, failure: str | None = None) -> None:
        self.failure = failure
        self.calls: list[tuple[Path, Path]] = []

    def upscale(self, source: Path, target: Path) -> None:
        self.calls.append((source, target))
        if self.failure is not None:
            raise UpscaleError(self.failure)
        with Image.open(source) as image:
            image.resize((image.width * 2, image.height * 2)).save(target)


def _design(*, hatched: bool = False, background: tuple[int, int, int] = MAGENTA) -> bytes:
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


def _approved(store: OrderStore, receipt: int, design: bytes) -> None:
    order = Order(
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


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    store = OrderStore(workspace)
    _approved(store, RECEIPT, _design())
    return store


def _print_dir(store: OrderStore) -> Path:
    return store.workspace.order_dir(RECEIPT) / layout.ORDER_PRINT_DIR


def test_an_approved_design_becomes_a_transparent_print_file_that_passes_the_gates(
    store: OrderStore,
) -> None:
    upscaler = FakeUpscaler()

    order = make_print_file(store.workspace, RECEIPT, upscaler, at=AT)

    assert order.status == "finishing"
    versions = store.workspace.order_dir(RECEIPT) / layout.ORDER_VERSIONS_DIR
    assert upscaler.calls == [(versions / "v1.png", _print_dir(store) / "upscaled.png")]
    printed = _print_dir(store) / layout.ORDER_PRINT_FILE
    with Image.open(printed) as image:
        assert (image.size, image.mode) == ((4500, 5400), "RGBA")
        assert image.getpixel((0, 0)) == (0, 0, 0, 0)
    assert print_gate_problems(printed.read_bytes()) == []


@pytest.mark.parametrize(
    ("upscaler", "design", "reason"),
    [
        (FakeUpscaler("Upscaling failed (invalid gpu device)."), _design(), "invalid gpu device"),
        (FakeUpscaler(), _design(background=(240, 240, 240)), "neither green nor magenta"),
        (FakeUpscaler(), _design(hatched=True), "semi-transparent"),
    ],
    ids=["upscale", "cutout", "gate"],
)
def test_a_failed_step_blocks_the_order_with_its_reason(
    workspace: Workspace, upscaler: FakeUpscaler, design: bytes, reason: str
) -> None:
    store = OrderStore(workspace)
    _approved(store, OTHER, design)

    order = make_print_file(workspace, OTHER, upscaler, at=AT)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert order.blocked_reason.cause == "print_file"
    assert order.blocked_reason.resume == "approved"
    assert reason in order.blocked_reason.detail
    print_file = workspace.order_dir(OTHER) / layout.ORDER_PRINT_DIR / layout.ORDER_PRINT_FILE
    assert not print_file.exists()


def _supply(store: OrderStore, image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    _print_dir(store).mkdir(parents=True, exist_ok=True)
    (_print_dir(store) / layout.ORDER_SUPPLIED_PRINT_FILE).write_bytes(buffer.getvalue())
    return buffer.getvalue()


def test_a_supplied_print_file_skips_the_upscale_and_cutout(store: OrderStore) -> None:
    art = Image.new("RGBA", (3000, 3600), (0, 0, 0, 0))
    ImageDraw.Draw(art).ellipse((400, 400, 2600, 3200), fill=(30, 90, 160, 255))
    supplied = _supply(store, art)
    upscaler = FakeUpscaler()

    order = make_print_file(store.workspace, RECEIPT, upscaler, at=AT)

    assert order.status == "finishing"
    assert upscaler.calls == []
    assert (_print_dir(store) / layout.ORDER_PRINT_FILE).read_bytes() == supplied


def test_a_supplied_print_file_that_fails_a_gate_blocks_the_order(store: OrderStore) -> None:
    _supply(store, Image.new("RGB", (3000, 3600), (30, 90, 160)))

    order = make_print_file(store.workspace, RECEIPT, FakeUpscaler(), at=AT)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert NOT_TRANSPARENT in order.blocked_reason.detail


def test_the_job_makes_print_files_only_for_approved_orders(store: OrderStore) -> None:
    _approved(store, OTHER, _design())
    transitions.blocked(store, OTHER, cause="print_file", detail="earlier failure", at=AT)
    upscaler = FakeUpscaler()

    make_print_files(store.workspace, upscaler, now=AT)

    assert store.require(RECEIPT).status == "finishing"
    assert store.require(OTHER).status == "blocked"
    assert len(upscaler.calls) == 1
