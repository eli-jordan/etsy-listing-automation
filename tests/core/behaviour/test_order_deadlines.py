"""The ``deadlines`` job (technical design, *Timed work*; design.md, *Silence*; plan P5):
at the stated reply time a reminder is drafted for the seller to send; at the print-anyway
time the latest proof counts as approved and a printing notice is drafted. A reply before
either cancels it. Driven directly with a fixed clock."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.application.orders import deadlines
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.application.orders.deadlines import check_deadlines
from etsy_listings.core.application.receipts import reports
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.runs import new_run
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.orders import assert_regular_order_untouched, seed_regular_order

RECEIPT = 4269902218
SENT = datetime(2026, 12, 2, 18, 30, tzinfo=UTC)
MODEL = "nano-banana-2.1"


def _settings(root: Path, **custom_designs: object) -> None:
    path = root / "settings.yaml"
    document = (yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None) or {}
    document.setdefault("custom_designs", {}).update(custom_designs)
    path.write_bytes(yaml.safe_dump(document).encode())


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"proofs": [{"model": MODEL}]},
        etsy={"title": "Custom Pet Portrait Shirt, Woodcut Dog Tee"},
    )
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    store = OrderStore(workspace)
    ordered = SENT - timedelta(days=1)
    order = CustomPart(
        receipt=RECEIPT,
        listing=LISTING,
        variant=Variant(colour="Ivory", size="M"),
    )
    transitions.intake(
        store,
        order,
        at=ordered,
        fields=ReceiptFields(receipt=RECEIPT, ordered_at=ordered, buyer_first_name="Lena"),
    )
    transitions.run_requested(store, RECEIPT, job="photo-check", at=ordered)
    transitions.photo_checked(store, RECEIPT, problem=None, at=ordered)
    versions = [Version(id=f"v{n}", model=MODEL, made_at=ordered) for n in (1, 2)]
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, RECEIPT, at=ordered, current="v2")
    return store


def _send_proof(store: OrderStore) -> None:
    settings = store.workspace.capture_settings().custom_designs
    transitions.proof_sent(store, RECEIPT, at=SENT, settings=settings)


def _drafts(store: OrderStore) -> list[dict[str, Any]]:
    return [e.payload for e in store.events(RECEIPT) if "drafted" in e.payload]


def _after(hours: float) -> datetime:
    return SENT + timedelta(hours=hours)


def test_a_reminder_is_drafted_once_the_stated_reply_time_passes(store: OrderStore) -> None:
    _send_proof(store)

    check_deadlines(store.workspace, now=_after(23.9))
    assert (store.require_custom(RECEIPT).status, _drafts(store)) == ("proof_sent", [])

    check_deadlines(store.workspace, now=_after(24))
    check_deadlines(store.workspace, now=_after(24.2))

    assert store.require_custom(RECEIPT).status == "silent"
    (draft,) = _drafts(store)
    assert draft["drafted"] == "reminder"
    assert draft["text"].startswith("Hi Lena,")
    assert "your Custom Pet Portrait Shirt." in draft["text"]


def test_the_latest_proof_prints_once_the_print_anyway_time_passes(store: OrderStore) -> None:
    _send_proof(store)
    check_deadlines(store.workspace, now=_after(24))
    transitions.reminder_sent(store, RECEIPT, at=_after(25))

    check_deadlines(store.workspace, now=_after(47.9))
    assert store.require_custom(RECEIPT).status == "reminder_sent"

    check_deadlines(store.workspace, now=_after(48))

    order = store.require_custom(RECEIPT)
    assert (order.status, order.current_version, order.deadlines) == ("approved", "v2", None)
    assert order.version("v2").role == "approved"
    assert [d["drafted"] for d in _drafts(store)] == ["reminder", "printing-notice"]
    assert "printing with the design as shown" in _drafts(store)[-1]["text"]


def test_both_times_come_from_the_settings(store: OrderStore) -> None:
    _settings(store.workspace.root, reply_within_hours=6, print_anyway_after_hours=10)
    _send_proof(store)

    check_deadlines(store.workspace, now=_after(6))
    assert store.require_custom(RECEIPT).status == "silent"

    check_deadlines(store.workspace, now=_after(10))
    assert store.require_custom(RECEIPT).status == "approved"


def test_a_server_down_past_both_times_prints_and_drafts_only_the_notice(
    store: OrderStore,
) -> None:
    """A late reminder saying there is still time would be untrue once the proof prints."""
    _send_proof(store)

    check_deadlines(store.workspace, now=_after(60))
    check_deadlines(store.workspace, now=_after(61))

    assert store.require_custom(RECEIPT).status == "approved"
    assert [d["drafted"] for d in _drafts(store)] == ["printing-notice"]


@pytest.mark.parametrize("classification", ["approval", "changes", "question"])
def test_a_reply_before_the_reminder_cancels_both(store: OrderStore, classification: Any) -> None:
    _send_proof(store)
    transitions.reply_classified(
        store,
        RECEIPT,
        classification=classification,
        at=_after(2),
        settings=CustomDesignsSettings(),
    )
    before = store.require_custom(RECEIPT)

    check_deadlines(store.workspace, now=_after(24))
    check_deadlines(store.workspace, now=_after(48))

    assert store.require_custom(RECEIPT) == before
    assert _drafts(store) == []


def test_a_reply_after_the_reminder_cancels_the_print_anyway(store: OrderStore) -> None:
    _send_proof(store)
    check_deadlines(store.workspace, now=_after(24))
    transitions.reply_classified(
        store, RECEIPT, classification="question", at=_after(30), settings=CustomDesignsSettings()
    )

    check_deadlines(store.workspace, now=_after(48))

    assert store.require_custom(RECEIPT).status == "question"
    assert [d["drafted"] for d in _drafts(store)] == ["reminder"]


@pytest.mark.parametrize("attempts", [0, 1, 2])
def test_a_reply_still_being_read_holds_the_print_anyway(store: OrderStore, attempts: int) -> None:
    """The buyer replied in time; its reading turn is waiting, out in T3 Code, or sent again
    (ADR-0070). The old proof mustn't print meanwhile."""
    _send_proof(store)
    said = CapturedMessage(id="m1", sender="buyer", text="please change the ears")
    reports.record_captured(store.workspace, RECEIPT, [said], at=_after(47))
    order = store.require(RECEIPT)
    tried = order.with_turn("m1", lambda t: t.model_copy(update={"read_attempts": attempts}))
    store.save(tried)

    check_deadlines(store.workspace, now=_after(48))

    assert store.require_custom(RECEIPT).status == "proof_sent"
    assert _drafts(store) == []


