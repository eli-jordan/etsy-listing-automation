"""`BatchStore`'s listing hooks and review flag (rename and delete hooks; spec *Review
workflow*; batch plan PR 5): a row follows its listing's current name, is
marked deleted with it, and is marked reviewed only while there is a
listing to review.

A row names its listing exactly, as a proposal record does: two listings
differing only in case can coexist on a case-sensitive filesystem, and
renaming or deleting one must not reach the other's row.
"""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.batches import (
    Batch,
    BatchRow,
    BatchStore,
    ImageFlag,
    NotReviewableError,
    SetupAnswer,
)
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.workspace import Workspace

CREATED = datetime(2026, 9, 27, 11, 42, tzinfo=UTC)


def _row(name: str, **fields: Any) -> BatchRow:
    values: dict[str, Any] = {
        "id": f"row-{name}",
        "creation": "created",
        "ai": "done",
        "design": name,
    } | fields
    return BatchRow(
        sha256="0" * 64,
        sources=[f"{name}.png"],
        base=name,
        name=name,
        **values,
    )


@pytest.fixture
def store(workspace_root: Path) -> BatchStore:
    return BatchStore(Workspace.discover(root_override=workspace_root))


def _save(store: BatchStore, batch_id: str, *rows: BatchRow) -> None:
    store.save(
        Batch(
            id=batch_id,
            listing_template="heavyweight-tee",
            template={},
            template_saved_at=CREATED,
            label=batch_id,
            created_at=CREATED,
            rows=list(rows),
        )
    )


def _rows(store: BatchStore, batch_id: str) -> list[BatchRow]:
    batch = store.load(batch_id)
    assert batch is not None
    return batch.rows


# ---------------------------------------------------------------- rename


