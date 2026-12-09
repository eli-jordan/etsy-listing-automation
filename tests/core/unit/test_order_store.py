"""`OrderStore`: every receipt's order as a workspace record (ADR-0063, ADR-0070; technical
design, *Orders › Where they live* and *Model*).

Each order is ``orders/<receipt>/`` with ``order.json`` (the snapshot, written
atomically under a per-order lock) and ``events.jsonl`` (append-only, read
back even when the last line was torn by a crash mid-write). A custom order's design state is
the snapshot's ``custom`` part; the follow-up's state is its ``follow_up`` part.
"""

from __future__ import annotations

import json
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.retired_layout import OLD_FOLLOW_UPS_DIR
from etsy_listings.core.follow_ups.model import FollowUp, Item, SentOrSkipped
from etsy_listings.core.orders import (
    CustomPart,
    Event,
    OrderNotFoundError,
    OrderStore,
    ReceiptFields,
    StatusWriteError,
    Variant,
    new_event,
)
from etsy_listings.core.orders.runs import load_run, new_run, run_dir
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.follow_ups import FollowUps

ORDERED = datetime(2026, 12, 1, 14, 12, tzinfo=UTC)
RECEIPT = 4271093384


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    return OrderStore(workspace)


def _order(receipt: int = RECEIPT) -> CustomPart:
    return CustomPart(
        receipt=receipt,
        listing="western-pet-portrait-tee",
        variant=Variant(colour="Ivory", size="L"),
        answers={"photo": "photo/1.jpg", "name": ""},
    )


def _placed(store: OrderStore, receipt: int = RECEIPT) -> CustomPart:
    order = _order(receipt)
    fields = ReceiptFields(receipt=receipt, ordered_at=ORDERED, buyer_first_name="Hannah")
    status = new_event("status", ORDERED, to="paid", trigger="intake")
    created = store.create_custom(order, status, fields=fields)
    assert created
    return order


def test_an_order_lives_in_its_own_folder_under_state_orders(workspace: Workspace) -> None:
    assert workspace.orders_dir() == workspace.root / ".state" / "orders"
    assert workspace.order_dir(RECEIPT) == workspace.root / ".state" / "orders" / "4271093384"
    assert workspace.conversation_file(RECEIPT) == (
        workspace.root / ".state" / "conversations" / "4271093384.jsonl"
    )


def test_a_created_order_loads_back_with_its_schema_version(
    store: OrderStore, workspace: Workspace
) -> None:
    order = _placed(store)

    assert store.load_custom(RECEIPT) == order
    written = json.loads((workspace.order_dir(RECEIPT) / "order.json").read_text("utf-8"))
    assert written["schema"] == 2
    assert written["receipt"] == RECEIPT
    assert written["custom"]["status"] == "paid"
    assert "receipt" not in written["custom"]


def test_creating_an_order_that_exists_changes_nothing(store: OrderStore) -> None:
    _placed(store)
    again = _order().model_copy(update={"listing": "someone-elses-tee"})
    elsewhere = ReceiptFields(receipt=RECEIPT, ordered_at=ORDERED, buyer_first_name="Someone")
    status = new_event("status", ORDERED, to="paid", trigger="intake")

    assert not store.create_custom(again, status, fields=elsewhere)
    assert store.require_custom(RECEIPT).listing == "western-pet-portrait-tee"
    assert store.require(RECEIPT).buyer_first_name == "Hannah"
    assert len(store.events(RECEIPT)) == 1


def test_an_order_is_created_only_with_its_status_event(store: OrderStore) -> None:
    with pytest.raises(StatusWriteError):
        store.create_custom(_order(), new_event("app", ORDERED, title="Order placed"))
    assert store.load_custom(RECEIPT) is None


def test_a_missing_order_or_another_schema_does_not_load(
    store: OrderStore, workspace: Workspace
) -> None:
    assert store.load_custom(RECEIPT) is None
    with pytest.raises(OrderNotFoundError):
        store.require_custom(RECEIPT)

    _placed(store)
    file = workspace.order_dir(RECEIPT) / "order.json"
    file.write_bytes(file.read_bytes().replace(b'"schema": 2', b'"schema": 99'))
    assert store.load_custom(RECEIPT) is None


def test_receipts_lists_every_order_folder(store: OrderStore) -> None:
    _placed(store, 4271093384)
    _placed(store, 4269902218)

    assert store.receipts() == [4269902218, 4271093384]
    assert [order.receipt for order in store.all_custom()] == [4269902218, 4271093384]


def test_events_come_back_in_the_order_they_were_appended(store: OrderStore) -> None:
    _placed(store)
    later = new_event("app", ORDERED + timedelta(minutes=1), title="Photo checked")
    store.append(RECEIPT, later)

    events = store.events(RECEIPT)
    assert [event.kind for event in events] == ["status", "app"]
    assert events[1] == later


