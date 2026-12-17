"""Adding designs to a batch that already exists, through the operations the
batch pages call (Batches section spec, *Adding designs*, *Refusals*).

An add is a staging session that names its batch. Confirming it appends rows
to that batch and creates their listings from the batch's frozen template.
What is on disk afterwards is the assertion.
"""

from __future__ import annotations

import contextlib
import json
import os
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path

import pytest
import yaml

from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.ai.batch_queue import BatchQueue
from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.batch_staging import (
    StagingEdit,
    edit_staging,
    read_staging,
    stage_batch_upload,
    stage_upload,
)
from etsy_listings.core.application.batch_workflow import (
    confirm_batch,
    delete_batch,
    recent_batches,
    retry_batch_row,
)
from etsy_listings.core.application.listing_template_library import (
    delete_listing_template,
    rename_listing_template,
)
from etsy_listings.core.application.refusals import (
    AddLabelRefusedError,
    AiDraftingBlockedError,
)
from etsy_listings.core.batches import (
    AddPendingError,
    Batch,
    BatchRecords,
    BatchRow,
    BatchStore,
    ConfirmRefusedError,
    StagingRefusedError,
    StagingStore,
    Upload,
    review,
)
from etsy_listings.core.errors import MissingError
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.ai_runs import ChainProvider, seed_prompts, seeded_market
from tests.support.batches import (
    LISTING_TEMPLATE,
    LOCAL_PICTURE,
    a_listing_template,
    png,
    uploads,
)

NOW = datetime(2026, 12, 1, 9, 30, tzinfo=UTC)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    seed_prompts(workspace_root)
    workspace = Workspace.discover(root_override=workspace_root)
    a_listing_template(workspace)
    return workspace


@pytest.fixture
def records(workspace: Workspace) -> BatchRecords:
    return BatchRecords(StagingStore(workspace), BatchStore(workspace))


@pytest.fixture
def queue(workspace: Workspace, records: BatchRecords) -> BatchQueue:
    """A queue that could draft, never started: rows it would run stay as recorded."""
    market = seeded_market()
    return AiCoordinator(
        workspace,
        proposals=ProposalStore(workspace),
        batches=records.batches,
        providers=lambda _workspace, _ai: [ChainProvider()],
        market_client=lambda _workspace: market,
    ).queue


def _batch(
    workspace: Workspace, records: BatchRecords, queue: BatchQueue, *files: tuple[str, bytes]
) -> Batch:
    session = stage_upload(records.staging, LISTING_TEMPLATE, uploads(*files), now=NOW)
    return confirm_batch(workspace, records, session.id, queue=queue)


def _add(
    workspace: Workspace,
    records: BatchRecords,
    queue: BatchQueue,
    batch: Batch,
    *files: tuple[str, bytes],
) -> Batch:
    session = stage_batch_upload(records, batch.id, uploads(*files))
    return confirm_batch(workspace, records, session.id, queue=queue)


def _listing(workspace: Workspace, name: str) -> dict:
    return yaml.safe_load(workspace.listing_file(name).read_text(encoding="utf-8"))


