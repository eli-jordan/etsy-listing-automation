"""Fulfilment steps 1 to 3 (technical design, *Print files and fulfilment*; plan PR 16): an
approved order's design is upscaled, cut out of its key colour and checked with the print
gates, then moves on to ``finishing``. A failed step blocks the order with its reason, and a
print file the design agent supplied skips the upscale and cutout. The upscaler is a fake;
the cutout and gates are the real ones."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from etsy_listings.core.application.orders import fulfilment
from etsy_listings.core.application.orders.fulfilment import make_print_file, make_print_files
from etsy_listings.core.imaging.checks import NOT_TRANSPARENT, print_gate_problems
from etsy_listings.core.imaging.realesrgan import UpscaleError
from etsy_listings.core.orders import OrderStore, transitions
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import edit_listing
from tests.support.print_files import AT, approved_order, key_design

RECEIPT = 4271093384
OTHER = 4270811257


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


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    store = OrderStore(workspace)
    approved_order(store, RECEIPT, key_design())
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
    assert print_gate_problems(printed.read_bytes(), semi_limit=0.025) == []


@pytest.mark.parametrize(
    ("upscaler", "design", "reason"),
    [
        (FakeUpscaler("Upscaling failed (invalid gpu device)."), key_design(), "gpu device"),
        (FakeUpscaler(), key_design(background=(240, 240, 240)), "neither green nor magenta"),
        (FakeUpscaler(), key_design(hatched=True), "semi-transparent"),
    ],
    ids=["upscale", "cutout", "gate"],
)
def test_a_failed_step_blocks_the_order_with_its_reason(
    workspace: Workspace, upscaler: FakeUpscaler, design: bytes, reason: str
) -> None:
    store = OrderStore(workspace)
    approved_order(store, OTHER, design)

    order = make_print_file(workspace, OTHER, upscaler, at=AT)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert order.blocked_reason.cause == "print_file"
    assert order.blocked_reason.resume == "approved"
    assert reason in order.blocked_reason.detail
    print_file = workspace.order_dir(OTHER) / layout.ORDER_PRINT_DIR / layout.ORDER_PRINT_FILE
    assert not print_file.exists()


def _supply(store: OrderStore, image: Image.Image, version: str = "v1") -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    _print_dir(store).mkdir(parents=True, exist_ok=True)
    (_print_dir(store) / layout.ORDER_SUPPLIED_PRINT_FILE).write_bytes(buffer.getvalue())
    (_print_dir(store) / layout.ORDER_SUPPLIED_PRINT_META).write_bytes(
        f'{{"version": "{version}"}}'.encode()
    )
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


def test_a_print_file_supplied_for_an_earlier_version_isn_t_printed(store: OrderStore) -> None:
    """The buyer asked for changes after it was supplied, and approved a later version."""
    art = Image.new("RGBA", (3000, 3600), (0, 0, 0, 0))
    supplied = _supply(store, art, version="v0")
    upscaler = FakeUpscaler()

    make_print_file(store.workspace, RECEIPT, upscaler, at=AT)

    assert len(upscaler.calls) == 1
    assert (_print_dir(store) / layout.ORDER_PRINT_FILE).read_bytes() != supplied


def test_an_unexpected_failure_blocks_that_order_and_the_job_goes_on(
    store: OrderStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    approved_order(store, OTHER, key_design())

    def locked(*_: object) -> None:
        raise PermissionError("print.png is open in another program")

    monkeypatch.setattr(fulfilment, "cut_out", locked)

    make_print_files(store.workspace, FakeUpscaler(), now=AT)

    for receipt in (RECEIPT, OTHER):
        order = store.require(receipt)
        assert order.status == "blocked"
        assert order.blocked_reason is not None
        assert "open in another program" in order.blocked_reason.detail


def test_a_supplied_print_file_that_fails_a_gate_blocks_the_order(store: OrderStore) -> None:
    _supply(store, Image.new("RGB", (3000, 3600), (30, 90, 160)))

    order = make_print_file(store.workspace, RECEIPT, FakeUpscaler(), at=AT)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert NOT_TRANSPARENT in order.blocked_reason.detail


def test_the_job_makes_print_files_only_for_approved_orders(store: OrderStore) -> None:
    approved_order(store, OTHER, key_design())
    transitions.blocked(store, OTHER, cause="print_file", detail="earlier failure", at=AT)
    upscaler = FakeUpscaler()

    make_print_files(store.workspace, upscaler, now=AT)

    assert store.require(RECEIPT).status == "finishing"
    assert store.require(OTHER).status == "blocked"
    assert len(upscaler.calls) == 1


def test_an_order_cancelled_while_it_upscales_is_left_cancelled_and_the_job_goes_on(
    store: OrderStore,
) -> None:
    approved_order(store, OTHER, key_design())
    first = min(RECEIPT, OTHER)

    class CancelledMeanwhile(FakeUpscaler):
        def upscale(self, source: Path, target: Path) -> None:
            super().upscale(source, target)
            if len(self.calls) == 1:
                transitions.cancelled(store, first, at=AT)

    upscaler = CancelledMeanwhile()

    make_print_files(store.workspace, upscaler, now=AT)

    assert store.require(first).status == "cancelled"
    assert store.require(max(RECEIPT, OTHER)).status == "finishing"
    assert len(upscaler.calls) == 2


def test_the_semi_transparency_limit_is_the_shop_s_setting(store: OrderStore) -> None:
    """``custom_designs.print_files.semi_transparent_limit``: a stricter shop blocks what the
    default 2.5% lets through."""
    settings = store.workspace.root / "settings.yaml"
    strict = b"custom_designs:\n  print_files:\n    semi_transparent_limit: 0.0001\n"
    settings.write_bytes(strict)

    order = make_print_file(store.workspace, RECEIPT, FakeUpscaler(), at=AT)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert "semi-transparent" in order.blocked_reason.detail
