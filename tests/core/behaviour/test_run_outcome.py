"""What a design run's work does to its order, driven through ``run_outcome``: each run's
versions, its photo check, a print file it supplies and how it ends."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.application.orders import run_outcome
from etsy_listings.core.clients.t3 import ThreadRun
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, Version, transitions
from etsy_listings.core.orders.runs import RunJob, RunRecord
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.orders import order_run
from tests.support.t3 import key_design

RECEIPT = 4270811257
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
NB = "nano-banana-2.1"
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}
SENTENCE = "Half of Maple's face is in shadow."


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root, kind="custom", custom={"questions": [PHOTO], "proofs": [{"model": NB}]}
    )
    workspace = Workspace.discover(root_override=workspace_root)
    order = CustomPart(receipt=RECEIPT, listing=LISTING, variant=Variant(colour="Black", size="L"))
    transitions.intake(OrderStore(workspace), order, at=NOW)
    return workspace


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    return OrderStore(workspace)


@dataclass
class _Runs:
    """The generate runs an accepted photo asks for."""

    generated: list[tuple[int, str]] = field(default_factory=list)

    def generate(self, receipt: int, *, notes: str, at: datetime) -> None:
        self.generated.append((receipt, notes))


def _checking(store: OrderStore) -> None:
    transitions.run_requested(store, RECEIPT, job="photo-check", at=NOW)


def _generating(store: OrderStore) -> None:
    _checking(store)
    transitions.photo_checked(store, RECEIPT, problem=None, at=NOW)


def _needing_photo(store: OrderStore) -> None:
    _checking(store)
    transitions.photo_checked(store, RECEIPT, problem=SENTENCE, at=NOW)


def _run(store: OrderStore, job: RunJob, *versions: str, **fields: Any) -> RunRecord:
    record = order_run(store.workspace, RECEIPT, job=job, at=NOW, state="running")
    return record.model_copy(update={"versions": list(versions), **fields})


def _saved(store: OrderStore, record: RunRecord, version: str) -> RunRecord:
    """The run saves ``version``, as ``add-version`` does, and tells the module."""
    made = Version(id=version, model=NB, made_at=NOW)
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"versions": [*o.versions, made]}))
    run_outcome.version_saved(store, record, version, at=NOW)
    return record.model_copy(update={"versions": [*record.versions, version]})


def _order(store: OrderStore) -> CustomPart:
    return store.require_custom(RECEIPT)


def _triggers(store: OrderStore) -> list[str]:
    return [e.payload["trigger"] for e in store.events(RECEIPT) if e.kind == "status"]


def _notes(store: OrderStore) -> list[str]:
    return [e.payload["note"] for e in store.events(RECEIPT) if e.payload.get("note")]


def test_a_run_s_first_version_is_the_proof_and_its_finish_then_moves_nothing(
    store: OrderStore, caplog: pytest.LogCaptureFixture
) -> None:
    _generating(store)
    record = _run(store, "generate")

    record = _saved(store, record, "v1")
    reviewed = _order(store)
    assert (reviewed.status, reviewed.current_version) == ("awaiting_review", "v1")
    assert run_outcome.wanted(record, reviewed), "the run carries on after its first version"

    record = _saved(store, record, "v2")
    before = store.events(RECEIPT)
    with caplog.at_level(logging.INFO):
        run_outcome.run_ended(store, record, ThreadRun("completed"), NOW)

    assert (_order(store).status, _order(store).current_version) == ("awaiting_review", "v1")
    assert store.events(RECEIPT) == before
    assert "moved on" not in caplog.text


def test_a_run_that_ends_still_generating_shows_its_first_version(store: OrderStore) -> None:
    """A run resumed after it stopped to ask, finished on what it had saved."""
    _generating(store)

    run_outcome.run_ended(store, _run(store, "edit", "v3", "v4"), ThreadRun("completed"), NOW)

    assert (_order(store).status, _order(store).current_version) == ("awaiting_review", "v3")


def test_a_run_that_saved_no_version_blocks_its_order(store: OrderStore) -> None:
    _generating(store)

    run_outcome.run_ended(store, _run(store, "generate"), ThreadRun("completed"), NOW)

    reason = _order(store).blocked_reason
    assert reason is not None
    assert (reason.cause, reason.detail, reason.resume) == (
        "run_failed",
        run_outcome.NO_VERSIONS,
        "generating",
    )


def test_a_run_that_stops_to_ask_leaves_its_order_where_it_is(store: OrderStore) -> None:
    _generating(store)

    run_outcome.run_ended(store, _run(store, "generate"), ThreadRun("asking"), NOW)

    assert _order(store).status == "generating"


@pytest.mark.parametrize(
    ("outcome", "cause", "detail"),
    [
        ("failed", "run_failed", "The agent crashed."),
        ("timed_out", "run_failed", "The agent crashed."),
        ("not_running", "t3_not_running", "The agent crashed."),
    ],
)
def test_a_run_that_fails_blocks_its_order_until_retried(
    store: OrderStore, outcome: Any, cause: str, detail: str
) -> None:
    _generating(store)

    run_outcome.run_ended(store, _run(store, "generate"), ThreadRun(outcome, error=detail), NOW)

    reason = _order(store).blocked_reason
    assert (_order(store).status, reason and reason.cause, reason and reason.detail) == (
        "blocked",
        cause,
        detail,
    )


def test_a_run_whose_order_moved_on_moves_nothing(
    store: OrderStore, caplog: pytest.LogCaptureFixture
) -> None:
    _generating(store)
    record = _run(store, "generate")
    transitions.cancelled(store, RECEIPT, at=NOW)

    with caplog.at_level(logging.INFO):
        run_outcome.run_ended(store, record, ThreadRun("failed", error="x"), NOW)

    assert _order(store).status == "cancelled"
    assert not run_outcome.wanted(record, _order(store))
    assert "moved on to cancelled" in caplog.text


def test_a_photo_check_that_fails_the_photo_asks_for_a_new_one(store: OrderStore) -> None:
    _checking(store)
    record = _run(store, "photo-check", photo_problem=SENTENCE)

    run_outcome.run_ended(store, record, ThreadRun("completed"), NOW)

    assert (_order(store).status, _order(store).photo_problem) == ("needs_photo", SENTENCE)


def test_a_photo_check_that_passes_the_photo_with_its_crop_starts_the_design(
    store: OrderStore,
) -> None:
    _checking(store)
    crop = store.workspace.order_dir(RECEIPT) / layout.ORDER_PHOTO_DIR / layout.ORDER_CROP_FILE
    crop.parent.mkdir(parents=True, exist_ok=True)
    crop.write_bytes(key_design())

    run_outcome.run_ended(
        store, _run(store, "photo-check", crop_saved=True), ThreadRun("completed"), NOW
    )

    assert _order(store).status == "generating"


def test_a_photo_check_that_passes_the_photo_without_a_crop_blocks_it(store: OrderStore) -> None:
    _checking(store)

    run_outcome.run_ended(store, _run(store, "photo-check"), ThreadRun("completed"), NOW)

    reason = _order(store).blocked_reason
    assert (reason and reason.cause, reason and reason.detail) == (
        "run_failed",
        run_outcome.NO_CROP,
    )


def test_a_session_s_version_accepts_the_photo_and_is_the_proof(store: OrderStore) -> None:
    _needing_photo(store)

    _saved(store, _run(store, "session"), "v1")

    order = _order(store)
    assert (order.status, order.current_version, order.photo_problem) == (
        "awaiting_review",
        "v1",
        None,
    )
    assert _triggers(store)[-2:] == ["photo_accepted", "run_finished"]
    assert _notes(store) == [run_outcome.PHOTO_ACCEPTED]


def test_a_session_s_passing_photo_check_accepts_the_photo_and_queues_the_design(
    store: OrderStore,
) -> None:
    _needing_photo(store)
    runs = _Runs()

    run_outcome.session_photo_checked(
        store, _run(store, "session"), problem=None, runs=runs, at=NOW
    )

    assert (_order(store).status, _order(store).photo_problem) == ("generating", None)
    assert _triggers(store)[-1] == "photo_accepted"
    assert runs.generated == [(RECEIPT, run_outcome.PHOTO_ACCEPTED)]


def test_a_session_s_failing_photo_check_rewrites_the_photo_request(store: OrderStore) -> None:
    _needing_photo(store)
    runs = _Runs()

    run_outcome.session_photo_checked(
        store, _run(store, "session"), problem="Please send a side view.", runs=runs, at=NOW
    )

    order = _order(store)
    assert (order.status, order.photo_problem) == ("needs_photo", "Please send a side view.")
    assert runs.generated == []


@pytest.mark.parametrize("job", ["photo-check", "generate"])
def test_a_run_asked_for_on_an_order_that_needs_a_photo_drops_its_sentence(
    store: OrderStore, job: Any
) -> None:
    """A buyer's new photo (checked again) or the seller's *generate anyway*: the photo
    request's sentence no longer applies, as when a session accepts the photo."""
    _needing_photo(store)

    transitions.run_requested(store, RECEIPT, job=job, at=NOW)

    assert _order(store).photo_problem is None


