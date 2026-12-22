"""An order's versions are composed on its mockup in the background, by the same worker as the
listings' gallery scenes and ahead of them."""

from __future__ import annotations

import logging
import threading
from datetime import UTC, datetime
from pathlib import Path

import pytest

from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.scene_warming import SceneWarmer
from etsy_listings.core.orders import OrderMockup, OrderStore, transitions
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import orders
from tests.support.builders import FIXTURE_LISTING
from tests.support.marigold import marigold_template
from tests.support.scenes import expected_scene

WAIT = 30.0
LISTING_SCENE = f"{FIXTURE_LISTING} on flat-lay-01"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return orders.seed_custom_orders(workspace_root)


class Recorder:
    """What the warmer draws, in order: a listing's scene or an order's version."""

    def __init__(self) -> None:
        self.drawn: list[str] = []
        self.entered = threading.Event()
        self.release = threading.Event()
        self.release.set()

    def warmer(self, workspace: Workspace, *, gate: JobGate | None = None) -> SceneWarmer:
        return SceneWarmer(
            workspace,
            scenes=lambda _workspace, _name: [("flat-lay-01", None, None)],
            warm=lambda _workspace, name, template, *_: self._draw(f"{name} on {template}"),
            warm_version=lambda _workspace, receipt, version: self._draw(f"{receipt} {version}"),
            waiting=lambda _workspace: [],
            gate=gate,
        )

    def _draw(self, picture: str) -> None:
        self.drawn.append(picture)
        self.entered.set()
        assert self.release.wait(WAIT)


def _finish(warmer: SceneWarmer) -> None:
    warmer.start()
    try:
        assert warmer.wait_idle(timeout=WAIT)
    finally:
        warmer.stop()


def _versions(receipt: int, *ids: str) -> list[str]:
    return [f"{receipt} {version}" for version in ids]


def test_an_order_is_drawn_before_the_listings_already_waiting(workspace: Workspace) -> None:
    recorder = Recorder()
    warmer = recorder.warmer(workspace)
    warmer.request(FIXTURE_LISTING)
    warmer.request_order(orders.PICK)
    warmer.request_order(orders.PROOF_SENT)

    _finish(warmer)

    assert recorder.drawn == [
        *_versions(orders.PICK, "v1", "v2"),
        *_versions(orders.PROOF_SENT, "v1"),
        LISTING_SCENE,
    ]


def test_an_order_asked_for_twice_is_drawn_once(workspace: Workspace) -> None:
    recorder = Recorder()
    warmer = recorder.warmer(workspace)
    warmer.request_order(orders.PICK)
    warmer.request_order(orders.PICK)

    _finish(warmer)

    assert recorder.drawn == _versions(orders.PICK, "v1", "v2")


def test_the_version_on_show_is_drawn_first(workspace: Workspace) -> None:
    recorder = Recorder()
    warmer = recorder.warmer(workspace)
    warmer.request_order(orders.REVISION)

    _finish(warmer)

    assert recorder.drawn == _versions(orders.REVISION, "v3", "v1", "v2")


def test_a_backup_holds_an_order_and_an_order_asked_for_meanwhile_still_goes_first(
    workspace: Workspace,
) -> None:
    recorder, gate = Recorder(), JobGate()
    warmer = recorder.warmer(workspace, gate=gate)
    warmer.start()
    try:
        assert warmer.wait_idle(timeout=WAIT)
        gate.pause()
        warmer.request(FIXTURE_LISTING)
        assert not warmer.wait_idle(timeout=0.3)
        warmer.request_order(orders.PROOF_SENT)
        assert not warmer.wait_idle(timeout=0.3)
        assert recorder.drawn == []

        gate.resume()
        assert warmer.wait_idle(timeout=WAIT)
    finally:
        gate.stop()
        warmer.stop()

    assert recorder.drawn == [*_versions(orders.PROOF_SENT, "v1"), LISTING_SCENE]


def test_a_backup_waits_for_the_order_being_drawn_and_names_it(workspace: Workspace) -> None:
    recorder, gate = Recorder(), JobGate()
    recorder.release.clear()
    warmer = recorder.warmer(workspace, gate=gate)
    warmer.start()
    try:
        warmer.request_order(orders.PROOF_SENT)
        assert recorder.entered.wait(WAIT)
        assert gate.waiting_for == f"Drawing order {orders.PROOF_SENT}'s mockups"
    finally:
        recorder.release.set()
        warmer.stop()


def _use_mockup(workspace: Workspace, receipt: int, template: str) -> None:
    mockup = OrderMockup(template=template)
    OrderStore(workspace).update_custom(receipt, lambda o: o.model_copy(update={"mockup": mockup}))


def test_what_cannot_be_drawn_is_skipped_quietly_and_the_next_order_is_drawn(
    workspace: Workspace, caplog: pytest.LogCaptureFixture
) -> None:
    """In turn: an order gone, one with no versions, one cancelled after it was asked for, one
    whose shirt colour has no photo, and one on a template nobody prepared."""
    marigold_template(workspace.root)
    _use_mockup(workspace, orders.REVISION, "shirt")
    versions = workspace.order_dir(orders.PICK) / "versions"
    (versions / "v1.png").unlink()
    warmer = SceneWarmer(workspace, waiting=lambda _workspace: [])
    asked = (
        1,
        orders.NEEDS_PHOTO,
        orders.PROOF_SENT,
        orders.PRINTIFY,
        orders.REVISION,
        orders.PICK,
    )
    for receipt in asked:
        warmer.request_order(receipt)
    transitions.cancelled(OrderStore(workspace), orders.PROOF_SENT, at=datetime.now(UTC))

    with caplog.at_level(logging.INFO):
        _finish(warmer)

    drawn = [path.read_bytes() for path in workspace.scene_cache_dir().rglob("*") if path.is_file()]
    design = f"orders/{orders.PICK}/versions/v2.png"
    assert drawn == [expected_scene(workspace.root, orders.TEMPLATE, "ivory", {"ivory": design})], (
        "a missing file doesn't keep the order's other version from being drawn"
    )
    assert [r.getMessage() for r in caplog.records if r.name.endswith("scene_warming")] == []


def test_orders_that_cannot_be_listed_at_the_start_do_not_stop_the_warmer(
    workspace: Workspace, caplog: pytest.LogCaptureFixture
) -> None:
    def unreadable(_workspace: Workspace) -> list[int]:
        raise RuntimeError("a bug")

    warmer = SceneWarmer(workspace, waiting=unreadable)
    warmer.start()
    try:
        warmer.request_order(orders.PICK)
        assert warmer.wait_idle(timeout=WAIT)
    finally:
        warmer.stop()

    assert any(workspace.scene_cache_dir().rglob("*"))
    assert "orders waiting" in caplog.text
