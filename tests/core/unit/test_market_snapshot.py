"""The latest market research per listing, kept so the top listings panel
survives a reload (features/market-seo-20260924/spec.md, *Cache*; implementation plan, PR 3)."""

from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime

import pytest

from etsy_listings.core.market import (
    MarketResult,
    PhraseScore,
    ScoredListing,
    market_block,
    snapshot,
)
from etsy_listings.core.market.snapshot import MarketSnapshot
from etsy_listings.core.workspace import Workspace, layout
from etsy_listings.core.workspace.sqlite import cache_db, close_workspace_dbs

SEARCHED_AT = datetime(2026, 9, 24, 12, 30, tzinfo=UTC)


def _listing(listing_id: int, rank: int) -> ScoredListing:
    return ScoredListing(
        listing_id=listing_id,
        rank=rank,
        score_raw=0.725,
        score=73,
        title="Retro Sunset Hiking Shirt",
        url=f"https://www.etsy.com/listing/{listing_id}",
        shop_id=77,
        shop_name="TrailTees",
        own_shop=False,
        thumbnail_url=None,
        search_rank=1,
        reviews=10,
        favourites_per_day=3.0,
        views_per_day=None,
        shop_sales=50,
        shop_rating=None,
        tags=("hiking shirt", "retro sunset"),
        lead="A retro sunset over the peaks.",
    )


def _result() -> MarketResult:
    return MarketResult(
        queries=("retro sunset hiking shirt", "mountain sunset tee", "hiking gift shirt"),
        found=58,
        scored=2,
        listings=(_listing(1, 1), _listing(2, 2)),
        phrases=(PhraseScore(phrase="hiking shirt", listings=2, score=1.0),),
        relaxed=False,
        empty=False,
    )


def _empty() -> MarketResult:
    return MarketResult(
        queries=("a", "b", "c"),
        found=0,
        scored=0,
        listings=(),
        phrases=(),
        relaxed=True,
        empty=True,
    )


def test_a_snapshot_carries_the_result_when_it_was_searched_and_the_block() -> None:
    result = _result()
    taken = MarketSnapshot.of(result, searched_at=SEARCHED_AT)

    assert taken.queries == result.queries
    assert (taken.found, taken.scored) == (58, 2)
    assert taken.listings == result.listings
    assert taken.phrases == result.phrases
    assert (taken.relaxed, taken.empty) == (False, False)
    assert taken.searched_at == SEARCHED_AT
    assert taken.block == market_block(result)
    assert taken.block.startswith("<<<MARKET")


def test_an_empty_result_snapshots_with_no_block() -> None:
    """Nothing comparable is still the latest answer, so it is kept -- with
    no block, since the proposal went ahead without market data."""
    taken = MarketSnapshot.of(_empty(), searched_at=SEARCHED_AT)
    assert taken.empty
    assert taken.block == ""


def test_a_saved_snapshot_loads_back_equal(workspace: Workspace) -> None:
    taken = MarketSnapshot.of(_result(), searched_at=SEARCHED_AT)

    snapshot.save(workspace, "take-a-hike", taken)

    assert snapshot.load(workspace, "take-a-hike") == taken
    assert workspace.cache_db_file().is_file()
    assert not workspace.market_snapshot_file("take-a-hike").exists()
    assert not workspace.cache(layout.MARKET_DIR).exists()


def test_saving_again_replaces_the_previous_snapshot(workspace: Workspace) -> None:
    snapshot.save(workspace, "take-a-hike", MarketSnapshot.of(_result(), searched_at=SEARCHED_AT))
    later = MarketSnapshot.of(_empty(), searched_at=datetime(2026, 9, 25, tzinfo=UTC))

    snapshot.save(workspace, "take-a-hike", later)

    assert snapshot.load(workspace, "take-a-hike") == later


def test_a_listing_with_no_snapshot_loads_none(workspace: Workspace) -> None:
    assert snapshot.load(workspace, "take-a-hike") is None


@pytest.mark.parametrize(
    "text",
    ["", "{truncated", "[]", json.dumps({"queries": ["a"]})],
    ids=["empty", "not-json", "not-an-object", "wrong-shape"],
)
def test_a_corrupt_snapshot_loads_none(workspace: Workspace, text: str) -> None:
    with cache_db(workspace).write() as conn:
        conn.execute(
            "INSERT INTO market_snapshots (listing_name, updated_at, payload_json) "
            "VALUES (?, ?, ?)",
            ("take-a-hike", SEARCHED_AT.isoformat(), text),
        )

    assert snapshot.load(workspace, "take-a-hike") is None


