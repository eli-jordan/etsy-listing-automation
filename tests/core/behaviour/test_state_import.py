"""Automatic idempotent startup import from legacy ``.state/`` JSON/JSONL files into
``.state/state.db`` (ADR-0078, plan PR 8)."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
import sys
import threading
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from py_vapid import Vapid

from etsy_listings.core.ai.proposals import (
    ProposalChoices,
    ProposalRecord,
    ProposalResolution,
    ProposalStore,
    SeoProposalSnapshot,
    SeoRationaleEntry,
    SeoWarningEntry,
)
from etsy_listings.core.application import state_import
from etsy_listings.core.application.backup_restore import prepare_restore
from etsy_listings.core.application.backup_run import BackupRunner
from etsy_listings.core.application.follow_ups.sync import SyncState, sync_state
from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.orders.intake import (
    INTAKE_ALERT_AFTER,
    _Watermark,
    intake_alert,
)
from etsy_listings.core.application.receipts.send_watch import watching
from etsy_listings.core.application.scheduler import Scheduler
from etsy_listings.core.application.state_import import (
    META_ARCHIVE_PENDING,
    META_LEGACY_IMPORTED,
    ensure_state_imported,
)
from etsy_listings.core.backup.binary import ResticBinaries
from etsy_listings.core.batches.records import Batch, BatchRow, BatchStore
from etsy_listings.core.browser_extension import CaptureReport, Health, capture_alert
from etsy_listings.core.conversations.model import (
    ENTRY,
    CustomRead,
    Entry,
    FollowUpRead,
    Message,
    Sent,
    ThreadOrder,
)
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.market import MarketResult
from etsy_listings.core.market import snapshot as market_snapshot
from etsy_listings.core.market.snapshot import MarketSnapshot
from etsy_listings.core.orders.events import OrderPlaced, StatusChanged
from etsy_listings.core.orders.model import CustomPart, Event, Order, Variant, new_event
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.push.devices import (
    DEVICES_FILE,
    Device,
    DeviceStore,
    Subscription,
    SubscriptionKeys,
)
from etsy_listings.core.push.keys import KEY_FILE, vapid_keys
from etsy_listings.core.push.notifier import STATE_FILE as NOTIFIED_FILE
from etsy_listings.core.push.notifier import Notified, NotifiedState, Notifier
from etsy_listings.core.push.sender import NoSender
from etsy_listings.core.workspace import atomic, layout
from etsy_listings.core.workspace.sqlite import backup_sqlite, close_workspace_dbs, state_db
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.backups import configure_backups
from tests.support.restic import InMemoryRestic

NOW = datetime(2026, 12, 17, 14, 30, 0, tzinfo=UTC)
STAMP = "20261217T143000Z"


def _write_json(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _write_jsonl(path: Path, lines: list[bytes], *, torn_tail: bytes = b"") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = b"".join(line + b"\n" for line in lines) + torn_tail
    path.write_bytes(data)


def _sample_orders() -> tuple[Order, Order, list[Event]]:
    custom_order = Order(
        receipt=1001,
        ordered_at=NOW - timedelta(days=2),
        buyer_first_name="Maya",
        custom=CustomPart(
            receipt=1001,
            listing="custom-dog-shirt",
            variant=Variant(colour="black", size="M"),
            answers={"pet_name": "Biscuit"},
            status="proof_ready",
        ),
    )
    regular_order = Order(
        receipt=1002,
        ordered_at=NOW - timedelta(days=1),
        buyer_first_name="Liam",
        conversation_id=9002,
    )
    events = [
        new_event(
            StatusChanged(from_status=None, to="paid", trigger="intake"),
            NOW - timedelta(days=2),
        ),
        new_event(
            OrderPlaced(colour="black", size="M", photos=1, answers={"pet_name": "Biscuit"}),
            NOW - timedelta(days=2, seconds=-5),
        ),
    ]
    return custom_order, regular_order, events


def _sample_conversation() -> list[Entry]:
    t0 = NOW - timedelta(hours=6)
    buyer_msg = Message(
        id="e1",
        message_id="m-100",
        sender="buyer",
        text="Looks amazing!",
        at=t0,
        recorded_at=t0,
    )
    seller_send = Sent(
        id="e2",
        kind="proof",
        message_id="m-101",
        text="Here is your proof",
        how="extension",
        proof=1,
        versions=["v1"],
        at=t0 + timedelta(minutes=5),
        recorded_at=t0 + timedelta(minutes=5),
    )
    reading = CustomRead(
        id="e3",
        messages=["m-100"],
        by="ai",
        value="approval",
        note="Buyer approved",
        at=t0 + timedelta(minutes=10),
        recorded_at=t0 + timedelta(minutes=10),
    )
    follow_read = FollowUpRead(
        id="e4",
        messages=["m-100"],
        by="seller",
        value="happy",
        note="Positive reply",
        at=t0 + timedelta(minutes=15),
        recorded_at=t0 + timedelta(minutes=15),
    )
    order = ThreadOrder(
        id="e5",
        conversation_id=9001,
        message_ids=["m-100", "m-101"],
        times={"m-100": t0, "m-101": t0 + timedelta(minutes=5)},
        verified=True,
        at=t0 + timedelta(minutes=20),
        recorded_at=t0 + timedelta(minutes=20),
    )
    return [buyer_msg, seller_send, reading, follow_read, order]


def _sample_batch() -> Batch:
    return Batch(
        id="b-2026-01",
        listing_template="comfort-colors-tee",
        template={"garment_profile": "cc-1717"},
        template_saved_at=NOW - timedelta(days=3),
        label="Winter Drop",
        created_at=NOW - timedelta(days=3),
        rows=[
            BatchRow(
                id="r2",
                sha256="aa" * 32,
                sources=["second.png"],
                base="second-design",
                name="second-design",
                design="second-design",
                creation="created",
                ai="done",
                reviewed=True,
            ),
            BatchRow(
                id="r1",
                sha256="bb" * 32,
                sources=["first.png"],
                base="first-design",
                name="first-design",
                design="first-design",
                creation="created",
                ai="queued",
                reviewed=False,
            ),
        ],
    )


def _sample_proposal() -> ProposalRecord:
    return ProposalRecord(
        listing="take-a-hike",
        proposal=ProposalChoices(
            titles=["Mountain Hiking T-Shirt"],
            tags=["hiking shirt", "mountain tee"],
            description_leads=["Soft cotton tee for mountain trails."],
            rationale=[
                SeoRationaleEntry(
                    phrase="hiking shirt",
                    intent="core_product",
                    reason="High buyer demand",
                    used_in=["title", "tags"],
                )
            ],
            warnings=[SeoWarningEntry(message="Check trademark", kind="general")],
            observed_text="TAKE A HIKE",
        ),
        snapshot=SeoProposalSnapshot(
            brief="Outdoor graphic",
            product_type="Unisex Tee",
            etsy_category="T-shirts",
            materials=["cotton"],
            colors=["black"],
            garment_brand="Comfort Colors",
            garment_model="1717",
            garment_profile="cc-1717",
            design={"default": "designs/take-a-hike.png"},
            design_content_hash="cc" * 32,
        ),
        generated_at=NOW - timedelta(hours=1),
        origin="manual",
        resolution=ProposalResolution(title="accepted", tags="pending", lead="dismissed"),
    )


def _sample_push() -> tuple[str, list[Device], NotifiedState]:
    key = Vapid()
    key.generate_keys()
    pem = key.private_pem().decode("ascii")
    devices = [
        Device(
            id="dev-1",
            subscription=Subscription(
                endpoint="https://push.example.test/sub/1",
                keys=SubscriptionKeys(p256dh="pub1", auth="auth1"),
            ),
            name="Eli's iPhone",
            origin="https://studio.example.test",
            created_at=NOW - timedelta(days=5),
            last_reached_at=NOW - timedelta(hours=1),
        ),
        Device(
            id="dev-2",
            subscription=Subscription(
                endpoint="https://push.example.test/sub/2",
                keys=SubscriptionKeys(p256dh="pub2", auth="auth2"),
            ),
            name="Eli's iPad",
            origin="https://studio.example.test",
            created_at=NOW - timedelta(days=4),
        ),
    ]
    notified = NotifiedState(
        orders={1001: Notified(reason="proof_ready", since=NOW - timedelta(hours=2))},
        alerts=["etsy_sync"],
        rollup_sent_on=date(2026, 12, 17),
    )
    return pem, devices, notified


@dataclass(frozen=True)
class _ExpectedRecords:
    custom_order: Order
    regular_order: Order
    events: list[Event]
    conversation: list[Entry]
    batch: Batch
    proposal: ProposalRecord
    vapid_pem: str
    devices: list[Device]
    notified: NotifiedState


def _populate_legacy_workspace(workspace: Workspace) -> _ExpectedRecords:
    custom_order, regular_order, events = _sample_orders()
    conversation = _sample_conversation()
    batch = _sample_batch()
    proposal = _sample_proposal()
    vapid_pem, devices, notified = _sample_push()

    _write_json(workspace.order_file(1001), custom_order.model_dump(mode="json", by_alias=True))
    _write_json(workspace.order_file(1002), regular_order.model_dump(mode="json", by_alias=True))
    _write_jsonl(
        workspace.order_events_file(1001),
        [event.model_dump_json().encode("utf-8") for event in events],
        torn_tail=b'{"id":"partial-torn-line',
    )
    # Binary folders under .state/orders/1001/ that must remain in place.
    (workspace.order_dir(1001) / layout.ORDER_PHOTO_DIR).mkdir(parents=True, exist_ok=True)
    (workspace.order_dir(1001) / layout.ORDER_PHOTO_DIR / "1.jpg").write_bytes(b"photo-bytes")
    (workspace.order_dir(1001) / layout.ORDER_VERSIONS_DIR).mkdir(parents=True, exist_ok=True)
    (workspace.order_dir(1001) / layout.ORDER_VERSIONS_DIR / "v1.png").write_bytes(b"v1-bytes")

    _write_jsonl(
        workspace.conversation_file(1001),
        [ENTRY.dump_json(entry, by_alias=True) for entry in conversation],
        torn_tail=b'{"type":"message","id":"torn',
    )

    _write_json(workspace.batch_file(batch.id), batch.model_dump(mode="json", by_alias=True))
    # Binary batch asset folders under .state/batches/<id>/ that must remain in place.
    (workspace.batch_template_dir(batch.id) / "assets").mkdir(parents=True, exist_ok=True)
    (workspace.batch_template_dir(batch.id) / "assets" / "chart.png").write_bytes(b"chart-bytes")
    upload = workspace.batch_upload_file(batch.id, "aa" * 32)
    upload.parent.mkdir(parents=True, exist_ok=True)
    upload.write_bytes(b"upload-bytes")

    _write_json(
        workspace.proposal_file(proposal.listing),
        proposal.model_dump(mode="json", by_alias=True),
    )

    _write_json(workspace.push_dir() / KEY_FILE, {"private_key": vapid_pem})
    _write_json(
        workspace.push_dir() / DEVICES_FILE,
        [device.model_dump(mode="json") for device in devices],
    )
    _write_json(workspace.push_dir() / NOTIFIED_FILE, notified.model_dump(mode="json"))

    _populate_legacy_kv_files(workspace)
    _write_json(workspace.state_dir() / "backup-rewrites.json", {"paths": [".state/orders/999"]})

    return _ExpectedRecords(
        custom_order=custom_order,
        regular_order=regular_order,
        events=events,
        conversation=conversation,
        batch=batch,
        proposal=proposal,
        vapid_pem=vapid_pem,
        devices=devices,
        notified=notified,
    )


def _populate_legacy_kv_files(workspace: Workspace) -> None:
    _write_json(
        workspace.schedule_file(),
        {"last_completed": {"etsy_receipts": (NOW - timedelta(minutes=15)).isoformat()}},
    )
    _write_json(workspace.receipts_file(), {"read_at": int((NOW - timedelta(hours=2)).timestamp())})
    _write_json(
        workspace.intake_health_file(),
        {"failures": INTAKE_ALERT_AFTER, "error": "Etsy 503"},
    )
    _write_json(
        workspace.follow_ups_sync_file(),
        SyncState(
            synced_at=NOW - timedelta(minutes=30),
            error="rate limited",
            listing_images={42: "https://img.example.test/42.jpg"},
        ).model_dump(mode="json"),
    )
    _write_json(
        workspace.extension_health_file(),
        Health(
            report=CaptureReport(page="inbox", messages=0, conversations=0),
            version="abc123",
            at=NOW - timedelta(minutes=10),
            alert="The Etsy inbox showed no conversations to the extension.",
        ).model_dump(mode="json"),
    )
    _write_json(
        workspace.send_watch_file(),
        {"watches": [{"receipt": 1002, "until": (NOW + timedelta(minutes=5)).isoformat()}]},
    )


def _assert_domain_stores_match(workspace: Workspace, expected: _ExpectedRecords) -> None:
    order_store = OrderStore(workspace)
    assert order_store.receipts() == [1001, 1002]
    assert order_store.load(1001) == expected.custom_order
    assert order_store.load(1002) == expected.regular_order
    assert expected.custom_order.custom is not None
    assert order_store.all_custom() == [expected.custom_order.custom]
    assert order_store.events(1001) == expected.events
    assert [seq for seq, _ in order_store.events_after(1001, 0)] == [1, 2]

    conv = ConversationStore(workspace).load(1001)
    assert list(conv.entries) == expected.conversation
    assert conv.known("m-100")
    assert conv.thread_order is not None
    assert conv.thread_order.conversation_id == 9001

    batch = BatchStore(workspace).load("b-2026-01")
    assert batch == expected.batch
    assert batch is not None
    assert [row.id for row in batch.rows] == ["r2", "r1"]

    assert ProposalStore(workspace).load("take-a-hike") == expected.proposal

    assert vapid_keys(workspace).private.private_pem().decode("ascii") == expected.vapid_pem
    assert DeviceStore(workspace).all() == expected.devices
    notifier = Notifier(workspace, DeviceStore(workspace), NoSender())
    assert notifier._read() == expected.notified

    scheduler = Scheduler(workspace, (), gate=JobGate())
    assert scheduler.last_completed("etsy_receipts") == NOW - timedelta(minutes=15)
    assert _Watermark(workspace).since(NOW) == int((NOW - timedelta(hours=3)).timestamp())
    alert = intake_alert(workspace)
    assert alert is not None
    assert "Etsy 503" in alert
    assert sync_state(workspace).listing_images == {42: "https://img.example.test/42.jpg"}
    assert capture_alert(workspace) == "The Etsy inbox showed no conversations to the extension."
    assert watching(workspace, now=NOW).conversations == [9002]


def test_fresh_workspace_marks_imported_without_backup_dir_and_reruns_fast(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)

    first = ensure_state_imported(workspace, clock=lambda: NOW)

    assert first.imported is False
    assert first.backup_dir is None
    assert first.files_archived == 0
    assert not workspace.legacy_backup_dir().exists()
    with state_db(workspace).read() as conn:
        row = conn.execute(
            "SELECT value FROM meta WHERE key = ?", (META_LEGACY_IMPORTED,)
        ).fetchone()
    assert row == ("1",)

    def _forbid_scan(_workspace: Workspace) -> None:
        raise AssertionError("fast path must not scan the filesystem")

    monkeypatch.setattr(state_import, "_discover_legacy_files", _forbid_scan)
    second = ensure_state_imported(workspace, clock=lambda: NOW)
    assert second.imported is False
    assert second.backup_dir is None
    assert second.files_archived == 0


def test_populated_legacy_workspace_imports_archives_keeps_binaries_and_reruns_as_noop(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)

    result = ensure_state_imported(workspace, clock=lambda: NOW)

    assert result.imported is True
    assert result.backup_dir == workspace.legacy_backup_dir() / STAMP
    assert result.files_archived == 16

    # 1. Every domain store reads back identically.
    _assert_domain_stores_match(workspace, expected)

    # 2. Binary folders stay in place untouched.
    assert (workspace.order_dir(1001) / layout.ORDER_PHOTO_DIR / "1.jpg").read_bytes() == (
        b"photo-bytes"
    )
    assert (workspace.order_dir(1001) / layout.ORDER_VERSIONS_DIR / "v1.png").read_bytes() == (
        b"v1-bytes"
    )
    assert (
        workspace.batch_template_dir("b-2026-01") / "assets" / "chart.png"
    ).read_bytes() == b"chart-bytes"
    assert workspace.batch_upload_file("b-2026-01", "aa" * 32).read_bytes() == b"upload-bytes"

    # 3. Legacy JSON/JSONL files are archived intact and removed from live .state/.
    assert result.backup_dir is not None
    archived_relatives = sorted(
        p.relative_to(result.backup_dir).as_posix()
        for p in result.backup_dir.rglob("*")
        if p.is_file()
    )
    assert archived_relatives == [
        "backup-rewrites.json",
        "batches/b-2026-01.json",
        "conversations/1001.jsonl",
        "extension-health.json",
        "follow-ups-sync.json",
        "intake-health.json",
        "orders/1001/events.jsonl",
        "orders/1001/order.json",
        "orders/1002/order.json",
        "proposals/take-a-hike.json",
        "push/devices.json",
        "push/notified.json",
        "push/vapid.json",
        "receipts-sync.json",
        "schedule.json",
        "send-watch.json",
    ]
    assert not workspace.order_file(1001).exists()
    assert not workspace.order_events_file(1001).exists()
    assert not workspace.conversation_file(1001).exists()
    assert not workspace.batch_file("b-2026-01").exists()
    assert not workspace.proposal_file("take-a-hike").exists()
    assert not (workspace.push_dir() / KEY_FILE).exists()
    assert not workspace.schedule_file().exists()
    assert not (workspace.state_dir() / "backup-rewrites.json").exists()

    # 4. Re-running is a fast no-op with zero filesystem scans.
    def _forbid_scan(_workspace: Workspace) -> None:
        raise AssertionError("second run must take the fast path")

    monkeypatch.setattr(state_import, "_discover_legacy_files", _forbid_scan)
    second = ensure_state_imported(workspace, clock=lambda: NOW)
    assert second.imported is False
    assert second.backup_dir is None
    assert second.files_archived == 0


def test_market_research_saved_as_files_still_shows_after_the_start(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    taken = MarketSnapshot.of(
        MarketResult(
            queries=("hiking shirt",),
            found=0,
            scored=0,
            listings=(),
            phrases=(),
            relaxed=True,
            empty=True,
        ),
        searched_at=NOW,
    )
    _write_json(workspace.market_snapshot_file("take-a-hike"), taken.model_dump(mode="json"))

    ensure_state_imported(workspace, clock=lambda: NOW)

    assert market_snapshot.load(workspace, "take-a-hike") == taken


def test_mid_transaction_crash_rolls_back_db_leaves_legacy_files_and_retries_cleanly(
    workspace_root: Path,
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)

    # Inject a deterministic mid-transaction SQLite failure after orders, conversations,
    # batches, proposals, push_keys and push_devices have been inserted inside BEGIN IMMEDIATE.
    with state_db(workspace).write() as conn:
        conn.execute(
            "CREATE TRIGGER fail_mid_import BEFORE INSERT ON push_notified "
            "BEGIN SELECT RAISE(ABORT, 'simulated mid-import crash'); END"
        )

    with pytest.raises(sqlite3.IntegrityError, match="simulated mid-import crash"):
        ensure_state_imported(workspace, clock=lambda: NOW)

    # Everything rolled back: zero rows committed, meta unset, zero legacy files moved.
    assert OrderStore(workspace).receipts() == []
    assert ConversationStore(workspace).size(1001) == 0
    assert BatchStore(workspace).all() == []
    assert ProposalStore(workspace).load("take-a-hike") is None
    assert DeviceStore(workspace).all() == []
    assert not workspace.legacy_backup_dir().exists()
    assert workspace.order_file(1001).is_file()
    assert workspace.schedule_file().is_file()
    with state_db(workspace).read() as conn:
        assert (
            conn.execute("SELECT value FROM meta WHERE key = ?", (META_LEGACY_IMPORTED,)).fetchone()
            is None
        )

    # Drop the failure trigger and retry cleanly.
    with state_db(workspace).write() as conn:
        conn.execute("DROP TRIGGER fail_mid_import")

    retried = ensure_state_imported(workspace, clock=lambda: NOW)
    assert retried.imported is True
    assert retried.files_archived == 16
    _assert_domain_stores_match(workspace, expected)


def _meta(workspace: Workspace) -> dict[str, str]:
    with state_db(workspace).read() as conn:
        return dict(conn.execute("SELECT key, value FROM meta").fetchall())


def _counts(workspace: Workspace) -> dict[str, int]:
    tables = (
        "orders",
        "order_events",
        "conversations",
        "batches",
        "batch_rows",
        "proposals",
        "push_keys",
        "push_devices",
        "push_notified",
        "kv_state",
    )
    with state_db(workspace).read() as conn:
        return {t: conn.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in tables}


ALL_ROWS = {
    "orders": 2,
    "order_events": 2,
    "conversations": 5,
    "batches": 1,
    "batch_rows": 2,
    "proposals": 1,
    "push_keys": 1,
    "push_devices": 2,
    "push_notified": 1,
    "kv_state": 6,
}
"""What :func:`_populate_legacy_workspace` writes, counted by hand."""


def test_row_counts_match_the_legacy_record_counts(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    _populate_legacy_workspace(workspace)

    ensure_state_imported(workspace, clock=lambda: NOW)

    assert _counts(workspace) == ALL_ROWS


def test_malformed_files_stay_in_place_and_every_start_reports_them(
    workspace_root: Path, caplog: pytest.LogCaptureFixture
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)
    _write_json(workspace.order_file(2001), {"schema": 999, "receipt": 2001})
    _write_jsonl(workspace.order_events_file(2001), [b'{"bad":"event"}'])
    _write_json(
        workspace.order_file(2002), expected.regular_order.model_dump(mode="json", by_alias=True)
    )
    _write_jsonl(workspace.order_events_file(2003), [b"{}"])
    half = workspace.order_file(2004)
    half.parent.mkdir(parents=True)
    half.write_bytes(b'{"schema": 1, "receipt": 20')
    _write_jsonl(workspace.conversation_file(2001), [b"not-valid-json"])
    _write_json(workspace.batch_file("bad-batch"), {"schema": 999})
    _write_json(
        workspace.batch_file("b-copy"), expected.batch.model_dump(mode="json", by_alias=True)
    )
    _write_json(workspace.proposal_file("bad-prop"), {"schema": 999})
    _write_json(
        workspace.proposal_file("other"), expected.proposal.model_dump(mode="json", by_alias=True)
    )
    _write_json(workspace.push_dir() / KEY_FILE, {"private_key": ""})
    _write_json(workspace.push_dir() / DEVICES_FILE, {"not": "a list"})
    _write_json(workspace.push_dir() / NOTIFIED_FILE, {"orders": "bad"})
    _write_json(workspace.schedule_file(), [1, 2, 3])
    workspace.receipts_file().write_text("{corrupt", encoding="utf-8")
    before = {p: p.read_bytes() for p in workspace.state_dir().rglob("*.json*") if p.is_file()}

    result = ensure_state_imported(workspace, clock=lambda: NOW)

    bad = {
        "orders/2001/order.json",
        "orders/2001/events.jsonl",
        "orders/2002/order.json",
        "orders/2003/events.jsonl",
        "orders/2004/order.json",
        "conversations/2001.jsonl",
        "batches/bad-batch.json",
        "batches/b-copy.json",
        "proposals/bad-prop.json",
        "proposals/other.json",
        "push/vapid.json",
        "push/devices.json",
        "push/notified.json",
        "schedule.json",
        "receipts-sync.json",
    }
    assert result.imported is True
    assert set(result.kept) == bad
    assert result.backup_dir is not None
    # Every legacy file is byte for byte where it was, or in the archive once imported.
    for path, data in before.items():
        relative = path.relative_to(workspace.state_dir())
        folder = workspace.state_dir() if relative.as_posix() in bad else result.backup_dir
        assert (folder / relative).read_bytes() == data
    # The good records beside them all came through.
    assert OrderStore(workspace).receipts() == [1001, 1002]
    assert list(ConversationStore(workspace).load(1001).entries) == expected.conversation
    assert BatchStore(workspace).load("b-2026-01") == expected.batch

    caplog.clear()
    again = ensure_state_imported(workspace, clock=lambda: NOW)
    assert again.imported is False
    assert set(again.kept) == bad
    assert all(relative in caplog.text for relative in bad)


def test_a_bad_line_mid_file_imports_the_rest_and_keeps_the_file(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)
    entries = [ENTRY.dump_json(entry, by_alias=True) for entry in expected.conversation]
    _write_jsonl(workspace.conversation_file(1001), [entries[0], b"{damaged", *entries[1:]])

    result = ensure_state_imported(workspace, clock=lambda: NOW)

    assert list(ConversationStore(workspace).load(1001).entries) == expected.conversation
    assert result.kept == ("conversations/1001.jsonl",)
    assert b"{damaged" in workspace.conversation_file(1001).read_bytes()


@pytest.mark.parametrize("locked", ["file", "folder"])
def test_a_file_or_folder_that_cannot_be_read_aborts_and_the_next_start_imports_it(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch, locked: str
) -> None:
    """Skipping either would mark its records imported and lose them."""
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)
    target = workspace.order_file(1001) if locked == "file" else workspace.orders_dir()
    method = "read_bytes" if locked == "file" else "iterdir"
    real = getattr(Path, method)

    def _refuse(path: Path) -> object:
        if path == target:
            raise PermissionError(13, "in use", str(path))
        return real(path)

    with monkeypatch.context() as patched:
        patched.setattr(atomic, "REPLACE_BACKOFF_SECONDS", 0)
        patched.setattr(Path, method, _refuse)
        with pytest.raises(PermissionError):
            ensure_state_imported(workspace, clock=lambda: NOW)

    assert META_LEGACY_IMPORTED not in _meta(workspace)
    assert not workspace.legacy_backup_dir().exists()
    assert set(_counts(workspace).values()) == {0}

    assert ensure_state_imported(workspace, clock=lambda: NOW).files_archived == 16
    _assert_domain_stores_match(workspace, expected)


def test_rows_already_in_state_db_win_and_their_legacy_files_are_kept(
    workspace_root: Path,
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)
    newer = expected.regular_order.model_copy(update={"receipt": 1001})
    OrderStore(workspace).save(newer)
    ConversationStore(workspace).append(1001, expected.conversation[0])
    BatchStore(workspace).save(expected.batch.model_copy(update={"label": "Newer"}))

    result = ensure_state_imported(workspace, clock=lambda: NOW)

    assert set(result.kept) == {
        "orders/1001/order.json",
        "orders/1001/events.jsonl",
        "conversations/1001.jsonl",
        "batches/b-2026-01.json",
    }
    assert OrderStore(workspace).load(1001) == newer
    assert ConversationStore(workspace).size(1001) == 1
    batch = BatchStore(workspace).load("b-2026-01")
    assert batch is not None
    assert batch.label == "Newer"


def test_a_crash_during_archiving_is_finished_by_the_next_start(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)
    real = state_import._archive
    moved: list[Path] = []

    def _die_after_five(source: Path, destination: Path) -> bool:
        if len(moved) == 5:
            raise KeyboardInterrupt
        moved.append(source)
        return real(source, destination)

    with monkeypatch.context() as patched:
        patched.setattr(state_import, "_archive", _die_after_five)
        with pytest.raises(KeyboardInterrupt):
            ensure_state_imported(workspace, clock=lambda: NOW)
    close_workspace_dbs(workspace.root)
    assert _counts(workspace) == ALL_ROWS
    # An order (and its first event) saved before the restart: finishing the archive must not
    # touch rows.
    OrderStore(workspace).save(expected.regular_order.model_copy(update={"receipt": 3001}))

    restarted = ensure_state_imported(workspace, clock=lambda: NOW + timedelta(hours=1))

    assert restarted.imported is False
    assert restarted.backup_dir == workspace.legacy_backup_dir() / STAMP
    assert restarted.files_archived == 11
    assert [p.name for p in workspace.legacy_backup_dir().iterdir()] == [STAMP]
    assert len([p for p in restarted.backup_dir.rglob("*") if p.is_file()]) == 16
    assert not workspace.order_file(1001).exists()
    assert META_ARCHIVE_PENDING not in _meta(workspace)
    assert _counts(workspace) == ALL_ROWS | {"orders": 3, "order_events": 3}


def test_a_file_that_will_not_move_is_archived_by_a_later_start(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)
    real = state_import._archive

    def _one_in_use(source: Path, destination: Path) -> bool:
        if source == workspace.schedule_file():
            raise PermissionError(13, "in use", str(source))
        return real(source, destination)

    with monkeypatch.context() as patched:
        patched.setattr(state_import, "_archive", _one_in_use)
        first = ensure_state_imported(workspace, clock=lambda: NOW)
    assert (first.imported, first.files_archived) == (True, 15)
    _assert_domain_stores_match(workspace, expected)
    assert workspace.schedule_file().is_file()

    assert ensure_state_imported(workspace, clock=lambda: NOW).files_archived == 1
    assert not workspace.schedule_file().exists()


_START = """
import sys, time
from pathlib import Path
from etsy_listings.core.application.state_import import ensure_state_imported
from etsy_listings.core.workspace.workspace import Workspace
workspace = Workspace.discover(root_override=Path(sys.argv[1]))
print("ready", flush=True)
sys.stdin.readline()
result = ensure_state_imported(workspace)
print(result.imported, flush=True)
"""


def test_processes_starting_at_once_import_exactly_once(workspace_root: Path) -> None:
    """The server and CLI runs: real processes released together on one legacy workspace."""
    workspace = Workspace.discover(root_override=workspace_root)
    expected = _populate_legacy_workspace(workspace)
    starts = [
        subprocess.Popen(
            [sys.executable, "-c", _START, str(workspace_root)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        for _ in range(3)
    ]
    for start in starts:
        assert start.stdout is not None
        assert start.stdout.readline().strip() == "ready"
    for start in starts:
        assert start.stdin is not None
        start.stdin.write("\n")
        start.stdin.flush()
    ended = [start.communicate(timeout=60) for start in starts]

    assert [start.returncode for start in starts] == [0, 0, 0], ended
    assert sorted(out.strip() for out, _ in ended) == ["False", "False", "True"]
    assert _counts(workspace) == ALL_ROWS
    _assert_domain_stores_match(workspace, expected)
    archives = list(workspace.legacy_backup_dir().iterdir())
    assert len(archives) == 1
    assert len([p for p in archives[0].rglob("*") if p.is_file()]) == 16
    assert META_ARCHIVE_PENDING not in _meta(workspace)


def test_a_start_outwaits_another_process_holding_the_database(
    workspace_root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An import longer than SQLite's busy timeout must not fail the second process's start."""
    workspace = Workspace.discover(root_override=workspace_root)
    _populate_legacy_workspace(workspace)
    with state_db(workspace).read() as conn:
        conn.execute("PRAGMA busy_timeout = 10")
    other = sqlite3.connect(
        workspace.state_db_file(), isolation_level=None, check_same_thread=False
    )
    other.execute("BEGIN IMMEDIATE")
    with monkeypatch.context() as patched:
        patched.setattr(state_import, "BUSY_WAIT_SECONDS", 0)
        with pytest.raises(sqlite3.OperationalError, match="locked"):
            ensure_state_imported(workspace, clock=lambda: NOW)
    release = threading.Timer(0.5, other.rollback)
    release.start()

    assert ensure_state_imported(workspace, clock=lambda: NOW).files_archived == 16

    release.join()
    other.close()


