"""The simulator's workspace is a copy of the live one that can never reach the live shop's
sign-in, backups, orders, follow-ups or buyer conversations, and is never made over a folder it
didn't make."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest
import yaml

from etsy_listings.core.application.simulator.workspace_copy import (
    default_copy,
    prepare,
    read_record,
)
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.workspace.sqlite import CACHE_MIGRATIONS, WorkspaceDb

NOW = datetime(2026, 12, 4, 9, 0, tzinfo=UTC)
LATER = datetime(2026, 12, 5, 9, 0, tzinfo=UTC)


@pytest.fixture
def live(tmp_path: Path) -> Path:
    root = tmp_path / "shop-workspace"
    (root / "listings" / "tee").mkdir(parents=True)
    (root / "listings" / "tee" / "listing.yaml").write_text("garment_profile: x\n")
    (root / "shop.yaml").write_text("etsy:\n  shop_id: 1\n")
    (root / "settings.yaml").write_text(
        yaml.safe_dump(
            {"backup": {"repository": "D:/backups"}, "custom_designs": {"t3_project": "p"}}
        )
    )
    (root / ".env").write_text(
        "PRINTIFY_API_TOKEN=t\nETSY_LISTINGS_BACKUP_PASSWORD=secret\nKIE_API_KEY=k\n"
    )
    left_out_dirs = (
        ".cache/renders",
        ".state/orders/1",
        ".state/conversations",
        ".state/batches/b1",
        ".state/proposals",
        ".auth",
    )
    for left_out in left_out_dirs:
        (root / left_out).mkdir(parents=True)
        (root / left_out / "file").write_text("x")
    return root


def test_copies_the_workspace_and_its_caches_without_what_could_reach_the_live_shop(
    live: Path,
) -> None:
    prepared = prepare(live, default_copy(live), reset=False, now=NOW)

    copy = prepared.root
    assert prepared.copied
    assert copy == live.with_name("shop-workspace-sim").resolve()
    assert (copy / "listings" / "tee" / "listing.yaml").is_file()
    for left_out in (".state/orders", ".state/conversations", ".auth"):
        assert not (copy / left_out).exists(), left_out
    assert sorted(p.name for p in (copy / ".state").iterdir()) == ["batches", "proposals"]
    assert (copy / ".state" / "proposals" / "file").is_file()
    assert (copy / ".state" / "batches" / "b1" / "file").is_file()
    assert (copy / ".cache" / "renders" / "file").is_file()
    settings = yaml.safe_load((copy / "settings.yaml").read_text())
    assert "backup" not in settings
    assert settings["custom_designs"] == {"t3_project": "p"}
    assert (copy / ".env").read_text() == "PRINTIFY_API_TOKEN=t\nKIE_API_KEY=k\n"
    record = read_record(copy)
    assert record is not None
    assert record.copied_from == str(live.resolve())


def test_reuses_the_copy_until_reset(live: Path) -> None:
    copy = default_copy(live)
    prepare(live, copy, reset=False, now=NOW)
    (copy / "orders").mkdir()

    again = prepare(live, copy, reset=False, now=LATER)
    assert not again.copied
    assert again.record.copied_at == NOW
    assert (copy / "orders").is_dir()

    fresh = prepare(live, copy, reset=True, now=LATER)
    assert fresh.copied
    assert fresh.record.copied_at == LATER
    assert not (copy / "orders").exists()


def test_never_overwrites_a_folder_it_did_not_make(live: Path, tmp_path: Path) -> None:
    other = tmp_path / "someone-elses"
    other.mkdir()
    (other / "keep.txt").write_text("mine")

    with pytest.raises(RefusedError, match="not a simulator workspace"):
        prepare(live, other, reset=True, now=NOW)
    assert (other / "keep.txt").read_text() == "mine"


@pytest.mark.parametrize("inside", [".", "sim", ".."])
def test_refuses_a_copy_that_overlaps_the_live_workspace(live: Path, inside: str) -> None:
    with pytest.raises(RefusedError, match="outside the live workspace"):
        prepare(live, live / inside, reset=False, now=NOW)


def test_refuses_a_folder_that_is_not_a_workspace(tmp_path: Path) -> None:
    with pytest.raises(RefusedError, match="not a workspace"):
        prepare(tmp_path / "nothing", tmp_path / "copy", reset=False, now=NOW)


def test_snapshots_cache_db_cleanly_without_wal_or_shm_artifacts(live: Path) -> None:
    live_db = WorkspaceDb(
        live / ".cache" / "cache.db",
        role="cache",
        synchronous="OFF",
        migrations=CACHE_MIGRATIONS,
        recover_on_corrupt=True,
    )
    with live_db.write() as conn:
        conn.execute(
            "INSERT INTO design_backdrops (path_key, file_stamp, backdrop) VALUES (?, ?, ?)",
            ("art.png", "v1", "dark"),
        )

    copy = default_copy(live)
    # Keep a live read handle open while copying so -wal and -shm exist in live/.cache/.
    with live_db.read():
        assert (live / ".cache" / "cache.db-wal").is_file()
        prepared = prepare(live, copy, reset=False, now=NOW)

    assert prepared.copied
    assert (copy / ".cache" / "cache.db").is_file()
    assert not (copy / ".cache" / "cache.db-wal").exists()
    assert not (copy / ".cache" / "cache.db-shm").exists()

    copy_db = WorkspaceDb(
        copy / ".cache" / "cache.db",
        role="cache",
        synchronous="OFF",
        migrations=CACHE_MIGRATIONS,
        recover_on_corrupt=True,
    )
    with copy_db.read() as conn:
        row = conn.execute(
            "SELECT backdrop FROM design_backdrops WHERE path_key = 'art.png'"
        ).fetchone()
    assert row == ("dark",)

    # Resetting closes copy's open SQLite handles before removing the directory on Windows.
    reset = prepare(live, copy, reset=True, now=LATER)
    assert reset.copied
    assert not (copy / ".cache" / "cache.db-wal").exists()
    assert not (copy / ".cache" / "cache.db-shm").exists()