def test_a_design_run_s_print_file_waits_for_its_version_to_be_approved(
    store: OrderStore,
) -> None:
    _generating(store)
    record = _saved(store, _run(store, "generate"), "v1")

    path = run_outcome.print_file_supplied(store.workspace, record, key_design(), [], at=NOW)

    assert path.read_bytes() == key_design()
    assert _order(store).status == "awaiting_review"
    assert _notes(store) == ["The design agent supplied the print file for v1."]


@pytest.mark.parametrize(
    ("job", "status", "versions", "wanted"),
    [
        ("photo-check", "photo_check", (), True),
        ("photo-check", "generating", (), False),
        ("generate", "generating", (), True),
        ("edit", "generating", (), True),
        ("generate", "awaiting_review", ("v1",), True),
        ("generate", "proof_ready", ("v1",), False),
        ("generate", "awaiting_review", (), False),
        ("generate", "proof_sent", ("v1",), False),
        ("generate", "cancelled", ("v1",), False),
        ("session", "cancelled", (), True),
        ("classify", "cancelled", (), True),
    ],
)
def test_a_run_is_wanted_while_its_order_waits_on_its_work(
    store: OrderStore, job: Any, status: Any, versions: tuple[str, ...], *, wanted: bool
) -> None:
    record = _run(store, job, *versions)
    order = _order(store).model_copy(update={"status": status})

    assert run_outcome.wanted(record, order) is wanted