def test_a_backup_from_before_state_db_imports_after_its_restore(
    workspace_root: Path, tmp_path: Path
) -> None:
    """Its snapshot holds the JSON files and neither ``state.db`` nor ``state.snapshot.db``."""
    workspace = configure_backups(
        workspace_root, tmp_path / "backups", restic_binary=tmp_path / "restic"
    )
    expected = _populate_legacy_workspace(workspace)
    assert not workspace.state_db_file().exists()
    old_backup = tmp_path / "old-backup"
    shutil.copytree(workspace.root, old_backup)
    home = tmp_path / "home"
    restic = InMemoryRestic(lambda: NOW)
    BackupRunner(
        workspace, ResticBinaries(home=home), home=home, restic=restic, now=lambda: NOW
    ).run()
    restic.on_restore = lambda target: shutil.copytree(old_backup, target, dirs_exist_ok=True)
    target = tmp_path / "restored"
    prepare_restore(
        workspace, "latest", target, binaries=ResticBinaries(home=home), restic=restic
    ).run()
    restored = Workspace.discover(root_override=target)
    assert not restored.state_db_file().exists()

    assert ensure_state_imported(restored, clock=lambda: NOW).files_archived == 16

    assert _counts(restored) == ALL_ROWS
    _assert_domain_stores_match(restored, expected)


