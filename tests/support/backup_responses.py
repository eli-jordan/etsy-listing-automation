"""Fixed backup API answers, for screens that need backups set up without running restic.

Every time is a fixed offset from the given ``now``, so the page reads the same each run.
Each answer goes through the API's own model, so it carries every default the API sends.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from pydantic import BaseModel

from etsy_listings.core.application.backup_overview import BackupOverview
from etsy_listings.server.api.schemas import BackupHistoryResponse, BackupSnapshotsResponse

REPOSITORY = "C:/Users/seller/backup-storage"
ICLOUD = "C:/Users/seller/iCloudDrive/naturally-inked-backup"
USB = "E:/naturally-inked-backup"
WORKSPACE = "C:/Users/seller/naturally-inked-studio-workspace"

Json = dict[str, Any]


def _wire(model: type[BaseModel], body: Json) -> Json:
    return model.model_validate(body).model_dump(mode="json")


def _at(now: datetime, hours: float) -> str:
    return (now + timedelta(hours=hours)).isoformat()


def settings_block() -> Json:
    return {
        "repository": REPOSITORY,
        "destinations": [ICLOUD, USB],
        "interval_hours": 12,
        "retention": {"keep_within_days": 7, "weekly": 4, "monthly": 3},
    }


def _repository(now: datetime, *, missing: bool = False) -> Json:
    return {
        "path": REPOSITORY,
        "missing": missing,
        "password_stored": True,
        "snapshots": 0 if missing else 3,
        "last_prune": None if missing else _at(now, -26),
        "last_check": None if missing else {"at": _at(now, -26), "ok": True},
    }


def _destinations(now: datetime, *, changed: bool) -> list[Json]:
    icloud: Json = {
        "path": ICLOUD,
        "name": "iCloud Drive",
        "icloud": True,
        "last_copy": _at(now, -2),
        "last_check": {"at": _at(now, -26), "ok": True},
    }
    if changed:
        icloud |= {
            "changed": [
                {"name": "data/3a/3a9f0c", "expected_size": 4_194_304, "actual_size": 1_048_576}
            ],
            "unexpected": ["index/5c2e 2"],
            "set_aside": f"{ICLOUD}-set-aside-2026-12-01",
        }
    usb: Json = {
        "path": USB,
        "name": "naturally-inked-backup",
        "last_copy": _at(now, -30),
        "problem": "E:/ could not be reached: the drive is not plugged in.",
        "short_problem": "Not reachable",
        "behind": True,
    }
    return [icloud, usb]


def _restore(now: datetime, outcome: str) -> Json:
    restore: Json = {
        "snapshot_id": "a" * 64,
        "snapshot_time": _at(now, -26),
        "target": f"{WORKSPACE}-restore-aaaaaaaa",
        "started_at": _at(now, -1),
        "outcome": outcome,
    }
    if outcome == "running":
        return restore | {
            "fraction": 0.42,
            "bytes_done": 1_288_490_189,
            "bytes_total": 3_067_833_782,
            "files_done": 4_210,
            "files_total": 9_874,
            "seconds_left": 340,
        }
    return restore | {
        "finished_at": _at(now, -0.5),
        "fraction": 1.0,
        "bytes_done": 3_067_833_782,
        "bytes_total": 3_067_833_782,
        "files_done": 9_874,
        "files_total": 9_874,
    }


def status_needing_attention(now: datetime) -> Json:
    """Backed up, with a copy to repair, a copy behind, and a restore that finished."""
    return _wire(
        BackupOverview,
        {
            "enabled": True,
            "interval_hours": 12,
            "last_success": _at(now, -2),
            "next_due": _at(now, 10),
            "repository": _repository(now),
            "destinations": _destinations(now, changed=True),
            "warnings": [
                {
                    "kind": "changed",
                    "message": "2 files in the iCloud Drive copy differ from the backup.",
                    "destination": ICLOUD,
                },
                {
                    "kind": "behind",
                    "message": "The naturally-inked-backup copy is 30 hours behind.",
                    "destination": USB,
                },
            ],
            "restore": _restore(now, "succeeded"),
            "password_min_length": 12,
        },
    )


def status_running(now: datetime) -> Json:
    """A backup copying to a destination while a restore runs."""
    return _wire(
        BackupOverview,
        {
            "enabled": True,
            "interval_hours": 12,
            "last_success": _at(now, -2),
            "next_due": _at(now, 10),
            "running": {
                "operation": "backup",
                "started_at": _at(now, -0.1),
                "step": "copying",
                "files_done": 120,
                "files_total": 480,
                "destination": ICLOUD,
            },
            "repository": _repository(now),
            "destinations": _destinations(now, changed=False)[:1],
            "warnings": [],
            "restore": _restore(now, "running"),
            "password_min_length": 12,
        },
    )


def status_repository_missing(now: datetime) -> Json:
    return _wire(
        BackupOverview,
        {
            "enabled": True,
            "interval_hours": 12,
            "next_due": _at(now, 0),
            "repository": _repository(now, missing=True),
            "destinations": _destinations(now, changed=False)[:1],
            "warnings": [
                {
                    "kind": "repository_missing",
                    "message": f"There is no backup storage folder at {REPOSITORY}.",
                }
            ],
            "restore": _restore(now, "failed") | {"message": "The target folder is not empty."},
            "password_min_length": 12,
        },
    )


def history(now: datetime) -> Json:
    def run(hours: float, outcome: str, **more: Any) -> Json:
        return {
            "repository": REPOSITORY,
            "started_at": _at(now, hours),
            "finished_at": _at(now, hours + 0.05),
            "outcome": outcome,
            **more,
        }

    copies = [
        {"destination": ICLOUD, "outcome": "copied"},
        {"destination": USB, "outcome": "unreachable", "message": "E:/ could not be reached."},
    ]
    names = {ICLOUD: "iCloud Drive", USB: "naturally-inked-backup"}
    return _wire(
        BackupHistoryResponse,
        {
            "runs": [
                {
                    "run": run(
                        -2,
                        "succeeded",
                        snapshot_id="c" * 64,
                        data_added=48_234_496,
                        copies=copies,
                    ),
                    "kept_as": "recent",
                    "names": names,
                },
                {
                    "run": run(
                        -14,
                        "succeeded",
                        snapshot_id="b" * 64,
                        data_added=1_204,
                        warnings=["designs/locked.psd: the file is in use"],
                        copies=copies[:1],
                    ),
                    "kept_as": "recent",
                    "names": names,
                },
                {
                    "run": run(
                        -20,
                        "failed",
                        failed_step="backup",
                        message="the repository is locked by another process",
                    ),
                    "names": {},
                },
                {
                    "run": run(-26, "succeeded", snapshot_id="a" * 64, data_added=3_067_833_782),
                    "kept_as": "weekly",
                    "names": {},
                },
            ]
        },
    )


def snapshots(now: datetime) -> Json:
    def snapshot(char: str, hours: float, files: int, size: int) -> Json:
        return {
            "id": char * 64,
            "short_id": char * 8,
            "time": _at(now, hours),
            "files": files,
            "size": size,
            "restore_target": f"{WORKSPACE}-restore-{char * 8}",
        }

    return _wire(
        BackupSnapshotsResponse,
        {
            "workspace": WORKSPACE,
            "snapshots": [
                snapshot("c", -2, 9_901, 3_116_068_278),
                snapshot("b", -14, 9_880, 3_067_835_000),
                snapshot("a", -26, 9_874, 3_067_833_782),
            ],
        },
    )
