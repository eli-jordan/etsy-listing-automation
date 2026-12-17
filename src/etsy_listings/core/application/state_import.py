"""Automatic idempotent startup import of legacy ``.state/`` JSON/JSONL records into
``.state/state.db`` (ADR-0076, P6)."""

from __future__ import annotations

import json
import logging
import sqlite3
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from pydantic import TypeAdapter, ValidationError

from etsy_listings.core.ai.proposals import SCHEMA as PROPOSAL_SCHEMA
from etsy_listings.core.ai.proposals import ProposalRecord
from etsy_listings.core.batches.records import SCHEMA as BATCH_SCHEMA
from etsy_listings.core.batches.records import Batch, batch_status
from etsy_listings.core.clock import utc_now
from etsy_listings.core.conversations.model import ENTRY, Message, Sent
from etsy_listings.core.orders.model import SCHEMA as ORDER_SCHEMA
from etsy_listings.core.orders.model import Event, Order
from etsy_listings.core.push.devices import DEVICES_FILE, Device
from etsy_listings.core.push.keys import KEY_FILE
from etsy_listings.core.push.notifier import STATE_FILE as NOTIFIED_FILE
from etsy_listings.core.push.notifier import NotifiedState
from etsy_listings.core.workspace import jsonl
from etsy_listings.core.workspace.atomic import read_bytes_retrying
from etsy_listings.core.workspace.sqlite import (
    KV_EXTENSION_HEALTH,
    KV_FOLLOW_UPS_SYNC,
    KV_INTAKE_HEALTH,
    KV_RECEIPTS_SYNC,
    KV_SCHEDULE,
    KV_SEND_WATCH,
    state_db,
)
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

META_LEGACY_IMPORTED = "legacy_imported"
_BACKUP_REWRITES_FILE = "backup-rewrites.json"
_DEVICE_LIST = TypeAdapter(list[Device])


@dataclass(frozen=True)
class StateImportResult:
    """Outcome of :func:`ensure_state_imported`."""

    imported: bool
    backup_dir: Path | None = None
    files_archived: int = 0


@dataclass(frozen=True)
class _LegacyFiles:
    orders: tuple[tuple[int, Path | None, Path | None], ...]
    conversations: tuple[tuple[int, Path], ...]
    batches: tuple[Path, ...]
    proposals: tuple[Path, ...]
    push_vapid: Path | None
    push_devices: Path | None
    push_notified: Path | None
    kv: tuple[tuple[str, Path], ...]
    retired: tuple[Path, ...]

    def all_paths(self) -> list[Path]:
        paths: list[Path] = []
        for _, order_file, events_file in self.orders:
            if order_file is not None:
                paths.append(order_file)
            if events_file is not None:
                paths.append(events_file)
        paths.extend(path for _, path in self.conversations)
        paths.extend(self.batches)
        paths.extend(self.proposals)
        paths.extend(
            path
            for path in (self.push_vapid, self.push_devices, self.push_notified)
            if path is not None
        )
        paths.extend(path for _, path in self.kv)
        paths.extend(self.retired)
        return paths


def ensure_state_imported(
    workspace: Workspace,
    *,
    clock: Callable[[], datetime] = utc_now,
) -> StateImportResult:
    """Import legacy ``.state/`` JSON/JSONL records into ``state.db`` once, transactionally, then
    archive the imported files under ``.state/legacy-backup/<UTC-timestamp>/`` (ADR-0076)."""
    db = state_db(workspace)
    with db.read() as conn:
        if _is_imported(conn):
            return StateImportResult(imported=False)

    with db.write() as conn:
        if _is_imported(conn):
            return StateImportResult(imported=False)
        legacy = _discover_legacy_files(workspace)
        paths = legacy.all_paths()
        if not paths:
            _mark_imported(conn, "1")
            return StateImportResult(imported=False)
        imported_at = clock()
        _import_all_in_tx(conn, legacy, imported_at.isoformat())
        _mark_imported(conn, imported_at.isoformat())

    backup_dir = _archive_legacy_files(workspace, paths, imported_at)
    logger.info(
        "imported %d legacy .state file(s) into state.db; archived originals under %s",
        len(paths),
        backup_dir,
    )
    return StateImportResult(imported=True, backup_dir=backup_dir, files_archived=len(paths))