class TestConfirmAnAdd:
    def test_new_rows_join_the_end_of_the_same_batch_and_queue(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)), ("b.png", png(2)))

        added = _add(workspace, records, queue, batch, ("c.png", png(3)), ("d.png", png(4)))

        assert (added.id, added.label, added.created_at) == (
            batch.id,
            batch.label,
            batch.created_at,
        )
        assert [(r.name, r.creation, r.ai) for r in added.rows] == [
            ("a", "created", "queued"),
            ("b", "created", "queued"),
            ("c", "created", "queued"),
            ("d", "created", "queued"),
        ]
        assert workspace.design_file("c").read_bytes() == png(3)
        assert _listing(workspace, "d")["design"] == {"default": "designs/d.png"}
        assert [b.id for b in records.batches.all()] == [batch.id]
        assert workspace.staging_ids() == []
        assert queue.order()[-2:] == [(batch.id, row.id) for row in added.rows[-2:]]

    @pytest.mark.parametrize("change", ["edited", "renamed", "deleted"])
    def test_added_listings_match_the_batch_whatever_became_of_its_template(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue, change: str
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        _change_template(workspace, records, change)

        session = stage_batch_upload(records, batch.id, uploads(("b.png", png(2))))
        assert (session.template, session.template_saved_at) == (
            batch.template,
            batch.template_saved_at,
        )
        confirm_batch(workspace, records, session.id, queue=queue)

        before, after = _listing(workspace, "a"), _listing(workspace, "b")
        assert after["colors"] == before["colors"] == ["black", "blue-jean", "ivory", "moss"]
        assert after["media"] == before["media"]
        picture = LOCAL_PICTURE.removeprefix("./")
        assert (workspace.listing_dir("b") / "assets" / picture).read_bytes() == (
            workspace.listing_dir("a") / "assets" / picture
        ).read_bytes()

    def test_rows_drafting_stopped_or_held_by_a_deploy_are_left_as_they_were(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(
            workspace, records, queue, ("a.png", png(1)), ("b.png", png(2)), ("c.png", png(3))
        )
        for row, ai in zip(batch.rows, ["running", "stopped", "cancelled_by_deploy"], strict=True):
            row.ai = ai
        records.batches.save(batch)

        added = _add(workspace, records, queue, batch, ("d.png", png(4)))

        assert [(r.name, r.ai) for r in added.rows] == [
            ("a", "running"),
            ("b", "stopped"),
            ("c", "cancelled_by_deploy"),
            ("d", "queued"),
        ]
        assert queue.order() == [(batch.id, added.rows[-1].id)]
        assert not queue.wait_idle(timeout=0)

    def test_a_blocked_ai_refuses_the_add_and_writes_nothing(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        session = stage_batch_upload(records, batch.id, uploads(("b.png", png(2))))
        workspace.brief_prompt_file().unlink()

        with pytest.raises(AiDraftingBlockedError):
            confirm_batch(workspace, records, session.id, queue=queue)

        assert [row.name for row in _rows(records, batch)] == ["a"]
        assert workspace.listing_names() == ["a", "take-a-hike"]
        assert workspace.staging_ids() == [session.id]


class TestBatchGone:
    def test_a_confirm_after_the_batch_record_went_is_refused_with_nothing_created(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        session = stage_batch_upload(records, batch.id, uploads(("b.png", png(2))))
        records.batches.remove(batch.id)

        with pytest.raises(ConfirmRefusedError, match="no longer exists"):
            confirm_batch(workspace, records, session.id, queue=queue)

        assert records.batches.all() == []
        assert workspace.listing_names() == ["a", "take-a-hike"]
        assert not workspace.design_file("b").exists()


class TestConfirmingTwice:
    def test_a_second_confirm_finds_the_add_gone_and_creates_nothing(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        session = stage_batch_upload(records, batch.id, uploads(("b.png", png(2))))
        confirm_batch(workspace, records, session.id, queue=queue)

        with pytest.raises(MissingError, match="no staging session"):
            confirm_batch(workspace, records, session.id, queue=queue)

        assert [row.name for row in _rows(records, batch)] == ["a", "b"]
        assert workspace.listing_names() == ["a", "b", "take-a-hike"]

    # Thirteen durable writes for two added rows: each kept upload, the batch record, then
    # per row the claim, the design, the owned picture, listing.yaml and "created".
    @pytest.mark.parametrize("crash_at", range(1, 14))
    def test_confirming_again_after_a_crash_at_any_write_never_duplicates_a_listing(
        self,
        workspace: Workspace,
        records: BatchRecords,
        queue: BatchQueue,
        monkeypatch: pytest.MonkeyPatch,
        crash_at: int,
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        session = stage_batch_upload(
            records, batch.id, uploads(("b.png", png(2)), ("c.png", png(3)))
        )
        real_replace = os.replace
        real_save = records.batches.save
        calls = 0

        class Crash(BaseException):
            pass

        def step() -> None:
            nonlocal calls
            calls += 1
            if calls == crash_at:
                raise Crash

        def replace(source: str, target: str) -> None:
            step()
            real_replace(source, target)

        def save(record: Batch) -> None:
            step()
            real_save(record)

        monkeypatch.setattr(os, "replace", replace)
        monkeypatch.setattr(records.batches, "save", save)
        with contextlib.suppress(Crash):
            confirm_batch(workspace, records, session.id, queue=queue)
        monkeypatch.setattr(os, "replace", real_replace)
        monkeypatch.setattr(records.batches, "save", real_save)

        added = confirm_batch(workspace, records, session.id, queue=queue)

        assert [(row.name, row.creation, row.ai) for row in added.rows] == [
            ("a", "created", "queued"),
            ("b", "created", "queued"),
            ("c", "created", "queued"),
        ]
        assert workspace.listing_names() == ["a", "b", "c", "take-a-hike"]
        assert workspace.staging_ids() == []


class TestDesignsAlreadyInTheBatch:
    def test_an_identical_design_is_flagged_and_refuses_the_confirm_until_removed(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        session = stage_batch_upload(
            records, batch.id, uploads(("a copy.png", png(1)), ("b.png", png(2)))
        )

        rows = review(workspace, session).rows
        assert [(row.state, row.message) for row in rows] == [
            ("invalid", "Already in this batch as a."),
            ("ready", None),
        ]
        with pytest.raises(ConfirmRefusedError, match="Remove 1 design already in this batch"):
            confirm_batch(workspace, records, session.id, queue=queue)
        assert [row.name for row in _rows(records, batch)] == ["a"]

        edit_staging(workspace, records.staging, session.id, StagingEdit(remove=[rows[0].id]))
        added = confirm_batch(workspace, records, session.id, queue=queue)

        assert [row.name for row in added.rows] == ["a", "b"]
        assert workspace.listing_names() == ["a", "b", "take-a-hike"]

    def test_a_deleted_row_s_design_is_not_flagged_and_its_file_is_reused(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        records.batches.mark_deleted("a")
        session = stage_batch_upload(records, batch.id, uploads(("again.png", png(1))))

        (row,) = review(workspace, session).rows
        assert (row.state, row.reuse) == ("ready", "a")
        added = confirm_batch(workspace, records, session.id, queue=queue)

        assert [(r.name, r.design, r.deleted) for r in added.rows] == [
            ("a", "a", True),
            ("again", "a", False),
        ]
        assert len({r.id for r in added.rows}) == 2

    def test_a_design_from_outside_the_batch_is_reused(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        workspace.design_file("fjord-mornings").write_bytes(png(5))
        session = stage_batch_upload(records, batch.id, uploads(("fjord.png", png(5))))

        added = confirm_batch(workspace, records, session.id, queue=queue)

        assert [(r.name, r.design) for r in added.rows][-1] == ("fjord", "fjord-mornings")
        assert _listing(workspace, "fjord")["design"] == {"default": "designs/fjord-mornings.png"}

    def test_a_name_the_batch_holds_is_suffixed_and_a_typed_one_is_refused(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        session = stage_batch_upload(
            records, batch.id, uploads(("a.png", png(2)), ("b.png", png(3)))
        )
        typed = edit_staging(
            workspace, records.staging, session.id, StagingEdit(names={session.rows[1].id: "a"})
        )

        generated, clash = review(workspace, typed).rows
        assert (generated.name, generated.note) == (
            "a-2",
            "Taken by a listing in this batch; it will be saved as a-2",
        )
        assert (clash.state, clash.message) == ("name", "a is already a listing in this batch.")


class TestOneAddPerBatch:
    def test_an_add_staged_meanwhile_is_found_again_before_saving(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        """Both adds pass the first check; the one whose upload ends second is refused by the
        check repeated under the batch's lock, and leaves nothing behind."""
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        first: list[str] = []

        class Meanwhile(BytesIO):
            def read(self, size: int | None = -1, /) -> bytes:
                if not first:
                    other = stage_batch_upload(records, batch.id, uploads(("c.png", png(3))))
                    first.append(other.id)
                return super().read(size)

        with pytest.raises(AddPendingError) as refused:
            stage_batch_upload(records, batch.id, [Upload("b.png", Meanwhile(png(2)))])

        assert refused.value.session == first[0]
        assert workspace.staging_ids() == first

    def test_a_second_add_is_refused_while_one_is_pending_and_the_batch_names_it(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        pending = stage_batch_upload(records, batch.id, uploads(("b.png", png(2))))

        with pytest.raises(AddPendingError) as refused:
            stage_batch_upload(records, batch.id, uploads(("c.png", png(3))))

        assert refused.value.session == pending.id
        assert workspace.staging_ids() == [pending.id]
        listed = recent_batches(workspace, records.staging, records.batches)
        assert [(entry.kind, entry.id, entry.pending_add) for entry in listed] == [
            ("batch", batch.id, pending.id)
        ]

    def test_an_unknown_batch_is_refused_with_nothing_staged(
        self, workspace: Workspace, records: BatchRecords
    ) -> None:
        with pytest.raises(MissingError, match="no batch"):
            stage_batch_upload(records, "0123abcd", uploads(("a.png", png(1))))
        assert workspace.staging_ids() == []

    def test_deleting_the_batch_removes_its_pending_add(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        stage_batch_upload(records, batch.id, uploads(("b.png", png(2))))
        waiting = stage_upload(records.staging, LISTING_TEMPLATE, uploads(("c.png", png(3))))

        delete_batch(workspace, records, batch.id, queue=queue)

        assert records.batches.all() == []
        assert workspace.staging_ids() == [waiting.id]

    def test_an_expired_add_goes_and_leaves_the_batch(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        stage_batch_upload(
            records, batch.id, uploads(("b.png", png(2))), now=datetime.now(UTC) - timedelta(days=8)
        )

        listed = recent_batches(workspace, records.staging, records.batches)

        assert [(entry.id, entry.pending_add) for entry in listed] == [(batch.id, None)]
        assert workspace.staging_ids() == []
        assert [row.name for row in _rows(records, batch)] == ["a"]
        stage_batch_upload(records, batch.id, uploads(("b.png", png(2))))

    def test_a_failed_added_row_is_retried_after_the_add_has_gone(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        blocker = workspace.design_file("b")
        blocker.mkdir(parents=True)
        added = _add(workspace, records, queue, batch, ("b.png", png(2)))
        blocker.rmdir()
        assert added.rows[-1].creation == "failed"
        assert workspace.staging_ids() == []

        retried = retry_batch_row(workspace, records, batch.id, added.rows[-1].id, queue=queue)

        assert (retried.rows[-1].creation, retried.rows[-1].ai) == ("created", "queued")
        assert workspace.design_file("b").read_bytes() == png(2)


class TestTheAddSession:
    def test_it_takes_the_batch_label_and_refuses_a_label_edit(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))
        session = stage_batch_upload(records, batch.id, uploads(("b.png", png(2))))
        assert (session.batch, session.label) == (batch.id, batch.label)
        assert session.id != batch.id

        with pytest.raises(AddLabelRefusedError):
            edit_staging(
                workspace,
                records.staging,
                session.id,
                StagingEdit(label="Autumn drop", remove=[session.rows[0].id]),
            )

        assert read_staging(workspace, records.staging, session.id) == session

    def test_more_than_25_designs_are_refused_before_staging(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        batch = _batch(workspace, records, queue, ("a.png", png(1)))

        with pytest.raises(StagingRefusedError) as refused:
            stage_batch_upload(
                records, batch.id, uploads(*[(f"d{n}.png", png(n)) for n in range(10, 41)])
            )

        assert refused.value.message == "This upload has 31 PNGs."
        assert refused.value.remedy == (
            "A batch takes up to 25 at a time: choose 25 now and add the rest after. "
            "Nothing was uploaded or changed."
        )
        assert workspace.staging_ids() == []

    def test_a_record_written_before_adds_existed_still_starts_a_batch(
        self, workspace: Workspace, records: BatchRecords, queue: BatchQueue
    ) -> None:
        session = stage_upload(records.staging, LISTING_TEMPLATE, uploads(("a.png", png(1))))
        path = workspace.staging_session_file(session.id)
        document = json.loads(path.read_text(encoding="utf-8"))
        del document["batch"]
        path.write_text(json.dumps(document), encoding="utf-8")

        assert read_staging(workspace, records.staging, session.id).batch is None
        batch = confirm_batch(workspace, records, session.id, queue=queue)

        assert batch.id == session.id


def _rows(records: BatchRecords, batch: Batch) -> list[BatchRow]:
    loaded = records.batches.load(batch.id)
    assert loaded is not None
    return loaded.rows


def _change_template(workspace: Workspace, records: BatchRecords, change: str) -> None:
    if change == "renamed":
        rename_listing_template(workspace, LISTING_TEMPLATE, "lightweight-tee", records=records)
    elif change == "deleted":
        delete_listing_template(workspace, LISTING_TEMPLATE)
    else:
        path = workspace.listing_template_file(LISTING_TEMPLATE)
        document = yaml.safe_load(path.read_text(encoding="utf-8"))
        document["colors"] = ["black"]
        document["media"] = [
            ref for ref in document["media"] if isinstance(ref, str) or ref["colour"] == "black"
        ]
        path.write_text(yaml.safe_dump(document), encoding="utf-8")
        picture = path.parent / "assets" / LOCAL_PICTURE.removeprefix("./")
        picture.write_bytes(png(99))
