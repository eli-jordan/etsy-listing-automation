"""``etsy-listings migrate conversations``: what it prints for a dry run and a real one, and that
``ui`` refuses a workspace it hasn't migrated yet (ADR-0069)."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from typer.testing import CliRunner

from etsy_listings.cli.app import app
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import old_records as old

runner = CliRunner()
RECEIPT = 4270000001
AT = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)


def _old_follow_up(root: Path) -> None:
    workspace = Workspace.discover(root_override=root)
    old.write_follow_up(
        workspace,
        old.follow_up(
            RECEIPT,
            AT,
            messages={"shipped": old.sent(AT, text="On its way!")},
            replies=[old.reply("m1", "Love it", AT)],
        ),
    )


def test_a_dry_run_prints_what_would_change_and_writes_nothing(workspace_root: Path) -> None:
    _old_follow_up(workspace_root)
    before = (workspace_root / f"follow-ups/{RECEIPT}.json").read_bytes()

    result = runner.invoke(
        app, ["migrate", "conversations", "--root", str(workspace_root), "--dry-run"]
    )

    assert result.exit_code == 0, result.output
    assert "Would migrate 1 receipts: 2 conversation entries" in result.output
    assert f"would rewrite follow-ups/{RECEIPT}.json" in result.output
    assert f"would create .state/conversations/{RECEIPT}.jsonl" in result.output
    assert "Nothing was written (--dry-run)." in result.output
    assert (workspace_root / f"follow-ups/{RECEIPT}.json").read_bytes() == before
    assert not (workspace_root / ".state/conversations").exists()


def test_a_run_migrates_says_where_the_copies_are_and_a_second_run_finds_nothing(
    workspace_root: Path,
) -> None:
    _old_follow_up(workspace_root)

    result = runner.invoke(app, ["migrate", "conversations", "--root", str(workspace_root)])
    again = runner.invoke(app, ["migrate", "conversations", "--root", str(workspace_root)])

    assert result.exit_code == 0, result.output
    assert "Migrated 1 receipts" in result.output
    assert "The files it changed are copied in" in result.output
    assert (workspace_root / f".state/conversations/{RECEIPT}.jsonl").is_file()
    assert "Nothing to migrate" in again.output


def test_ui_refuses_a_workspace_that_needs_the_migration(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _old_follow_up(workspace_root)
    served: list[Any] = []
    monkeypatch.setattr("uvicorn.run", lambda app_, **_: served.append(app_))

    result = runner.invoke(app, ["ui", "--root", str(workspace_root)])

    assert result.exit_code == 1
    assert "etsy-listings migrate conversations --root" in result.output
    assert served == []


def _follow_up_beside_an_order(root: Path) -> None:
    """A workspace as the app kept it before ADR-0070."""
    workspace = Workspace.discover(root_override=root)
    old.write_follow_up(workspace, old.follow_up_v2(RECEIPT, AT))


def test_migrate_orders_prints_what_it_moves_and_a_second_run_finds_nothing(
    workspace_root: Path,
) -> None:
    _follow_up_beside_an_order(workspace_root)

    dry = runner.invoke(app, ["migrate", "orders", "--root", str(workspace_root), "--dry-run"])
    result = runner.invoke(app, ["migrate", "orders", "--root", str(workspace_root)])
    again = runner.invoke(app, ["migrate", "orders", "--root", str(workspace_root)])

    assert dry.exit_code == 0, dry.output
    assert "Would migrate 1 receipts" in dry.output
    assert f"would create .state/orders/{RECEIPT}/order.json" in dry.output
    assert f"would remove follow-ups/{RECEIPT}.json" in dry.output
    assert result.exit_code == 0, result.output
    assert "The files it changed are copied in" in result.output
    assert (workspace_root / f".state/orders/{RECEIPT}/order.json").is_file()
    assert not (workspace_root / f"follow-ups/{RECEIPT}.json").exists()
    assert "Nothing to migrate" in again.output


def test_migrate_orders_lists_the_folders_it_moves_under_state(workspace_root: Path) -> None:
    (workspace_root / f"orders/{RECEIPT}").mkdir(parents=True)
    (workspace_root / f"orders/{RECEIPT}/order.json").write_bytes(b'{"schema": 2}')

    dry = runner.invoke(app, ["migrate", "orders", "--root", str(workspace_root), "--dry-run"])
    result = runner.invoke(app, ["migrate", "orders", "--root", str(workspace_root)])

    assert dry.exit_code == 0, dry.output
    assert f"would move orders/{RECEIPT} to .state/orders/{RECEIPT}" in dry.output
    assert "Nothing was written (--dry-run)." in dry.output
    assert result.exit_code == 0, result.output
    assert f"moved orders/{RECEIPT} to .state/orders/{RECEIPT}" in result.output
    assert (workspace_root / f".state/orders/{RECEIPT}/order.json").is_file()


def test_migrate_orders_refuses_a_clash_under_state(workspace_root: Path) -> None:
    for folder, text in (("orders", b"one"), (".state/orders", b"two")):
        (workspace_root / f"{folder}/{RECEIPT}").mkdir(parents=True)
        (workspace_root / f"{folder}/{RECEIPT}/order.json").write_bytes(text)

    result = runner.invoke(app, ["migrate", "orders", "--root", str(workspace_root)])

    assert result.exit_code == 1
    assert f"Nothing was moved: orders/{RECEIPT}/order.json differs from" in result.output


def test_migrate_orders_asks_for_the_conversations_migration_first(workspace_root: Path) -> None:
    _old_follow_up(workspace_root)

    result = runner.invoke(app, ["migrate", "orders", "--root", str(workspace_root)])

    assert result.exit_code == 1
    assert "etsy-listings migrate conversations --root" in result.output


def test_ui_refuses_a_workspace_that_needs_the_orders_migration(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _follow_up_beside_an_order(workspace_root)
    served: list[Any] = []
    monkeypatch.setattr("uvicorn.run", lambda app_, **_: served.append(app_))

    result = runner.invoke(app, ["ui", "--root", str(workspace_root)])

    assert result.exit_code == 1
    assert "etsy-listings migrate orders --root" in result.output
    assert served == []


def _old_batch(root: Path) -> None:
    (root / ".cache/batches/b1").mkdir(parents=True)
    (root / ".cache/batches/b1.json").write_bytes(b'{"schema": 1}')
    (root / ".cache/batches/b1/uploads").mkdir()
    (root / ".cache/batches/b1/uploads/a.png").write_bytes(b"png")


def test_migrate_cache_records_prints_what_it_moves_and_a_second_run_finds_nothing(
    workspace_root: Path,
) -> None:
    _old_batch(workspace_root)
    args = ["migrate", "cache-records", "--root", str(workspace_root)]

    dry = runner.invoke(app, [*args, "--dry-run"])
    result = runner.invoke(app, args)
    again = runner.invoke(app, args)

    assert dry.exit_code == 0, dry.output
    assert "would move .cache/batches/b1.json to .state/batches/b1.json" in dry.output
    assert "Nothing was written (--dry-run)." in dry.output
    assert result.exit_code == 0, result.output
    assert "moved .cache/batches/b1 to .state/batches/b1" in result.output
    assert "The moves are listed in" in result.output
    assert (workspace_root / ".state/batches/b1/uploads/a.png").read_bytes() == b"png"
    assert not (workspace_root / ".cache/batches").exists()
    assert "Nothing to migrate" in again.output


def test_migrate_cache_records_refuses_a_clash_under_state(workspace_root: Path) -> None:
    _old_batch(workspace_root)
    (workspace_root / ".state/batches").mkdir(parents=True)
    (workspace_root / ".state/batches/b1.json").write_bytes(b"{}")

    result = runner.invoke(app, ["migrate", "cache-records", "--root", str(workspace_root)])

    assert result.exit_code == 1
    assert "Nothing was moved: .cache/batches/b1.json differs from" in result.output
    assert (workspace_root / ".cache/batches/b1.json").is_file()


def test_ui_asks_for_every_migration_in_turn(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A workspace that needs all three is refused for each in the order to run them."""
    _old_follow_up(workspace_root)
    _old_batch(workspace_root)
    monkeypatch.setattr("uvicorn.run", lambda app_, **_: None)
    for command in ("conversations", "orders", "cache-records"):
        refused = runner.invoke(app, ["ui", "--root", str(workspace_root)])
        assert refused.exit_code == 1
        assert f"etsy-listings migrate {command} --root" in refused.output
        done = runner.invoke(app, ["migrate", command, "--root", str(workspace_root)])
        assert done.exit_code == 0, done.output

    assert runner.invoke(app, ["ui", "--root", str(workspace_root)]).exit_code == 0
    assert (workspace_root / ".state/batches/b1.json").is_file()
    assert (workspace_root / f".state/orders/{RECEIPT}/order.json").is_file()