def _is_imported(conn: sqlite3.Connection) -> bool:
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (META_LEGACY_IMPORTED,)).fetchone()
    return row is not None


def _mark_imported(conn: sqlite3.Connection, value: str) -> None:
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (META_LEGACY_IMPORTED, value),
    )


def _if_file(path: Path) -> Path | None:
    return path if path.is_file() else None


def _discover_orders(workspace: Workspace) -> tuple[tuple[int, Path | None, Path | None], ...]:
    found: list[tuple[int, Path | None, Path | None]] = []
    for receipt in workspace.order_receipts():
        order_file = _if_file(workspace.order_file(receipt))
        events_file = _if_file(workspace.order_events_file(receipt))
        if order_file is not None or events_file is not None:
            found.append((receipt, order_file, events_file))
    return tuple(found)


def _discover_conversations(workspace: Workspace) -> tuple[tuple[int, Path], ...]:
    directory = workspace.conversations_dir()
    if not directory.is_dir():
        return ()
    found = [
        (int(path.stem), path)
        for path in directory.iterdir()
        if path.is_file() and path.suffix.lower() == ".jsonl" and path.stem.isdigit()
    ]
    found.sort(key=lambda pair: pair[0])
    return tuple(found)


def _discover_proposals(workspace: Workspace) -> tuple[Path, ...]:
    directory = workspace.proposals_dir()
    if not directory.is_dir():
        return ()
    return tuple(
        sorted(
            (
                path
                for path in directory.iterdir()
                if path.is_file() and path.suffix.lower() == ".json"
            ),
            key=lambda path: path.name,
        )
    )


def _discover_kv(workspace: Workspace) -> tuple[tuple[str, Path], ...]:
    candidates = (
        (KV_SCHEDULE, workspace.schedule_file()),
        (KV_RECEIPTS_SYNC, workspace.receipts_file()),
        (KV_INTAKE_HEALTH, workspace.intake_health_file()),
        (KV_FOLLOW_UPS_SYNC, workspace.follow_ups_sync_file()),
        (KV_EXTENSION_HEALTH, workspace.extension_health_file()),
        (KV_SEND_WATCH, workspace.send_watch_file()),
    )
    return tuple((key, path) for key, path in candidates if path.is_file())


def _discover_legacy_files(workspace: Workspace) -> _LegacyFiles:
    push_dir = workspace.push_dir()
    rewrites = _if_file(workspace.state_dir() / _BACKUP_REWRITES_FILE)
    return _LegacyFiles(
        orders=_discover_orders(workspace),
        conversations=_discover_conversations(workspace),
        batches=tuple(workspace.batch_file(batch_id) for batch_id in workspace.batch_ids()),
        proposals=_discover_proposals(workspace),
        push_vapid=_if_file(push_dir / KEY_FILE),
        push_devices=_if_file(push_dir / DEVICES_FILE),
        push_notified=_if_file(push_dir / NOTIFIED_FILE),
        kv=_discover_kv(workspace),
        retired=(rewrites,) if rewrites is not None else (),
    )


def _import_all_in_tx(conn: sqlite3.Connection, legacy: _LegacyFiles, imported_at: str) -> None:
    _import_orders(conn, legacy.orders, imported_at)
    _import_conversations(conn, legacy.conversations)
    _import_batches(conn, legacy.batches)
    _import_proposals(conn, legacy.proposals, imported_at)
    _import_push(conn, legacy)
    _import_kv(conn, legacy.kv, imported_at)


def _import_orders(
    conn: sqlite3.Connection,
    orders: tuple[tuple[int, Path | None, Path | None], ...],
    imported_at: str,
) -> None:
    for receipt, order_file, events_file in orders:
        if order_file is not None:
            _import_order_file(conn, receipt, order_file, imported_at)
        if events_file is not None:
            _import_order_events(conn, receipt, events_file)


def _import_order_file(
    conn: sqlite3.Connection, receipt: int, path: Path, imported_at: str
) -> None:
    order = _parse_order_file(receipt, path)
    if order is None:
        return
    conn.execute(
        "INSERT OR IGNORE INTO orders (receipt, has_custom, updated_at, payload_json) "
        "VALUES (?, ?, ?, ?)",
        (
            order.receipt,
            1 if order.custom is not None else 0,
            imported_at,
            order.model_dump_json(by_alias=True),
        ),
    )