def test_imported_workspace_round_trips_through_backup_and_restore_promotion(
    workspace_root: Path, tmp_path: Path
) -> None:
    workspace = configure_backups(
        workspace_root, tmp_path / "backups", restic_binary=tmp_path / "restic"
    )
    expected = _populate_legacy_workspace(workspace)
    assert ensure_state_imported(workspace, clock=lambda: NOW).imported is True

    home = tmp_path / "home"
    captured_snapshot = tmp_path / "captured.snapshot.db"
    restic = InMemoryRestic(lambda: NOW)

    def _capture_snapshot(op: str) -> None:
        if op == "back_up":
            assert workspace.state_snapshot_file().is_file()
            shutil.copy2(workspace.state_snapshot_file(), captured_snapshot)

    restic.on_start = _capture_snapshot
    record = BackupRunner(
        workspace, ResticBinaries(home=home), home=home, restic=restic, now=lambda: NOW
    ).run()
    assert record.outcome == "succeeded", record.message
    assert captured_snapshot.is_file()

    # Restore via PreparedRestore (promotes state.snapshot.db -> state.db automatically).
    def _restore_snapshot(target: Path) -> None:
        target.mkdir(parents=True, exist_ok=True)
        shutil.copy2(workspace.root / layout.SHOP_FILE, target / layout.SHOP_FILE)
        snap_dest = target / layout.STATE_DIR / layout.STATE_SNAPSHOT_FILE
        snap_dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(captured_snapshot, snap_dest)

    restic.on_restore = _restore_snapshot
    restored_root = tmp_path / "restored-in-app"
    prepare_restore(
        workspace, "latest", restored_root, binaries=ResticBinaries(home=home), restic=restic
    ).run()

    assert (restored_root / layout.STATE_DIR / layout.STATE_DB_FILE).is_file()
    assert not (restored_root / layout.STATE_DIR / layout.STATE_SNAPSHOT_FILE).exists()
    restored_ws = Workspace.discover(root_override=restored_root)
    _assert_domain_stores_match(restored_ws, expected)
    assert ensure_state_imported(restored_ws, clock=lambda: NOW).imported is False

    # Manual restic restore: only state.snapshot.db exists -> promoted on state_db open.
    manual_root = tmp_path / "restored-manual"
    manual_root.mkdir()
    shutil.copy2(workspace.root / layout.SHOP_FILE, manual_root / layout.SHOP_FILE)
    manual_snap = manual_root / layout.STATE_DIR / layout.STATE_SNAPSHOT_FILE
    manual_snap.parent.mkdir(parents=True, exist_ok=True)
    backup_sqlite(workspace.state_db_file(), manual_snap)

    manual_ws = Workspace.discover(root_override=manual_root)
    _assert_domain_stores_match(manual_ws, expected)
    assert manual_ws.state_db_file().is_file()
    assert not manual_snap.exists()
    assert ensure_state_imported(manual_ws, clock=lambda: NOW).imported is False
