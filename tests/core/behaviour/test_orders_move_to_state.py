"""``etsy-listings migrate orders`` also moves a workspace's ``orders/`` and ``conversations/``
under ``.state/``, beside the app's other records (ADR-0070, amended 2026-12-08), and the app
refuses to start until it has."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from etsy_listings.core.application import conversation_migration
from etsy_listings.core.application.order_migration import (
    ConversationsFirstError,
    UnmigratedOrdersError,
    migrate,
    refuse_unmigrated,
)
from etsy_listings.core.application.records_move import RecordsClashError
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import old_records as old

CUSTOM = 4270000002
REGULAR = 4270000001
AT = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)
NOW = datetime(2026, 12, 8, 12, 0, 5, tzinfo=UTC)
PROOF = b"\x89PNG proof the buyer saw"
CONVERSATION = (
    b'{"schema":1,"id":"c1","at":"2026-11-20T09:00:00Z","recorded_at":"2026-11-20T09:00:00Z",'
    b'"type":"message","message_id":"m1","sender":"buyer","text":"Hi!"}\n'
)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


def _json(path: Path, raw: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(json.dumps(raw).encode() + b"\n")


def _before_the_move(workspace: Workspace) -> None:
    """A custom order with a proof and a conversation at the workspace's top level, and a
    regular order's follow-up, as the app kept them before 2026-12-08."""
    root = workspace.root
    _json(root / f"orders/{CUSTOM}/order.json", old.custom_order(CUSTOM, AT, status="proof_sent"))
    proof = root / f"orders/{CUSTOM}/proofs/1/design.png"
    proof.parent.mkdir(parents=True)
    proof.write_bytes(PROOF)
    (root / "conversations").mkdir()
    (root / f"conversations/{CUSTOM}.jsonl").write_bytes(CONVERSATION)
    old.write_follow_up(workspace, old.follow_up_v2(REGULAR, AT))


def _tree(root: Path) -> dict[str, bytes]:
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file()}


def test_one_run_moves_orders_and_conversations_under_state(workspace: Workspace) -> None:
    _before_the_move(workspace)
    root = workspace.root

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert workspace.orders_dir() == root / ".state/orders"
    assert workspace.conversations_dir() == root / ".state/conversations"
    assert not (root / "orders").exists()
    assert not (root / "conversations").exists()
    assert not (root / "follow-ups").exists()
    assert (root / f".state/orders/{CUSTOM}/proofs/1/design.png").read_bytes() == PROOF
    assert (root / f".state/conversations/{CUSTOM}.jsonl").read_bytes() == CONVERSATION
    assert json.loads(workspace.order_file(CUSTOM).read_bytes())["custom"]["status"] == "proof_sent"
    assert workspace.order_file(REGULAR).is_file()
    assert summary.moved == [
        (f"conversations/{CUSTOM}.jsonl", f".state/conversations/{CUSTOM}.jsonl"),
        (f"orders/{CUSTOM}", f".state/orders/{CUSTOM}"),
    ]
    assert summary.receipts == [REGULAR, CUSTOM]
    assert summary.changed == [f".state/orders/{CUSTOM}/order.json"]
    assert summary.created == [f".state/orders/{REGULAR}/order.json"]


def test_the_run_records_its_moves_and_copies_what_it_rewrites(workspace: Workspace) -> None:
    _before_the_move(workspace)
    old_order = (workspace.root / f"orders/{CUSTOM}/order.json").read_bytes()

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert summary.backup == workspace.migrations_dir() / "orders-20261208T120005Z"
    moves = json.loads((summary.backup / "moves.json").read_bytes())
    assert moves == [
        {"from": f"conversations/{CUSTOM}.jsonl", "to": f".state/conversations/{CUSTOM}.jsonl"},
        {"from": f"orders/{CUSTOM}", "to": f".state/orders/{CUSTOM}"},
    ]
    # Named as before the move, so retention finds the copy whichever side of it it was made.
    assert (summary.backup / f"orders/{CUSTOM}/order.json").read_bytes() == old_order
    assert (summary.backup / f"follow-ups/{REGULAR}.json").is_file()
    assert not (summary.backup / f"orders/{CUSTOM}/proofs").exists()


def test_a_second_run_changes_nothing(workspace: Workspace) -> None:
    _before_the_move(workspace)
    migrate(workspace, dry_run=False, now=NOW)
    before = _tree(workspace.root)

    again = migrate(workspace, dry_run=False, now=NOW)

    assert (again.moved, again.receipts, again.backup) == ([], [], None)
    assert _tree(workspace.root) == before