def _parse_order_file(receipt: int, path: Path) -> Order | None:
    try:
        raw = json.loads(read_bytes_retrying(path))
    except (OSError, ValueError) as exc:
        logger.warning("legacy order %s (%s): unreadable JSON: %s", receipt, path, exc)
        return None
    if not isinstance(raw, dict) or raw.get("schema") != ORDER_SCHEMA:
        logger.warning("legacy order %s (%s): unexpected schema", receipt, path)
        return None
    try:
        order = Order.model_validate(raw)
    except ValidationError as exc:
        logger.warning("legacy order %s (%s): validation failed: %s", receipt, path, exc)
        return None
    if order.receipt != receipt:
        logger.warning("legacy order %s (%s): receipt mismatch (%s)", receipt, path, order.receipt)
        return None
    return order


def _import_order_events(conn: sqlite3.Connection, receipt: int, path: Path) -> None:
    exists = conn.execute("SELECT 1 FROM orders WHERE receipt = ?", (receipt,)).fetchone()
    if exists is None:
        logger.warning("legacy events %s: skipping orphan events without an order row", path)
        return
    events = _parse_events(path)
    if not events:
        return
    conn.executemany(
        "INSERT OR IGNORE INTO order_events (receipt, seq, at, payload_json) VALUES (?, ?, ?, ?)",
        [
            (receipt, seq, event.at.isoformat(), event.model_dump_json())
            for seq, event in enumerate(events, start=1)
        ],
    )


def _parse_events(path: Path) -> list[Event]:
    events: list[Event] = []
    for line in jsonl.read_lines(path):
        try:
            events.append(Event.model_validate_json(line))
        except (ValidationError, ValueError) as exc:
            logger.warning("legacy events %s: skipping invalid line: %s", path, exc)
    return events


def _import_conversations(
    conn: sqlite3.Connection, conversations: tuple[tuple[int, Path], ...]
) -> None:
    for receipt, path in conversations:
        rows = _parse_conversation_rows(receipt, path)
        if not rows:
            continue
        conn.executemany(
            "INSERT OR IGNORE INTO conversations "
            "(receipt, seq, entry_kind, message_id, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            rows,
        )


def _parse_conversation_rows(
    receipt: int, path: Path
) -> list[tuple[int, int, str, str | None, str]]:
    rows: list[tuple[int, int, str, str | None, str]] = []
    seq = 0
    for line in jsonl.read_lines(path):
        try:
            entry = ENTRY.validate_json(line)
        except (ValidationError, ValueError) as exc:
            logger.warning("legacy conversation %s: skipping invalid line: %s", path, exc)
            continue
        seq += 1
        message_id = entry.message_id if isinstance(entry, Message | Sent) else None
        payload = ENTRY.dump_json(entry, by_alias=True).decode("utf-8")
        rows.append((receipt, seq, entry.type, message_id, payload))
    return rows


def _import_batches(conn: sqlite3.Connection, batch_files: tuple[Path, ...]) -> None:
    for path in batch_files:
        batch = _parse_batch_file(path)
        if batch is None:
            continue
        meta = batch.model_dump(mode="json", by_alias=True, exclude={"rows"})
        conn.execute(
            "INSERT OR IGNORE INTO batches (id, created_at, label, status, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            (
                batch.id,
                batch.created_at.isoformat(),
                batch.label,
                batch_status(batch.rows),
                json.dumps(meta),
            ),
        )
        conn.executemany(
            "INSERT OR IGNORE INTO batch_rows "
            "(batch_id, row_id, position, listing_name, payload_json) "
            "VALUES (?, ?, ?, ?, ?)",
            [
                (batch.id, row.id, position, row.name, row.model_dump_json())
                for position, row in enumerate(batch.rows)
            ],
        )


def _parse_batch_file(path: Path) -> Batch | None:
    try:
        batch = Batch.model_validate_json(read_bytes_retrying(path))
    except (OSError, ValidationError, ValueError) as exc:
        logger.warning("legacy batch %s: unreadable: %s", path, exc)
        return None
    if batch.schema_version != BATCH_SCHEMA:
        logger.warning("legacy batch %s: unexpected schema %s", path, batch.schema_version)
        return None
    return batch


