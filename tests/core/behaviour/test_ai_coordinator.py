"""``core/application/ai/coordinator.py``: AI coordination called directly --
no FastAPI, no TestClient (module-structure plan, PR 9).

One active run per listing, the refusals a manual run meets (an unsaved or
unready listing, a pending batch row, a deploy holding the listing), the
deploy-to-AI handoff (ADR-0050), and the coordinator's lifetime: built
without a thread, started with interrupted rows returned to the queue, and
stopped so that nothing new starts while active runs are cancelled
(ADR-0048). The HTTP mapping of each answer is
``tests/server/contract/test_ai_runs_api.py``'s and ``test_ai_seo_api.py``'s.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Iterator
from pathlib import Path

import pytest

from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.ai.registry import AiRun, Conflict
from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.refusals import (
    AiNotReadyError,
    ListingDeployingError,
    ListingDraftingInBatchError,
    ListingMissingError,
)
from etsy_listings.core.batches import Batch, BatchStore, StagingStore, confirm, stage_pngs
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.ai_runs import (
    ChainProvider,
    seed_prompts,
    seeded_market,
    wait_for,
    wait_until_finished,
)
from tests.support.batches import LISTING_TEMPLATE, a_listing_template, png, uploads
from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import copy_listing, edit_listing


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    seed_prompts(workspace_root)
    workspace = Workspace.discover(root_override=workspace_root)
    a_listing_template(workspace)
    return workspace


@pytest.fixture
def provider() -> ChainProvider:
    return ChainProvider()


@pytest.fixture
def batches(workspace: Workspace) -> BatchStore:
    return BatchStore(workspace)


@pytest.fixture
def gate() -> JobGate:
    """The backup's pause, never paused unless a test pauses it."""
    return JobGate()


@pytest.fixture
def ai(
    workspace: Workspace, provider: ChainProvider, batches: BatchStore, gate: JobGate
) -> Iterator[AiCoordinator]:
    market = seeded_market()
    coordinator = AiCoordinator(
        workspace,
        proposals=ProposalStore(workspace),
        batches=batches,
        providers=lambda _workspace, _ai: [provider],
        market_client=lambda _workspace: market,
        gate=gate,
    )
    yield coordinator
    coordinator.stop()


def _batch(workspace: Workspace, batches: BatchStore, *names: str) -> Batch:
    """A confirmed batch whose rows are queued, created without waking any
    queue -- what a confirm leaves on disk."""
    staging = StagingStore(workspace)
    files = [(f"{name}.png", png(i + 1)) for i, name in enumerate(names)]
    session = stage_pngs(staging, LISTING_TEMPLATE, uploads(*files))
    return confirm(workspace, staging, batches, session.id)


def _states(batches: BatchStore, batch: Batch) -> list[str | None]:
    loaded = batches.load(batch.id)
    assert loaded is not None
    return [row.ai for row in loaded.rows]


def _started(result: AiRun | Conflict) -> AiRun:
    assert isinstance(result, AiRun), result
    return result


# ----------------------------------------------------------- manual runs


def test_constructing_the_coordinator_starts_no_thread(
    workspace: Workspace, provider: ChainProvider, batches: BatchStore
) -> None:
    before = {thread.ident for thread in threading.enumerate()}

    AiCoordinator(
        workspace,
        proposals=ProposalStore(workspace),
        batches=batches,
        providers=lambda _workspace, _ai: [provider],
        market_client=lambda _workspace: None,
    )

    assert {thread.ident for thread in threading.enumerate()} == before


def test_a_manual_run_drafts_researches_and_caches_its_proposal(
    ai: AiCoordinator, workspace: Workspace
) -> None:
    run = wait_until_finished(_started(ai.start_run(LISTING, draft_brief=False)))

    assert (run.phase, run.origin) == ("done", "manual")
    assert ProposalStore(workspace).load(LISTING) is not None


def test_a_second_run_for_an_active_listing_names_the_first(
    ai: AiCoordinator, provider: ChainProvider
) -> None:
    gate = provider.gate("queries")
    first = _started(ai.start_run(LISTING, draft_brief=False))

    again = ai.start_run(LISTING, draft_brief=False)

    assert again == Conflict(active_run=first.id)
    gate.set()
    wait_until_finished(first)
    assert _started(ai.start_run(LISTING, draft_brief=False)).id != first.id


def test_an_unsaved_listing_is_refused(ai: AiCoordinator) -> None:
    with pytest.raises(ListingMissingError):
        ai.start_run("never-saved", draft_brief=False)