def test_renaming_a_listing_renames_its_row_in_every_batch(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar-trail"), _row("lake-loop"))
    _save(store, "b2", _row("cedar-trail", deleted=True))

    store.rename_listing("cedar-trail", "cedar-ridge")

    assert [(r.name, r.design) for r in _rows(store, "b1")] == [
        ("cedar-ridge", "cedar-trail"),
        ("lake-loop", "lake-loop"),
    ]
    # A deleted row names a listing that is gone; a new one given the name
    # is not its listing.
    assert [r.name for r in _rows(store, "b2")] == ["cedar-trail"]


def test_a_rename_matches_the_exact_name_not_its_casefold(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"), _row("Cedar"))

    store.rename_listing("Cedar", "ridge")

    assert [r.name for r in _rows(store, "b1")] == ["cedar", "ridge"]


def test_a_rename_that_fails_leaves_the_rows_alone(store: BatchStore) -> None:
    """The listings API moves the directory inside `following_rename`; a
    move refused there -- the new name taken -- must not rename the rows."""
    _save(store, "b1", _row("cedar"))

    with pytest.raises(FileExistsError), store.following_rename("cedar", "ridge"):
        raise FileExistsError("ridge")

    assert [r.name for r in _rows(store, "b1")] == ["cedar"]


def test_a_case_only_rename_follows_the_listing(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"))

    store.rename_listing("cedar", "Cedar")

    assert [r.name for r in _rows(store, "b1")] == ["Cedar"]


# ---------------------------------------------------------------- delete


def test_deleting_a_listing_marks_its_row_and_takes_it_out_of_the_queue(
    store: BatchStore,
) -> None:
    _save(store, "b1", _row("cedar", ai="queued"), _row("lake", ai="queued"))

    store.mark_deleted("cedar")

    assert [(r.name, r.deleted, r.ai) for r in _rows(store, "b1")] == [
        ("cedar", True, "cancelled"),
        ("lake", False, "queued"),
    ]


def test_deleting_a_listing_leaves_a_running_row_to_its_run(store: BatchStore) -> None:
    """The run is asked to stop by the delete, and its end records
    ``cancelled`` on the row as any stopped run's does."""
    _save(store, "b1", _row("cedar", ai="running"))

    store.mark_deleted("cedar")

    assert [(r.deleted, r.ai) for r in _rows(store, "b1")] == [(True, "running")]


def test_a_delete_matches_the_exact_name_not_its_casefold(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"), _row("Cedar"))

    store.mark_deleted("Cedar")

    assert [r.deleted for r in _rows(store, "b1")] == [False, True]


def test_a_row_that_was_never_created_has_no_listing_to_delete(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar", creation="failed", ai=None))

    store.mark_deleted("cedar")

    assert [r.deleted for r in _rows(store, "b1")] == [False]


# ---------------------------------------------------------------- review


def test_review_sets_and_clears_the_flag(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"))

    store.review("b1", "row-cedar", reviewed=True)
    assert [r.reviewed for r in _rows(store, "b1")] == [True]

    store.review("b1", "row-cedar", reviewed=False)
    assert [r.reviewed for r in _rows(store, "b1")] == [False]


def test_review_refuses_a_row_with_no_listing_to_look_at(store: BatchStore) -> None:
    _save(store, "b1", _row("queued", ai="queued"), _row("gone", deleted=True))

    for row in ("row-queued", "row-gone"):
        with pytest.raises(NotReviewableError):
            store.review("b1", row, reviewed=True)
    assert [r.reviewed for r in _rows(store, "b1")] == [False, False]


def test_review_of_an_unknown_batch_or_row_is_a_key_error(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"))

    with pytest.raises(KeyError):
        store.review("b1", "row-nope", reviewed=True)
    with pytest.raises(KeyError):
        store.review("nope", "row-cedar", reviewed=True)


# ---------------------------------------------------------------- flags and setup answers


def _flags(store: BatchStore, batch_id: str) -> list[list[tuple[str, str | None]]]:
    return [[(f.image, f.version) for f in row.flags] for row in _rows(store, batch_id)]


KEPT = SetupAnswer(choice="listing", had={"pricing_plan": "pricing-plans/sale.yaml"})
USED = SetupAnswer(choice="batch", had={"text": "Its own words"})


def test_a_flag_takes_the_approval_away_and_approving_takes_the_flags_off(
    store: BatchStore,
) -> None:
    _save(store, "b1", _row("cedar", reviewed=True), _row("lake", reviewed=True))

    store.flag("b1", "row-cedar", "cafe", "v1")
    store.flag("b1", "row-cedar", "./clip.mp4", None)
    assert _flags(store, "b1") == [[("cafe", "v1"), ("./clip.mp4", None)], []]
    assert [r.reviewed for r in _rows(store, "b1")] == [False, True]

    store.review("b1", "row-cedar", reviewed=False)
    assert len(_flags(store, "b1")[0]) == 2

    store.review("b1", "row-cedar", reviewed=True)
    assert _flags(store, "b1") == [[], []]
    assert _rows(store, "b1")[0].reviewed


def test_flagging_an_image_again_flags_the_picture_it_has_now(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"))

    store.flag("b1", "row-cedar", "cafe", "v1")
    store.flag("b1", "row-cedar", "cafe", "v2")

    assert _flags(store, "b1") == [[("cafe", "v2")]]


def test_taking_a_flag_off_leaves_the_others_and_the_approval(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"))
    store.flag("b1", "row-cedar", "cafe", "v1")
    store.flag("b1", "row-cedar", "fence", "v1")

    store.unflag("b1", "row-cedar", "cafe")
    store.unflag("b1", "row-cedar", "never-flagged")

    assert _flags(store, "b1") == [[("fence", "v1")]]
    assert not _rows(store, "b1")[0].reviewed


def test_a_deploy_takes_the_flags_off_the_listing_it_approves(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"), _row("lake"))
    for name in ("cedar", "lake"):
        store.flag("b1", f"row-{name}", "cafe", "v1")

    store.mark_deployed("cedar")

    assert _flags(store, "b1") == [[], [("cafe", "v1")]]
    assert [r.reviewed for r in _rows(store, "b1")] == [True, False]


def test_an_answer_is_kept_for_its_part_until_it_is_dropped(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar", reviewed=True))

    store.answer("b1", "row-cedar", "pricing", KEPT)
    store.answer("b1", "row-cedar", "description", USED)
    assert _rows(store, "b1")[0].setup == {"pricing": KEPT, "description": USED}

    store.answer("b1", "row-cedar", "pricing", None)
    store.answer("b1", "row-cedar", "garment", None)
    assert _rows(store, "b1")[0].setup == {"description": USED}
    assert _rows(store, "b1")[0].reviewed


def test_a_row_nobody_can_review_takes_no_flag_and_no_answer(store: BatchStore) -> None:
    _save(store, "b1", _row("queued", ai="queued"))

    with pytest.raises(NotReviewableError):
        store.flag("b1", "row-queued", "cafe", "v1")
    with pytest.raises(NotReviewableError):
        store.unflag("b1", "row-queued", "cafe")
    with pytest.raises(NotReviewableError):
        store.answer("b1", "row-queued", "pricing", KEPT)
    with pytest.raises(KeyError):
        store.flag("b1", "row-nope", "cafe", "v1")
    assert (_rows(store, "b1")[0].flags, _rows(store, "b1")[0].setup) == ([], {})


def test_a_flag_and_an_answer_follow_a_renamed_listing(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"))
    store.flag("b1", "row-cedar", "cafe", "v1")
    store.answer("b1", "row-cedar", "pricing", KEPT)

    store.rename_listing("cedar", "ridge")

    (row,) = _rows(store, "b1")
    assert row.name == "ridge"
    assert (row.flags, row.setup) == ([ImageFlag(image="cafe", version="v1")], {"pricing": KEPT})


def test_images_that_left_the_gallery_take_their_flags_with_them(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"), _row("lake"))
    for name in ("cedar", "lake"):
        store.flag("b1", f"row-{name}", "cafe", "v1")
    store.flag("b1", "row-cedar", "fence", "v1")

    store.drop_flags("cedar", {"cafe", "never-flagged"})

    assert _flags(store, "b1") == [[("fence", "v1")], [("cafe", "v1")]]


def test_a_row_saved_before_flags_existed_loads_without_any(
    store: BatchStore, workspace_root: Path
) -> None:
    _save(store, "b1", _row("cedar", reviewed=True))
    with state_db(Workspace.discover(root_override=workspace_root)).write() as conn:
        conn.execute(
            "UPDATE batch_rows SET payload_json = json_remove(payload_json, '$.flags', '$.setup')"
        )

    (row,) = _rows(store, "b1")
    assert (row.name, row.reviewed, row.flags, row.setup) == ("cedar", True, [], {})


def test_flags_put_on_one_row_and_on_two_at_the_same_time_all_land(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    _save(BatchStore(workspace), "b1", _row("cedar"), _row("lake"))
    writes = [(row, f"image-{n}") for n in range(8) for row in ("row-cedar", "row-lake")]

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(lambda w: BatchStore(workspace).flag("b1", *w, "v1"), writes))

    images = [{image for image, _ in flags} for flags in _flags(BatchStore(workspace), "b1")]
    assert images == [{f"image-{n}" for n in range(8)}] * 2


# ---------------------------------------------------------------- remove


def test_remove_forgets_the_record_and_its_directory(
    store: BatchStore, workspace_root: Path
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    _save(store, "b1", _row("cedar"))
    workspace.batch_upload_file("b1", "0" * 64).parent.mkdir(parents=True)

    store.remove("b1")

    assert store.load("b1") is None
    assert store.all() == []
    assert workspace.batch_ids() == []
    assert not workspace.batch_dir("b1").exists()
    with state_db(workspace).read() as conn:
        assert conn.execute("SELECT COUNT(*) FROM batches").fetchone() == (0,)
        assert conn.execute("SELECT COUNT(*) FROM batch_rows").fetchone() == (0,)


def test_a_restore_brings_back_only_the_rows_for_that_listing_s_design(
    store: BatchStore,
) -> None:
    """A row for an earlier listing wiped under the same name names another
    design, and stays deleted."""
    _save(store, "b1", _row("cedar", deleted=True))
    _save(store, "b2", _row("cedar", deleted=True, design="cedar-old"))

    store.restore_listing("cedar", "designs/cedar.png")

    assert [r.deleted for r in _rows(store, "b1")] == [False]
    assert [r.deleted for r in _rows(store, "b2")] == [True]


# ---------------------------------------------------------------- storage & reading


def test_batches_and_rows_persist_in_state_db_without_legacy_json(
    store: BatchStore, workspace_root: Path
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    _save(store, "b1", _row("cedar-trail"), _row("lake-loop"))

    assert workspace.state_db_file().is_file()
    assert workspace.batch_ids() == []
    assert not workspace.batch_file("b1").exists()
    with state_db(workspace).read() as conn:
        batch_meta = conn.execute(
            "SELECT id, label, status FROM batches WHERE id = ?", ("b1",)
        ).fetchone()
        rows = conn.execute(
            "SELECT row_id, position, listing_name FROM batch_rows "
            "WHERE batch_id = ? ORDER BY position",
            ("b1",),
        ).fetchall()
    assert batch_meta == ("b1", "b1", "in_review")
    assert rows == [("row-cedar-trail", 0, "cedar-trail"), ("row-lake-loop", 1, "lake-loop")]

    store.review("b1", "row-cedar-trail", reviewed=True)
    store.review("b1", "row-lake-loop", reviewed=True)
    with state_db(workspace).read() as conn:
        assert conn.execute("SELECT status FROM batches WHERE id = ?", ("b1",)).fetchone() == (
            "complete",
        )


def test_unreadable_or_unknown_schema_batch_is_no_batch(
    store: BatchStore, workspace_root: Path
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    with state_db(workspace).write() as conn:
        conn.execute(
            "INSERT INTO batches (id, created_at, label, status, payload_json) "
            "VALUES ('bad-json', ?, 'bad', 'in_review', 'not json')",
            (CREATED.isoformat(),),
        )
        conn.execute(
            "INSERT INTO batches (id, created_at, label, status, payload_json) "
            "VALUES ('future', ?, 'future', 'in_review', '{\"schema\": 99}')",
            (CREATED.isoformat(),),
        )

    assert store.load("bad-json") is None
    assert store.load("future") is None
    assert store.all() == []


def test_concurrent_readers_and_writers_share_state_db_cleanly(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    store = BatchStore(workspace)
    _save(store, "b1", *[_row(f"item-{i}") for i in range(6)])

    def toggle(index: int) -> None:
        local = BatchStore(workspace)
        local.review("b1", f"row-item-{index}", reviewed=True)
        loaded = local.load("b1")
        assert loaded is not None
        assert len(loaded.rows) == 6

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(toggle, range(6)))

    final = BatchStore(workspace).load("b1")
    assert final is not None
    assert all(row.reviewed for row in final.rows)


# ---------------------------------------------------------------- deployed


def test_mark_deployed_marks_the_listing_s_row_reviewed_in_every_batch(store: BatchStore) -> None:
    _save(store, "b1", _row("cedar"), _row("lake"))
    _save(store, "b2", _row("cedar", ai="failed"))

    store.mark_deployed("cedar")

    assert [r.reviewed for r in _rows(store, "b1")] == [True, False]
    assert [r.reviewed for r in _rows(store, "b2")] == [True]


def test_mark_deployed_leaves_a_row_mark_reviewed_would_refuse(store: BatchStore) -> None:
    """A CLI apply beside the UI server's queue can deploy a listing whose
    row is still drafting; a deleted row's listing is not this one."""
    _save(
        store,
        "b1",
        _row("cedar", ai="running"),
        _row("cedar", id="row-cedar-deleted", deleted=True),
    )

    store.mark_deployed("cedar")

    assert [r.reviewed for r in _rows(store, "b1")] == [False, False]


def test_stores_over_one_workspace_share_a_record_s_lock(workspace_root: Path) -> None:
    """The engine makes its own store to mark a deploy; it must wait on the
    UI server's store mid-write rather than interleave with it."""
    first = BatchStore(Workspace.discover(root_override=workspace_root))
    second = BatchStore(Workspace.discover(root_override=workspace_root))
    taken = threading.Event()

    def try_second() -> None:
        with second.lock("b1"):
            taken.set()

    with first.lock("b1"):
        waiter = threading.Thread(target=try_second)
        waiter.start()
        assert not taken.wait(0.2)
    waiter.join(5)
    assert taken.is_set()