def _import_proposals(
    conn: sqlite3.Connection, proposal_files: tuple[Path, ...], imported_at: str
) -> None:
    for path in proposal_files:
        record = _parse_proposal_file(path)
        if record is None:
            continue
        conn.execute(
            "INSERT OR IGNORE INTO proposals (listing_name, updated_at, payload_json) "
            "VALUES (?, ?, ?)",
            (record.listing, imported_at, record.model_dump_json(by_alias=True)),
        )


def _parse_proposal_file(path: Path) -> ProposalRecord | None:
    try:
        record = ProposalRecord.model_validate_json(read_bytes_retrying(path))
    except (OSError, ValidationError, ValueError) as exc:
        logger.warning("legacy proposal %s: unreadable: %s", path, exc)
        return None
    if record.schema_version != PROPOSAL_SCHEMA:
        logger.warning("legacy proposal %s: unexpected schema %s", path, record.schema_version)
        return None
    if record.listing.casefold() != path.stem.casefold():
        logger.warning("legacy proposal %s: listing mismatch (%s)", path, record.listing)
        return None
    return record


def _import_push(conn: sqlite3.Connection, legacy: _LegacyFiles) -> None:
    if legacy.push_vapid is not None:
        _import_push_key(conn, legacy.push_vapid)
    if legacy.push_devices is not None:
        _import_push_devices(conn, legacy.push_devices)
    if legacy.push_notified is not None:
        _import_push_notified(conn, legacy.push_notified)


def _import_push_key(conn: sqlite3.Connection, path: Path) -> None:
    try:
        parsed = json.loads(read_bytes_retrying(path))
    except (OSError, ValueError) as exc:
        logger.warning("legacy push key %s: unreadable: %s", path, exc)
        return
    private_key = parsed.get("private_key") if isinstance(parsed, dict) else None
    if not isinstance(private_key, str) or not private_key:
        logger.warning("legacy push key %s: missing private_key", path)
        return
    conn.execute(
        "INSERT OR IGNORE INTO push_keys (id, payload_json) VALUES (1, ?)",
        (json.dumps({"private_key": private_key}),),
    )


def _import_push_devices(conn: sqlite3.Connection, path: Path) -> None:
    try:
        devices = _DEVICE_LIST.validate_json(read_bytes_retrying(path))
    except (OSError, ValidationError, ValueError) as exc:
        logger.warning("legacy push devices %s: unreadable: %s", path, exc)
        return
    conn.executemany(
        "INSERT OR IGNORE INTO push_devices (id, endpoint, payload_json) VALUES (?, ?, ?)",
        [(device.id, device.subscription.endpoint, device.model_dump_json()) for device in devices],
    )


def _import_push_notified(conn: sqlite3.Connection, path: Path) -> None:
    try:
        state = NotifiedState.model_validate_json(read_bytes_retrying(path))
    except (OSError, ValidationError, ValueError) as exc:
        logger.warning("legacy push notified %s: unreadable: %s", path, exc)
        return
    conn.execute(
        "INSERT OR IGNORE INTO push_notified (id, payload_json) VALUES (1, ?)",
        (state.model_dump_json(),),
    )


def _import_kv(
    conn: sqlite3.Connection, kv_files: tuple[tuple[str, Path], ...], imported_at: str
) -> None:
    for key, path in kv_files:
        try:
            parsed = json.loads(read_bytes_retrying(path))
        except (OSError, ValueError) as exc:
            logger.warning("legacy state %s (%s): unreadable JSON: %s", key, path, exc)
            continue
        if not isinstance(parsed, dict):
            logger.warning("legacy state %s (%s): expected JSON object", key, path)
            continue
        conn.execute(
            "INSERT OR IGNORE INTO kv_state (key, updated_at, payload_json) VALUES (?, ?, ?)",
            (key, imported_at, json.dumps(parsed)),
        )


def _unique_backup_dir(base: Path, stamp: str) -> Path:
    candidate = base / stamp
    suffix = 1
    while candidate.exists():
        suffix += 1
        candidate = base / f"{stamp}-{suffix}"
    return candidate


def _archive_legacy_files(workspace: Workspace, paths: list[Path], imported_at: datetime) -> Path:
    stamp = imported_at.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
    backup_dir = _unique_backup_dir(workspace.legacy_backup_dir(), stamp)
    state_root = workspace.state_dir()
    for source in paths:
        relative = source.relative_to(state_root)
        destination = backup_dir / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        source.replace(destination)
    return backup_dir
