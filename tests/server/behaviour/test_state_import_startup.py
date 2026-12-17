"""Startup wiring for ``ensure_state_imported`` in the server lifespan and CLI commands
that read or snapshot ``state.db`` (ADR-0076, plan PR 8)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from etsy_listings.cli.app import app as cli_app
from etsy_listings.core.backup.state import RunRecord
from etsy_listings.core.engine.run import RunReport
from etsy_listings.core.orders.model import Order
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

NOW = datetime(2026, 12, 17, 15, 0, 0, tzinfo=UTC)


def _seed_legacy_order(workspace: Workspace, receipt: int = 4201) -> Order:
    order = Order(receipt=receipt, ordered_at=NOW - timedelta(hours=3), buyer_first_name="Nora")
    path = workspace.order_file(receipt)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(order.model_dump_json(by_alias=True), encoding="utf-8")
    return order


def test_server_lifespan_imports_legacy_state_before_scheduler_and_routes(
    workspace_root: Path,
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    order = _seed_legacy_order(workspace, 4201)
    ran_at = NOW - timedelta(minutes=5)
    workspace.schedule_file().parent.mkdir(parents=True, exist_ok=True)
    workspace.schedule_file().write_text(
        json.dumps({"last_completed": {"etsy_receipts": ran_at.isoformat()}}),
        encoding="utf-8",
    )

    app = create_app(workspace)
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200
        assert OrderStore(workspace).load(4201) == order
        assert app.state.services.scheduler.last_completed("etsy_receipts") == ran_at
        assert not workspace.order_file(4201).exists()
        assert not workspace.schedule_file().exists()
        assert workspace.legacy_backup_dir().is_dir()


def test_cli_apply_imports_legacy_state_before_running_engine(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    order = _seed_legacy_order(workspace, 4202)
    seen_during_apply: list[Order | None] = []

    def _fake_apply(ctx, *_args, **_kwargs) -> RunReport:
        seen_during_apply.append(OrderStore(ctx.workspace).load(4202))
        return RunReport(outcomes=())

    monkeypatch.setattr("etsy_listings.cli.app.apply_listings", _fake_apply)

    result = CliRunner().invoke(cli_app, ["apply", "--all", "--root", str(workspace_root)])

    assert result.exit_code == 0, result.output
    assert seen_during_apply == [order]
    assert not workspace.order_file(4202).exists()


def test_cli_backup_run_imports_legacy_state_before_snapshotting(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    order = _seed_legacy_order(workspace, 4203)
    seen_during_backup: list[Order | None] = []

    def _fake_run(self, *_args, **_kwargs) -> RunRecord:
        seen_during_backup.append(OrderStore(self.workspace).load(4203))
        return RunRecord(
            repository="fake",
            started_at=NOW,
            finished_at=NOW,
            outcome="succeeded",
            snapshot_id="abcd1234",
        )

    monkeypatch.setattr(
        "etsy_listings.cli.backup.BackupRunner.run",
        _fake_run,
    )

    result = CliRunner().invoke(cli_app, ["backup", "run", "--root", str(workspace_root)])

    assert result.exit_code == 0, result.output
    assert seen_during_backup == [order]
    assert not workspace.order_file(4203).exists()