def test_concurrent_appends_under_the_lock_keep_every_event(store: OrderStore) -> None:
    _placed(store)
    threads_count, each = 8, 25
    start = threading.Barrier(threads_count)

    def append_many(thread: int) -> None:
        start.wait()
        for n in range(each):
            store.append(RECEIPT, new_event("app", ORDERED, title=f"{thread}-{n}"))

    threads = [threading.Thread(target=append_many, args=(t,)) for t in range(threads_count)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    titles = [str(event.payload["title"]) for event in store.events(RECEIPT) if event.kind == "app"]
    assert sorted(titles) == sorted(f"{t}-{n}" for t in range(threads_count) for n in range(each))


def test_a_torn_last_line_is_skipped_and_the_next_append_replaces_it(
    store: OrderStore, workspace: Workspace
) -> None:
    _placed(store)
    events_file = workspace.order_dir(RECEIPT) / "events.jsonl"
    with events_file.open("ab") as stream:
        stream.write(b'{"id": "torn", "at": "2026-12-01T14:13:00Z", "kind": "ap')

    assert [event.kind for event in store.events(RECEIPT)] == ["status"]

    store.append(RECEIPT, new_event("app", ORDERED, title="Photo checked"))
    assert [event.kind for event in store.events(RECEIPT)] == ["status", "app"]
    assert b"torn" not in events_file.read_bytes()
    assert events_file.read_bytes().endswith(b"\n")


def test_an_update_writes_the_snapshot_but_never_the_status(store: OrderStore) -> None:
    _placed(store)

    updated = store.update_custom(
        RECEIPT, lambda order: order.model_copy(update={"current_version": "a"})
    )
    assert updated.current_version == "a"
    assert store.require_custom(RECEIPT).current_version == "a"

    with pytest.raises(StatusWriteError):
        store.update_custom(RECEIPT, lambda order: order.model_copy(update={"status": "shipped"}))
    assert store.require_custom(RECEIPT).status == "paid"


def test_an_event_round_trips_through_json() -> None:
    event = new_event("warning", ORDERED, title="Etsy refused tracking", detail="Try again.")

    assert Event.model_validate_json(event.model_dump_json()) == event
    assert event.id


def test_a_folder_a_crash_left_without_its_snapshot_is_created_again(
    store: OrderStore, workspace: Workspace
) -> None:
    (workspace.order_dir(RECEIPT) / "photo").mkdir(parents=True)

    assert store.create_custom(_order(), new_event("status", ORDERED, to="paid", trigger="intake"))
    assert store.require_custom(RECEIPT).status == "paid"


def test_a_run_id_is_never_reused_when_an_earlier_record_is_unreadable(store: OrderStore) -> None:
    _placed(store)
    first = new_run(store.workspace, RECEIPT, job="generate", notes="", at=ORDERED)
    second = new_run(store.workspace, RECEIPT, job="edit", notes="", at=ORDERED)
    (run_dir(store.workspace, first) / "run.json").write_bytes(b"{torn")

    third = new_run(store.workspace, RECEIPT, job="edit", notes="", at=ORDERED)

    assert third.id == f"{RECEIPT}-3"
    assert load_run(store.workspace, second.id).job == "edit"


def test_an_unreadable_order_is_logged_not_silently_dropped(
    store: OrderStore, workspace: Workspace, caplog: pytest.LogCaptureFixture
) -> None:
    _placed(store)
    workspace.order_file(RECEIPT).write_bytes(b"{torn")

    assert store.load_custom(RECEIPT) is None
    assert str(RECEIPT) in caplog.text


def _follow_up(receipt: int = RECEIPT) -> FollowUp:
    return FollowUp(
        receipt=receipt,
        ordered_at=ORDERED,
        buyer_first_name="Hannah",
        items=[Item(transaction_id=1, title="Western pet portrait tee")],
        shipped_at=ORDERED + timedelta(days=2),
    )


def test_a_regular_order_is_an_order_with_no_custom_part(
    store: OrderStore, workspace: Workspace
) -> None:
    FollowUps(workspace).save(_follow_up(4269902218))
    _placed(store, RECEIPT)

    written = json.loads(workspace.order_file(4269902218).read_bytes())
    assert written["schema"] == 2
    assert written["custom"] is None
    assert written["shipped_at"] is not None
    assert not (workspace.root / OLD_FOLLOW_UPS_DIR).exists()
    assert store.load_custom(4269902218) is None
    assert [order.receipt for order in store.all_custom()] == [RECEIPT]
    assert [order.receipt for order in store.all()] == [4269902218, RECEIPT]


def test_a_custom_order_and_its_follow_up_share_one_snapshot(
    store: OrderStore, workspace: Workspace
) -> None:
    follow_ups = FollowUps(workspace)
    follow_ups.save(_follow_up())
    _placed(store)
    follow_ups.update(RECEIPT, lambda f: f.with_message("shipped", SentOrSkipped(sent_at=ORDERED)))
    store.update_custom(RECEIPT, lambda order: order.model_copy(update={"current_version": "a"}))

    order = store.require(RECEIPT)
    assert order.custom is not None
    assert order.custom.current_version == "a"
    assert order.follow_up is not None
    assert order.follow_up.messages["shipped"].sent_at == ORDERED
    assert order.items[0].title == "Western pet portrait tee"
    assert follow_ups.require(RECEIPT).message("shipped").sent_at == ORDERED


def test_every_order_reads_with_its_follow_up_part(store: OrderStore, workspace: Workspace) -> None:
    """ADR-0070, *One intake*: no order is without its follow-up part, empty until it has
    something to say."""
    _placed(store)

    found = FollowUps(workspace).require(RECEIPT)
    assert (found.messages, found.replies, found.review) == ({}, [], None)
    order = store.require(RECEIPT)
    assert (ORDERED, order.buyer_first_name) == (ORDERED, "Hannah")
