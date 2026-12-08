"""``etsy-listings migrate cache-records``: confirmed batches and AI proposals leave ``.cache/``
for ``.state/``, the app refuses a workspace that still keeps them in ``.cache``, a batch's
Retry works from its new place, and a proposal keeps the seller's choices (ADR-0071)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application import cache_records_migration
from etsy_listings.core.application.cache_records_migration import (
    UnmigratedCacheRecordsError,
    migrate,
    refuse_unmigrated,
)
from etsy_listings.core.application.records_move import RecordsClashError
from etsy_listings.core.batches import (
    Batch,
    BatchStore,
    StagingStore,
    confirm,
    retry_row,
    stage_pngs,
)
from etsy_listings.core.workspace.trees import remove_tree
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.ai_runs import seed_proposal
from tests.support.batches import a_listing_template, png, uploads

NOW = datetime(2026, 12, 8, 12, 0, 5, tzinfo=UTC)
DESIGNS = (("cedar-trail.png", png(2)), ("lake_loop.png", png(3)))


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    workspace = Workspace.discover(root_override=workspace_root)
    a_listing_template(workspace)
    return workspace


def _old(workspace: Workspace) -> Path:
    return workspace.root / ".cache" / "batches"


def _new(workspace: Workspace) -> Path:
    return workspace.root / ".state" / "batches"


def _files(folder: Path) -> dict[str, bytes]:
    return {
        p.relative_to(folder).as_posix(): p.read_bytes() for p in folder.rglob("*") if p.is_file()
    }


def _old_batch(workspace: Workspace) -> Batch:
    """A confirmed batch whose second row failed, so it keeps that row's upload beside its
    frozen listing template, moved to where the app kept batches before 2026-12-08."""
    staging = StagingStore(workspace)
    session = stage_pngs(staging, "heavyweight-tee", uploads(*DESIGNS), now=NOW).id
    workspace.design_file("lake-loop").mkdir(parents=True)  # a real write failure
    batch = confirm(workspace, staging, BatchStore(workspace), session, now=NOW)
    assert [row.creation for row in batch.rows] == ["created", "failed"]
    workspace.design_file("lake-loop").rmdir()
    if not _old(workspace).exists():
        _old(workspace).parent.mkdir(parents=True, exist_ok=True)
        _new(workspace).replace(_old(workspace))
    return batch


def test_each_batch_moves_under_state_with_its_template_and_uploads(workspace: Workspace) -> None:
    batch = _old_batch(workspace)
    before = _files(_old(workspace))
    assert any(name.startswith(f"{batch.id}/template/") for name in before)
    assert any(name.startswith(f"{batch.id}/uploads/") for name in before)

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert _files(_new(workspace)) == before
    assert not _old(workspace).exists()
    assert sorted(summary.moved) == [
        (f".cache/batches/{batch.id}", f".state/batches/{batch.id}"),
        (f".cache/batches/{batch.id}.json", f".state/batches/{batch.id}.json"),
    ]
    assert summary.backup is not None
    assert summary.backup.parent == workspace.migrations_dir()
    assert summary.backup.name.startswith("cache-records-")
    moves = json.loads((summary.backup / "moves.json").read_bytes())
    assert {move["to"] for move in moves} == {target for _, target in summary.moved}


def test_a_batch_retries_its_failed_row_after_the_move(workspace: Workspace) -> None:
    batch = _old_batch(workspace)
    migrate(workspace, dry_run=False, now=NOW)

    retried = retry_row(
        workspace, StagingStore(workspace), BatchStore(workspace), batch.id, batch.rows[1].id
    )

    assert [row.creation for row in retried.rows] == ["created", "created"]
    assert workspace.design_file("lake-loop").read_bytes() == png(3)


def test_a_second_run_changes_nothing(workspace: Workspace) -> None:
    _old_batch(workspace)
    migrate(workspace, dry_run=False, now=NOW)
    after = _files(_new(workspace))

    again = migrate(workspace, dry_run=False, now=NOW)

    assert again.moved == []
    assert again.backup is None
    assert _files(_new(workspace)) == after
    assert len(list(workspace.migrations_dir().iterdir())) == 1


def test_a_dry_run_writes_nothing(workspace: Workspace) -> None:
    batch = _old_batch(workspace)
    before = _files(workspace.root)

    summary = migrate(workspace, dry_run=True, now=NOW)

    assert (f".cache/batches/{batch.id}.json", f".state/batches/{batch.id}.json") in summary.moved
    assert summary.backup is None
    assert _files(workspace.root) == before
    assert not _new(workspace).exists()


def test_a_run_cut_short_is_finished_by_the_next(workspace: Workspace) -> None:
    batch = _old_batch(workspace)
    _new(workspace).mkdir(parents=True)
    (_old(workspace) / f"{batch.id}.json").replace(_new(workspace) / f"{batch.id}.json")
    # The same bytes on both sides, as a copy made by hand would leave them.
    (template,) = (n for n in _files(_old(workspace)) if n.startswith(f"{batch.id}/template/"))
    (_new(workspace) / template).parent.mkdir(parents=True)
    (_new(workspace) / template).write_bytes((_old(workspace) / template).read_bytes())

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert not _old(workspace).exists()
    assert BatchStore(workspace).load(batch.id) is not None
    assert (f".cache/batches/{batch.id}/uploads", f".state/batches/{batch.id}/uploads") in (
        summary.moved
    )


def test_a_clash_is_refused_before_anything_moves(workspace: Workspace) -> None:
    batch = _old_batch(workspace)
    _new(workspace).mkdir(parents=True)
    (_new(workspace) / f"{batch.id}.json").write_bytes(b"{}")
    before = _files(workspace.root)

    with pytest.raises(RecordsClashError, match=f".cache/batches/{batch.id}.json differs from"):
        migrate(workspace, dry_run=False, now=NOW)
    assert _files(workspace.root) == before


def test_the_app_refuses_a_workspace_with_batches_in_the_cache(workspace: Workspace) -> None:
    refuse_unmigrated(workspace)
    _old_batch(workspace)

    with pytest.raises(
        UnmigratedCacheRecordsError, match="migrate cache-records --root"
    ) as refused:
        refuse_unmigrated(workspace)
    assert "migrate conversations" in str(refused.value)
    assert "migrate orders" in str(refused.value)
    assert cache_records_migration.pending(workspace)

    migrate(workspace, dry_run=False, now=NOW)
    refuse_unmigrated(workspace)


def test_clearing_the_cache_keeps_the_batches(workspace: Workspace) -> None:
    batch = _old_batch(workspace)
    migrate(workspace, dry_run=False, now=NOW)

    remove_tree(workspace.cache())

    assert BatchStore(workspace).load(batch.id) is not None
    assert workspace.batch_template_dir(batch.id).is_dir()


def _old_proposal(workspace: Workspace, listing: str = "take-a-hike") -> datetime:
    """A proposal whose title the seller accepted, where the app kept it before 2026-12-08."""
    record = seed_proposal(workspace.root, listing)
    ProposalStore(workspace).resolve(listing, generated_at=record.generated_at, title="accepted")
    old = workspace.root / ".cache" / "proposals"
    if not old.exists():
        old.parent.mkdir(parents=True, exist_ok=True)
        (workspace.root / ".state" / "proposals").replace(old)
    return record.generated_at


def test_each_proposal_moves_under_state_with_the_seller_s_choices(
    workspace: Workspace,
) -> None:
    generated_at = _old_proposal(workspace)

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert (".cache/proposals/take-a-hike.json", ".state/proposals/take-a-hike.json") in (
        summary.moved
    )
    assert not (workspace.root / ".cache" / "proposals").exists()
    record = ProposalStore(workspace).load("take-a-hike")
    assert record is not None
    assert record.generated_at == generated_at
    assert record.resolution.title == "accepted"


def test_the_app_refuses_a_workspace_with_proposals_in_the_cache(workspace: Workspace) -> None:
    _old_proposal(workspace)

    with pytest.raises(UnmigratedCacheRecordsError, match=r".cache/proposals/"):
        refuse_unmigrated(workspace)

    migrate(workspace, dry_run=False, now=NOW)
    refuse_unmigrated(workspace)


def test_clearing_the_cache_keeps_the_proposals(workspace: Workspace) -> None:
    _old_proposal(workspace)
    migrate(workspace, dry_run=False, now=NOW)

    remove_tree(workspace.cache())

    record = ProposalStore(workspace).load("take-a-hike")
    assert record is not None
    assert record.resolution.title == "accepted"