def test_an_unready_listing_is_refused_with_the_rule_that_failed(
    ai: AiCoordinator, workspace_root: Path
) -> None:
    edit_listing(workspace_root, brief="")

    with pytest.raises(AiNotReadyError) as refused:
        ai.start_run(LISTING, draft_brief=False)

    assert str(refused.value) == "the listing brief is empty"
    assert ai.blocked(LISTING) is None, "the button drafts an empty brief"
    assert ai.registry.latest(LISTING) is None


@pytest.mark.parametrize(
    ("source", "key"),
    [
        (b"ai:\n  step_limit_minutes: 99\n", "ai.step_limit_minutes"),
        (b"ai:\n  run_limit_minutes: 5\n", "ai.run_limit_minutes"),
        (b"ai:\n  providers: []\n", "ai.providers"),
        (b"ai: [\n", "not valid YAML"),
    ],
)
def test_invalid_settings_refuse_a_run_and_block_batches_naming_the_key(
    ai: AiCoordinator, workspace: Workspace, provider: ChainProvider, source: bytes, key: str
) -> None:
    workspace.settings_file().write_bytes(source)

    with pytest.raises(AiNotReadyError) as refused:
        ai.start_run(LISTING, draft_brief=True)

    assert key in str(refused.value)
    assert "settings.yaml" in str(refused.value)
    assert str(ai.blocked(LISTING)) == str(refused.value)
    blocked = ai.queue.blocked()
    assert blocked is not None
    assert key in blocked.message
    assert "staging is kept" in blocked.remedy
    assert ai.registry.latest(LISTING) is None
    assert provider.calls == []
    assert workspace.settings_file().read_bytes() == source


# ---------------------------------------------------------------- batches


def test_a_pending_batch_row_owns_its_listing_s_ai(
    ai: AiCoordinator, workspace: Workspace, batches: BatchStore
) -> None:
    """ADR-0048: two runs must never own one listing, even before the queue
    has started the row's run."""
    _batch(workspace, batches, "night-hike-club")

    with pytest.raises(ListingDraftingInBatchError):
        ai.start_run("night-hike-club", draft_brief=True)

    assert isinstance(ai.blocked("night-hike-club"), ListingDraftingInBatchError)
    assert ai.blocked(LISTING) is None


def test_start_returns_interrupted_rows_to_the_queue_and_drafts_them(
    ai: AiCoordinator, workspace: Workspace, batches: BatchStore
) -> None:
    """A run does not survive its server, so a row a previous one left
    ``running`` is queued again and reruns (ADR-0048)."""
    batch = _batch(workspace, batches, "night-hike-club")
    with batches.lock(batch.id):
        loaded = batches.load(batch.id)
        assert loaded is not None
        loaded.rows[0] = loaded.rows[0].model_copy(update={"ai": "running"})
        batches.save(loaded)

    ai.start()

    wait_for(lambda: _states(batches, batch) == ["done"])
    record = ProposalStore(workspace).load("night-hike-club")
    assert record is None
    assert workspace.load_listing("night-hike-club").brief.strip()


def test_stop_cancels_active_runs_and_starts_nothing_more(
    ai: AiCoordinator, workspace: Workspace, batches: BatchStore, provider: ChainProvider
) -> None:
    """Shutdown order (ADR-0048): the queue stops before the runs are
    cancelled, so a run ending on the way out frees no slot for the next
    row. The cancelled row stays ``running``, for the next start to rerun."""
    provider.gate("brief")
    batch = _batch(workspace, batches, "night-hike-club", "cedar-trail")
    # A slow listener: a run ending gives a dispatcher still running the
    # time to answer the wake its ending sent, before the stop returns.
    ai.registry.subscribe(lambda _run: ai.queue.wait_idle(timeout=0.5))
    ai.start()
    wait_for(provider.started["brief"].is_set)

    ai.stop()

    assert provider.cancelled == ["brief"], "the provider call was killed"
    assert provider.count("brief") == 1
    assert _states(batches, batch) == ["running", "queued"]
    assert ai.registry.active() == []


# ---------------------------------------------------------------- deploys


