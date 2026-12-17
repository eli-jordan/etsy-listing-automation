"""`OrderStore`: every receipt's order in ``.state/state.db`` (ADR-0063, ADR-0070, ADR-0076).

Each order's snapshot lives in the ``orders`` table and its append-only log in ``order_events``
with monotonic 1-based ``seq`` assigned inside ``BEGIN IMMEDIATE``. Binary attachment folders
remain under ``.state/orders/<receipt>/``. A custom order's design state is the snapshot's
``custom`` part; the follow-up's state is its ``follow_up`` part.
"""

from __future__ import annotations

import json
import threading
from datetime import UTC, datetime, timedelta

import pytest

from etsy_listings.core.application.orders.retention import OLD_FOLLOW_UPS_DIR
from etsy_listings.core.follow_ups.model import FollowUp, Item, SentOrSkipped
from etsy_listings.core.orders import (
    CustomPart,
    Event,
    Order,
    OrderNotFoundError,
    OrderStore,
    ReceiptFields,
    StatusWriteError,
    UnreadableOrderError,
    Variant,
    new_event,
)
from etsy_listings.core.orders.runs import load_run, run_dir
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.follow_ups import FollowUps
from tests.support.orders import order_run

ORDERED = datetime(2026, 12, 1, 14, 12, tzinfo=UTC)
RECEIPT = 4271093384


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
    assert not workspace.order_file(RECEIPT).exists()
    assert not workspace.order_events_file(RECEIPT).exists()
    with state_db(workspace).read() as conn:
        row = conn.execute(
            "SELECT has_custom, payload_json FROM orders WHERE receipt = ?", (RECEIPT,)
        ).fetchone()
    assert row is not None
    assert row[0] == 1
    written = json.loads(row[1])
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
    with state_db(workspace).write() as conn:
        payload = conn.execute(
            "SELECT payload_json FROM orders WHERE receipt = ?", (RECEIPT,)
        ).fetchone()[0]
        rewritten = json.loads(payload)
        rewritten["schema"] = 99
        conn.execute(
            "UPDATE orders SET payload_json = ? WHERE receipt = ?",
            (json.dumps(rewritten), RECEIPT),
        )

    assert store.load_custom(RECEIPT) is None
    with pytest.raises(UnreadableOrderError):
        store.upsert(
            RECEIPT,
            lambda: Order(receipt=RECEIPT, ordered_at=ORDERED),
            lambda order: order,
        )
    with pytest.raises(UnreadableOrderError):
        store.update_custom(RECEIPT, lambda order: order)
    assert not store.create_custom(
        _order(), new_event("status", ORDERED, to="paid", trigger="intake")
    )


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
    sequenced = store.events_after(RECEIPT, 0)
    assert [seq for seq, _ in sequenced] == list(range(1, threads_count * each + 2))


def test_events_after_replays_only_events_past_the_given_seq(
    store: OrderStore, workspace: Workspace
) -> None:
    _placed(store)
    second = new_event("app", ORDERED + timedelta(minutes=1), title="Photo checked")
    third = new_event("app", ORDERED + timedelta(minutes=2), title="Proof built")
    store.append(RECEIPT, second, third)

    assert not workspace.order_events_file(RECEIPT).exists()
    assert [(seq, event.id) for seq, event in store.events_after(RECEIPT, 1)] == [
        (2, second.id),
        (3, third.id),
    ]
    assert store.events_after(RECEIPT, 3) == []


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
    first = order_run(store.workspace, RECEIPT, job="generate", notes="", at=ORDERED)
    second = order_run(store.workspace, RECEIPT, job="edit", notes="", at=ORDERED)
    (run_dir(store.workspace, first) / "run.json").write_bytes(b"{torn")

    third = order_run(store.workspace, RECEIPT, job="edit", notes="", at=ORDERED)

    assert third.id == f"{RECEIPT}-3"
    assert load_run(store.workspace, second.id).job == "edit"


def test_an_unreadable_order_is_logged_not_silently_dropped(
    store: OrderStore, workspace: Workspace, caplog: pytest.LogCaptureFixture
) -> None:
    _placed(store)
    with state_db(workspace).write() as conn:
        conn.execute("UPDATE orders SET payload_json = ? WHERE receipt = ?", ("{torn", RECEIPT))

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

    assert not workspace.order_file(4269902218).exists()
    assert not workspace.order_events_file(4269902218).exists()
    with state_db(workspace).read() as conn:
        row = conn.execute(
            "SELECT has_custom, payload_json FROM orders WHERE receipt = ?", (4269902218,)
        ).fetchone()
    assert row is not None
    assert row[0] == 0
    written = json.loads(row[1])
    assert written["schema"] == 2
    assert written["custom"] is None
    assert written["shipped_at"] is not None
    assert not (workspace.root / OLD_FOLLOW_UPS_DIR).exists()
    assert store.load_custom(4269902218) is None
    assert [order.receipt for order in store.all_custom()] == [RECEIPT]
    assert [order.receipt for order in store.all()] == [4269902218, RECEIPT]


def test_all_custom_queries_has_custom_index_without_scanning_regular_orders(
    store: OrderStore,
    workspace: Workspace,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    FollowUps(workspace).save(_follow_up(4269902218))
    _placed(store, RECEIPT)
    with state_db(workspace).write() as conn:
        # An unreadable regular order proves all_custom never reads or parses has_custom = 0 rows.
        conn.execute(
            "UPDATE orders SET payload_json = ? WHERE receipt = ?",
            ("{corrupt-regular", 4269902218),
        )
        plan = conn.execute(
            "EXPLAIN QUERY PLAN SELECT receipt, payload_json FROM orders "
            "WHERE has_custom = 1 ORDER BY receipt"
        ).fetchall()

    assert any("idx_orders_custom" in str(row) for row in plan)

    validated: list[object] = []
    real_validate = Order.model_validate

    def spy_validate(raw: object) -> Order:
        validated.append(raw)
        return real_validate(raw)

    monkeypatch.setattr(Order, "model_validate", spy_validate)
    custom_orders = store.all_custom()

    assert [order.receipt for order in custom_orders] == [RECEIPT]
    assert len(validated) == 1
    assert caplog.text == ""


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