@pytest.mark.parametrize("state", ["queued", "running", "asking", "blocked"])
def test_a_classify_run_left_from_before_holds_the_print_anyway(
    store: OrderStore, state: Any
) -> None:
    """Until the reading job takes such a run over, its reply counts as still being read."""
    _send_proof(store)
    new_run(
        store.workspace,
        RECEIPT,
        job="classify",
        notes="please change the ears",
        at=_after(47),
        state=state,
    )

    check_deadlines(store.workspace, now=_after(48))

    assert store.require_custom(RECEIPT).status == "proof_sent"
    assert _drafts(store) == []


def test_a_deadline_that_fails_is_logged_and_tried_next_run(
    store: OrderStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    _send_proof(store)
    passed: list[int] = []

    def flaky(_store: OrderStore, receipt: int, *_: object) -> None:
        passed.append(receipt)
        raise OSError("the order folder is locked")

    monkeypatch.setattr(deadlines, "_pass", flaky)

    check_deadlines(store.workspace, now=_after(48))

    assert passed == [RECEIPT]


def test_a_regular_order_has_no_reply_clock(store: OrderStore) -> None:
    _send_proof(store)
    before = seed_regular_order(store.workspace, at=_after(24))

    check_deadlines(store.workspace, now=_after(24))

    assert store.require_custom(RECEIPT).status == "silent"
    assert_regular_order_untouched(store.workspace, before)