def test_a_deploy_stops_the_listing_s_run_and_refuses_new_ones_until_it_ends(
    ai: AiCoordinator, provider: ChainProvider
) -> None:
    """ADR-0050: the run is stopped and awaited before the deploy reads the
    listing; while the deploy holds it, a new run is refused."""
    provider.gate("queries")
    run = _started(ai.start_run(LISTING, draft_brief=False))
    wait_for(provider.started["queries"].is_set)

    with ai.yield_to_deploy([LISTING]):
        assert run.phase == "cancelled"
        assert provider.cancelled == ["queries"]
        with pytest.raises(ListingDeployingError):
            ai.start_run(LISTING, draft_brief=False)
        assert isinstance(ai.blocked(LISTING), ListingDeployingError)

    assert ai.blocked(LISTING) is None
    assert _started(ai.start_run(LISTING, draft_brief=False)).id != run.id


def test_a_deploy_cancels_the_listing_s_queued_rows_for_good(
    ai: AiCoordinator, workspace: Workspace, batches: BatchStore
) -> None:
    """``cancelled_by_deploy`` is not resumed: no proposal lands on a
    listing after its deploy unless the seller retries the row."""
    batch = _batch(workspace, batches, "night-hike-club")

    with ai.yield_to_deploy(["night-hike-club"]):
        assert _states(batches, batch) == ["cancelled_by_deploy"]
    ai.queue.resume(batch.id)

    assert _states(batches, batch) == ["cancelled_by_deploy"]


# -------------------------------------------------------- pausing for a backup


def test_while_paused_a_manual_run_is_accepted_queued_and_starts_on_resume(
    ai: AiCoordinator, gate: JobGate, provider: ChainProvider, workspace_root: Path
) -> None:
    """Plan decision P4: a manual run never queued before, so a pause holds
    it in a ``queued`` phase; resume starts every held run."""
    copy_listing(workspace_root, "second")
    gate.pause()

    first = _started(ai.start_run(LISTING, draft_brief=False))
    second = _started(ai.start_run("second", draft_brief=False))
    time.sleep(0.2)

    assert (first.phase, second.phase) == ("queued", "queued")
    assert provider.calls == [], "a provider was called while the gate was paused"
    assert ai.start_run(LISTING, draft_brief=False) == Conflict(active_run=first.id)

    gate.resume()

    assert wait_until_finished(first).phase == "done", first.events
    assert wait_until_finished(second).phase == "done", second.events


def test_a_run_starts_when_created_unless_a_backup_holds_it_until_resume(
    ai: AiCoordinator, gate: JobGate, provider: ChainProvider, workspace_root: Path
) -> None:
    """AI Mode's timer counts generating time, not the wait for a backup."""
    copy_listing(workspace_root, "second")
    unheld = _started(ai.start_run("second", draft_brief=False))
    gate.pause()
    held = _started(ai.start_run(LISTING, draft_brief=False))
    time.sleep(0.05)

    assert unheld.started_at == unheld.created_at
    assert held.started_at is None

    gate.resume()
    wait_until_finished(held)

    assert held.started_at is not None
    assert held.started_at > held.created_at


def test_a_held_run_cancelled_ends_without_starting(
    ai: AiCoordinator, gate: JobGate, provider: ChainProvider
) -> None:
    gate.pause()
    run = _started(ai.start_run(LISTING, draft_brief=False))

    assert run.request_stop("cancelled")
    assert run.phase == "cancelled"
    gate.resume()
    time.sleep(0.2)

    assert provider.calls == []
    assert run.phase == "cancelled"


def test_a_backup_waits_for_the_manual_run_in_flight_and_names_it(
    ai: AiCoordinator, gate: JobGate, provider: ChainProvider
) -> None:
    release = provider.gate("queries")
    run = _started(ai.start_run(LISTING, draft_brief=False))
    wait_for(provider.started["queries"].is_set)
    gate.pause()
    named: list[str] = []
    result: list[bool] = []
    waiter = threading.Thread(
        target=lambda: result.append(gate.wait_idle(waiting=named.append)), daemon=True
    )

    waiter.start()
    waiter.join(0.2)
    assert waiter.is_alive(), "the backup did not wait for the AI run in flight"
    release.set()
    waiter.join(15)

    assert result == [True]
    assert named == [f"AI run for {LISTING}"]
    assert run.finished


def test_shutdown_during_a_pause_drops_the_held_run(
    ai: AiCoordinator, gate: JobGate, provider: ChainProvider
) -> None:
    gate.pause()
    run = _started(ai.start_run(LISTING, draft_brief=False))

    gate.stop()
    ai.stop()

    assert run.phase == "cancelled"
    assert provider.calls == []