def test_a_failed_write_leaves_the_previous_snapshot_whole(workspace: Workspace) -> None:
    """Atomic: a failed SQLite write rolls back, leaving the previous row intact."""
    before = MarketSnapshot.of(_result(), searched_at=SEARCHED_AT)
    snapshot.save(workspace, "take-a-hike", before)

    with cache_db(workspace).write() as conn:
        conn.execute(
            "CREATE TRIGGER abort_snapshot_write BEFORE INSERT ON market_snapshots "
            "BEGIN SELECT RAISE(ABORT, 'disk full'); END"
        )

    with pytest.raises(sqlite3.Error, match="disk full"):
        snapshot.save(
            workspace, "take-a-hike", MarketSnapshot.of(_empty(), searched_at=SEARCHED_AT)
        )

    assert snapshot.load(workspace, "take-a-hike") == before


def test_moving_a_snapshot_renames_the_row_and_replaces_stale_target(workspace: Workspace) -> None:
    original = MarketSnapshot.of(_result(), searched_at=SEARCHED_AT)
    stale = MarketSnapshot.of(_empty(), searched_at=datetime(2026, 9, 25, tzinfo=UTC))
    snapshot.save(workspace, "take-a-hike", original)
    snapshot.save(workspace, "hike-away", stale)

    snapshot.move(workspace, "take-a-hike", "hike-away")

    assert snapshot.load(workspace, "hike-away") == original
    assert snapshot.load(workspace, "take-a-hike") is None


def test_removing_a_snapshot_deletes_only_that_listing(workspace: Workspace) -> None:
    first = MarketSnapshot.of(_result(), searched_at=SEARCHED_AT)
    other = MarketSnapshot.of(_empty(), searched_at=SEARCHED_AT)
    snapshot.save(workspace, "take-a-hike", first)
    snapshot.save(workspace, "other-listing", other)

    snapshot.remove(workspace, "take-a-hike")

    assert snapshot.load(workspace, "take-a-hike") is None
    assert snapshot.load(workspace, "other-listing") == other


def test_wiping_cache_db_returns_none_for_snapshots(workspace: Workspace) -> None:
    taken = MarketSnapshot.of(_result(), searched_at=SEARCHED_AT)
    snapshot.save(workspace, "take-a-hike", taken)

    close_workspace_dbs(workspace.root)
    workspace.cache_db_file().unlink()

    assert snapshot.load(workspace, "take-a-hike") is None
    snapshot.save(workspace, "take-a-hike", taken)
    assert snapshot.load(workspace, "take-a-hike") == taken


def _file(workspace: Workspace, name: str, text: str) -> None:
    path = workspace.market_snapshot_file(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_snapshots_saved_as_files_are_kept_once(workspace: Workspace) -> None:
    """The top listings panel keeps the research a listing had before ``cache.db``."""
    old = MarketSnapshot.of(_result(), searched_at=SEARCHED_AT)
    newer = MarketSnapshot.of(_empty(), searched_at=datetime(2026, 9, 25, tzinfo=UTC))
    _file(workspace, "take-a-hike", old.model_dump_json(indent=2))
    _file(workspace, "hike-away", old.model_dump_json(indent=2))
    _file(workspace, "broken", "{truncated")
    snapshot.save(workspace, "hike-away", newer)

    assert snapshot.adopt_files(workspace) == 1

    assert snapshot.load(workspace, "take-a-hike") == old
    assert snapshot.load(workspace, "hike-away") == newer
    assert snapshot.load(workspace, "broken") is None
    # Set aside, so a listing deleted since can't get its research back.
    snapshot.remove(workspace, "take-a-hike")
    assert snapshot.adopt_files(workspace) == 0
    assert snapshot.load(workspace, "take-a-hike") is None
    assert not workspace.market_snapshots_dir().exists()


def test_snapshot_files_that_will_not_move_are_still_kept(
    workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    old = MarketSnapshot.of(_result(), searched_at=SEARCHED_AT)
    _file(workspace, "take-a-hike", old.model_dump_json(indent=2))

    def refuse(*_args: object) -> None:
        raise OSError("in use")

    monkeypatch.setattr("pathlib.Path.replace", refuse)

    assert snapshot.adopt_files(workspace) == 1
    assert snapshot.load(workspace, "take-a-hike") == old
