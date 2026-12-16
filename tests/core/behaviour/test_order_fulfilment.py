"""Fulfilment's print file (technical design, *Print files and fulfilment*; plan PR 16): the
approved version, already cut out to print, is checked with the print gates, then moves on to
``finishing``. A failed check blocks the order with its reason, and a print file the design
agent or the seller supplied is checked instead."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from etsy_listings.core.application.orders import fulfilment
from etsy_listings.core.application.orders.fulfilment import (
    make_print_file,
    make_print_files,
    print_anyway,
    supply_print_file,
)
from etsy_listings.core.errors import ConflictError
from etsy_listings.core.imaging.checks import NOT_TRANSPARENT, print_gate_problems
from etsy_listings.core.orders import OrderStore, transitions
from etsy_listings.core.orders.events import AppNote
from etsy_listings.core.orders.transitions import TransitionRefusedError
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.orders import assert_regular_order_untouched, seed_regular_order
from tests.support.print_files import AT, approved_order, cut_design, key_design

RECEIPT = 4271093384
OTHER = 4270811257


pytestmark = pytest.mark.custom_listing


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    store = OrderStore(workspace)
    approved_order(store, RECEIPT, cut_design())
    return store


def _print_dir(store: OrderStore) -> Path:
    return store.workspace.order_dir(RECEIPT) / layout.ORDER_PRINT_DIR


def _version(store: OrderStore, receipt: int = RECEIPT) -> Path:
    return store.workspace.order_dir(receipt) / layout.ORDER_VERSIONS_DIR / "v1.png"


def test_the_approved_design_is_the_print_file(store: OrderStore) -> None:
    order = make_print_file(store.workspace, RECEIPT, at=AT)

    assert order.status == "finishing"
    printed = (_print_dir(store) / layout.ORDER_PRINT_FILE).read_bytes()
    assert printed == _version(store).read_bytes()
    assert print_gate_problems(printed, semi_limit=0.025, required=(4050, 4860)) == []


def _shown_images(store: OrderStore, receipt: int) -> list[tuple[str, str]]:
    notes = [AppNote.model_validate(e.payload) for e in store.events(receipt) if e.kind == "app"]
    [shown] = [note.images for note in notes if note.images]
    return [(image.path, image.alt) for image in shown]


def test_the_timeline_shows_the_print_file(store: OrderStore) -> None:
    make_print_file(store.workspace, RECEIPT, at=AT)

    assert _shown_images(store, RECEIPT) == [("print/print.png", "The print file")]


def test_the_timeline_shows_the_print_file_that_failed_its_checks(workspace: Workspace) -> None:
    store = OrderStore(workspace)
    approved_order(store, OTHER, cut_design(hatched=True))

    make_print_file(workspace, OTHER, at=AT)

    [(path, alt)] = _shown_images(store, OTHER)
    assert (path, alt) == ("versions/v1.png", "The print file")
    assert workspace.order_image(OTHER, path).is_file()


@pytest.mark.parametrize(
    ("design", "reason"),
    [
        (key_design(), NOT_TRANSPARENT),
        (cut_design(hatched=True), "semi-transparent"),
        (b"not an image", "not an image"),
        (None, "no design file"),
    ],
    ids=["still on its background", "gate", "unreadable", "missing"],
)
def test_a_failed_step_blocks_the_order_with_its_reason(
    workspace: Workspace, design: bytes | None, reason: str
) -> None:
    store = OrderStore(workspace)
    approved_order(store, OTHER, design or b"")
    if design is None:
        _version(store, OTHER).unlink()

    order = make_print_file(workspace, OTHER, at=AT)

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


def test_a_supplied_print_file_prints_instead_of_the_approved_version(store: OrderStore) -> None:
    art = Image.new("RGBA", (4500, 5400), (0, 0, 0, 0))
    ImageDraw.Draw(art).ellipse((400, 400, 4000, 5000), fill=(30, 90, 160, 255))
    supplied = _supply(store, art)

    order = make_print_file(store.workspace, RECEIPT, at=AT)

    assert order.status == "finishing"
    assert (_print_dir(store) / layout.ORDER_PRINT_FILE).read_bytes() == supplied


def test_a_print_file_supplied_for_an_earlier_version_isn_t_printed(store: OrderStore) -> None:
    """The buyer asked for changes after it was supplied, and approved a later version."""
    art = Image.new("RGBA", (4500, 5400), (0, 0, 0, 0))
    supplied = _supply(store, art, version="v0")

    make_print_file(store.workspace, RECEIPT, at=AT)

    printed = (_print_dir(store) / layout.ORDER_PRINT_FILE).read_bytes()
    assert printed == _version(store).read_bytes() != supplied


def test_an_unexpected_failure_blocks_that_order_and_the_job_goes_on(
    store: OrderStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    approved_order(store, OTHER, cut_design())

    def locked(*_: object, **__: object) -> None:
        raise PermissionError("print.png is open in another program")

    monkeypatch.setattr(fulfilment, "print_gate_problems", locked)

    make_print_files(store.workspace, now=AT)

    for receipt in (RECEIPT, OTHER):
        order = store.require_custom(receipt)
        assert order.status == "blocked"
        assert order.blocked_reason is not None
        assert "open in another program" in order.blocked_reason.detail


def test_a_supplied_print_file_that_fails_a_gate_blocks_the_order(store: OrderStore) -> None:
    _supply(store, Image.new("RGB", (4500, 5400), (30, 90, 160)))

    order = make_print_file(store.workspace, RECEIPT, at=AT)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert NOT_TRANSPARENT in order.blocked_reason.detail


def test_the_job_makes_print_files_only_for_approved_orders(store: OrderStore) -> None:
    approved_order(store, OTHER, cut_design())
    transitions.blocked(store, OTHER, cause="print_file", detail="earlier failure", at=AT)

    make_print_files(store.workspace, now=AT)

    assert store.require_custom(RECEIPT).status == "finishing"
    assert store.require_custom(OTHER).status == "blocked"


def test_an_order_cancelled_while_it_is_checked_is_left_cancelled_and_the_job_goes_on(
    store: OrderStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    approved_order(store, OTHER, cut_design())
    first = min(RECEIPT, OTHER)

    def cancelled_meanwhile(*_: object, **__: object) -> list[str]:
        if store.require_custom(first).status != "cancelled":
            transitions.cancelled(store, first, at=AT)
        return []

    monkeypatch.setattr(fulfilment, "print_gate_problems", cancelled_meanwhile)

    make_print_files(store.workspace, now=AT)

    assert store.require_custom(first).status == "cancelled"
    assert store.require_custom(max(RECEIPT, OTHER)).status == "finishing"


def test_an_older_semi_transparency_setting_no_longer_changes_the_limit(
    store: OrderStore,
) -> None:
    """The limit is 2.5% for every shop: a settings.yaml that still names a stricter
    ``print_files.semi_transparent_limit`` loads, and the print file passes."""
    settings = store.workspace.root / "settings.yaml"
    strict = b"custom_designs:\n  print_files:\n    semi_transparent_limit: 0.0001\n"
    settings.write_bytes(strict)

    order = make_print_file(store.workspace, RECEIPT, at=AT)

    assert order.status == "finishing"


def test_a_supplied_file_too_small_for_the_print_area_is_blocked_with_the_size_it_needs(
    store: OrderStore,
) -> None:
    art = Image.new("RGBA", (3000, 3600), (0, 0, 0, 0))
    ImageDraw.Draw(art).ellipse((400, 400, 2600, 3200), fill=(30, 90, 160, 255))
    _supply(store, art)

    order = make_print_file(store.workspace, RECEIPT, at=AT)

    assert order.blocked_reason is not None
    assert order.blocked_reason.problems == [
        "3000x3600 is too small for the garment's print area: it needs at least 4050x4860."
    ]


def _png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def _good_print_file() -> bytes:
    art = Image.new("RGBA", (4500, 5400), (0, 0, 0, 0))
    ImageDraw.Draw(art).ellipse((400, 400, 4000, 5000), fill=(30, 90, 160, 255))
    return _png(art)


def _failed_its_gate(workspace: Workspace) -> None:
    store = OrderStore(workspace)
    approved_order(store, OTHER, cut_design(hatched=True))
    make_print_file(workspace, OTHER, at=AT)
    assert store.require_custom(OTHER).status == "blocked"


def test_a_supplied_print_file_that_passes_moves_the_blocked_order_on(
    workspace: Workspace,
) -> None:
    _failed_its_gate(workspace)
    good = _good_print_file()

    order = supply_print_file(workspace, OTHER, good, at=AT)

    assert order.status == "finishing"
    folder = workspace.order_dir(OTHER) / layout.ORDER_PRINT_DIR
    assert (folder / layout.ORDER_PRINT_FILE).read_bytes() == good
    approved = _version(OrderStore(workspace), OTHER).read_bytes()
    assert approved == cut_design(hatched=True), "the design the buyer saw never changes"


def test_a_supplied_print_file_that_fails_blocks_the_order_again_with_its_checks(
    workspace: Workspace,
) -> None:
    _failed_its_gate(workspace)

    order = supply_print_file(workspace, OTHER, _png(Image.new("RGB", (4500, 5400))), at=AT)

    assert order.status == "blocked"
    assert order.blocked_reason is not None
    assert NOT_TRANSPARENT in order.blocked_reason.problems


def test_a_print_file_can_be_supplied_only_while_the_order_is_blocked_on_it(
    store: OrderStore,
) -> None:
    with pytest.raises(ConflictError, match="not blocked on its print file"):
        supply_print_file(store.workspace, RECEIPT, _good_print_file(), at=AT)


def test_print_anyway_sends_the_failed_file_and_records_the_override(
    workspace: Workspace,
) -> None:
    _failed_its_gate(workspace)
    store = OrderStore(workspace)
    folder = workspace.order_dir(OTHER) / layout.ORDER_PRINT_DIR
    failed = _version(store, OTHER).read_bytes()
    reason = store.require_custom(OTHER).blocked_reason
    assert reason is not None
    problems = reason.problems
    assert problems
    assert "semi-transparent" in problems[0]

    order = print_anyway(workspace, OTHER, at=AT)

    assert order.status == "finishing"
    assert (folder / layout.ORDER_PRINT_FILE).read_bytes() == failed
    [override] = [e.payload for e in store.events(OTHER) if e.payload.get("override")]
    assert override["problems"] == problems
    assert "Printed anyway" in str(override["note"])


def test_print_anyway_needs_a_file_that_failed_its_checks(workspace: Workspace) -> None:
    store = OrderStore(workspace)
    approved_order(store, OTHER, b"not an image")
    make_print_file(workspace, OTHER, at=AT)

    with pytest.raises(TransitionRefusedError, match="no print file failed its checks"):
        print_anyway(workspace, OTHER, at=AT)

    assert store.require_custom(OTHER).status == "blocked"


def test_a_regular_order_gets_no_print_file(store: OrderStore) -> None:
    before = seed_regular_order(store.workspace, at=AT)

    make_print_files(store.workspace, now=AT)

    assert store.require_custom(RECEIPT).status == "finishing"
    assert_regular_order_untouched(store.workspace, before)