def test_a_dry_run_lists_the_moves_and_writes_nothing(workspace: Workspace) -> None:
    _before_the_move(workspace)
    before = _tree(workspace.root)

    summary = migrate(workspace, dry_run=True, now=NOW)

    assert _tree(workspace.root) == before
    assert summary.moved == [
        (f"conversations/{CUSTOM}.jsonl", f".state/conversations/{CUSTOM}.jsonl"),
        (f"orders/{CUSTOM}", f".state/orders/{CUSTOM}"),
    ]
    assert summary.receipts == [REGULAR, CUSTOM]
    assert summary.changed == [f".state/orders/{CUSTOM}/order.json"]
    assert summary.created == [f".state/orders/{REGULAR}/order.json"]
    assert summary.backup is None


def test_the_app_refuses_until_the_move_is_done(workspace: Workspace) -> None:
    root = workspace.root
    _json(root / f"orders/{REGULAR}/order.json", {"schema": 2, "receipt": REGULAR})

    with pytest.raises(UnmigratedOrdersError, match="etsy-listings migrate orders"):
        refuse_unmigrated(workspace)
    migrate(workspace, dry_run=False, now=NOW)
    refuse_unmigrated(workspace)


def test_a_conversations_folder_alone_is_refused_and_moved(workspace: Workspace) -> None:
    (workspace.root / "conversations").mkdir()
    (workspace.root / f"conversations/{CUSTOM}.jsonl").write_bytes(CONVERSATION)

    with pytest.raises(UnmigratedOrdersError):
        refuse_unmigrated(workspace)
    migrate(workspace, dry_run=False, now=NOW)

    assert workspace.conversation_file(CUSTOM).read_bytes() == CONVERSATION
    refuse_unmigrated(workspace)


def test_a_move_cut_short_merges_into_what_is_already_under_state(workspace: Workspace) -> None:
    _before_the_move(workspace)
    root = workspace.root
    # The first run moved the conversation and half the order's files, then stopped.
    target = root / ".state/conversations"
    target.mkdir(parents=True)
    (root / f"conversations/{CUSTOM}.jsonl").rename(target / f"{CUSTOM}.jsonl")
    moved = root / f".state/orders/{CUSTOM}/proofs/1/design.png"
    moved.parent.mkdir(parents=True)
    (root / f"orders/{CUSTOM}/proofs/1/design.png").rename(moved)

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert not (root / "orders").exists()
    assert not (root / "conversations").exists()
    assert moved.read_bytes() == PROOF
    assert workspace.conversation_file(CUSTOM).read_bytes() == CONVERSATION
    assert summary.moved == [(f"orders/{CUSTOM}/order.json", f".state/orders/{CUSTOM}/order.json")]


def test_the_same_file_on_both_sides_is_kept_once(workspace: Workspace) -> None:
    _before_the_move(workspace)
    root = workspace.root
    copy = root / f".state/conversations/{CUSTOM}.jsonl"
    copy.parent.mkdir(parents=True)
    copy.write_bytes(CONVERSATION)

    migrate(workspace, dry_run=False, now=NOW)

    assert not (root / "conversations").exists()
    assert copy.read_bytes() == CONVERSATION


def test_a_real_clash_is_refused_and_nothing_moves(workspace: Workspace) -> None:
    _before_the_move(workspace)
    root = workspace.root
    other = root / f".state/conversations/{CUSTOM}.jsonl"
    other.parent.mkdir(parents=True)
    other.write_bytes(CONVERSATION.replace(b"Hi!", b"Hello?"))
    before = _tree(root)

    with pytest.raises(RecordsClashError, match=f"conversations/{CUSTOM}.jsonl"):
        migrate(workspace, dry_run=False, now=NOW)
    with pytest.raises(RecordsClashError):
        migrate(workspace, dry_run=True, now=NOW)

    assert _tree(root) == before


def test_conversations_first_then_orders_on_a_workspace_that_needs_both(
    workspace: Workspace,
) -> None:
    _before_the_move(workspace)
    root = workspace.root
    old_line = old.line("e1", AT, "buyer_message", message_id="m2", text="Can it be blue?")
    (root / f"orders/{CUSTOM}/events.jsonl").write_bytes(json.dumps(old_line).encode() + b"\n")
    before = _tree(root)

    with pytest.raises(ConversationsFirstError):
        migrate(workspace, dry_run=False, now=NOW)
    assert _tree(root) == before
    with pytest.raises(conversation_migration.UnmigratedWorkspaceError):
        conversation_migration.refuse_unmigrated(workspace)

    talked = conversation_migration.migrate(workspace, dry_run=False, now=NOW)
    assert talked.receipts == [CUSTOM]
    assert talked.changed[0] == f"conversations/{CUSTOM}.jsonl"
    assert b"Can it be blue?" in (root / f"conversations/{CUSTOM}.jsonl").read_bytes()
    conversation_migration.refuse_unmigrated(workspace)

    migrate(workspace, dry_run=False, now=NOW)

    assert b"Can it be blue?" in workspace.conversation_file(CUSTOM).read_bytes()
    assert not (root / "orders").exists()
    refuse_unmigrated(workspace)
