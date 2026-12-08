"""The ``retention`` job (customizable designs technical design, *Retention and backups*;
design.md, *Data retention*; ADR-0063; plan PR 20). 90 days after delivery, which covers the
return and case window, a custom order loses the buyer's photo, its versions and its proofs, and
the one-off product Printify made for its order, and the receipt's conversation keeps no words
(ADR-0069). ``order.json``, ``events.jsonl`` and the approved print file stay for reprints, and
the next backup rewrites the deleted folders and the conversation out of every snapshot before
it prunes."""

from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.backup_rewrites import BackupRewrites
from etsy_listings.core.application.backup_run import BackupRunner
from etsy_listings.core.application.conversation_migration import follow_up_file
from etsy_listings.core.application.orders.retention import (
    CLOSE_UNREPORTED_AFTER,
    KEEP_FOR,
    clear_finished_orders,
)
from etsy_listings.core.application.records_move import record_name
from etsy_listings.core.backup.binary import RESTIC_BINARY_ENV_VAR, ResticBinaries
from etsy_listings.core.clients.printify import (
    OrderCreateUncertainError,
    OrderLineItemSpec,
    OrderSpec,
    PrintifyApiError,
    ShippingAddress,
)
from etsy_listings.core.clients.printify.fakes import FakePrintifyClient, FakePrintifyOrderClient
from etsy_listings.core.config.secrets import BACKUP_PASSWORD_VAR
from etsy_listings.core.conversations import ConversationStore, CustomRead, Message
from etsy_listings.core.orders import OrderStore, Parcel, transitions
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.backups import configure_backups
from tests.support.builders import edit_listing, set_shop_id
from tests.support.orders import assert_regular_order_untouched, seed_regular_order
from tests.support.print_files import AT, approved_order, finishing_order, key_design
from tests.support.restic import InMemoryRestic

RECEIPT = 4271093384
SHOP_ID = 28877318
DELIVERED = AT + timedelta(days=9)
DUE = DELIVERED + KEEP_FOR
DELETED = (
    f"orders/{RECEIPT}/{layout.ORDER_PHOTO_DIR}",
    f"orders/{RECEIPT}/{layout.ORDER_VERSIONS_DIR}",
    f"orders/{RECEIPT}/{layout.ORDER_PROOFS_DIR}",
)


@pytest.fixture(autouse=True)
def _no_ambient_backup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(BACKUP_PASSWORD_VAR, raising=False)
    monkeypatch.delenv(RESTIC_BINARY_ENV_VAR, raising=False)


@pytest.fixture
def workspace(workspace_root: Path, tmp_path: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": "nano-banana-2.1"}]})
    set_shop_id(workspace_root, SHOP_ID)
    return configure_backups(
        workspace_root, tmp_path / "backups", restic_binary=tmp_path / "restic"
    )


@pytest.fixture
def products() -> FakePrintifyClient:
    return FakePrintifyClient()


@pytest.fixture
def printify(products: FakePrintifyClient) -> FakePrintifyOrderClient:
    """Creating an order adds its one-off product to the shop, as Printify does (spike 3)."""
    return FakePrintifyOrderClient(products=products)


@pytest.fixture
def store(workspace: Workspace, printify: FakePrintifyOrderClient) -> OrderStore:
    """An order delivered at ``DELIVERED``, with a buyer photo and a sent proof on disk."""
    store = OrderStore(workspace)
    finishing_order(store, RECEIPT, key_design())
    printify_id = printify.create_order(SHOP_ID, _spec())
    transitions.printify_status(
        store, RECEIPT, status="on_hold", printify_order_id=printify_id, at=AT
    )
    transitions.printify_status(
        store, RECEIPT, status="in_production", printify_order_id=printify_id, at=AT
    )
    tracking = Parcel(number="9400111", carrier="USPS")
    transitions.shipment(store, RECEIPT, parcel=tracking, at=AT + timedelta(days=4))
    transitions.closed(store, RECEIPT, at=DELIVERED)
    folder = workspace.order_dir(RECEIPT)
    for name in ("photo/buyer.jpg", "photo/crop.png", "proofs/1/design.png", "proofs/1/mockup.jpg"):
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_bytes(b"buyer data")
    return store


def _spec(*, receipt: int = RECEIPT) -> OrderSpec:
    address = ShippingAddress(
        first_name="Sam", last_name="Buyer", country="US", address1="1 Elm", city="c", zip="z"
    )
    item = OrderLineItemSpec(706, 29, 1021, {"front": "https://images.printify.test/x.png"})
    return OrderSpec(external_id=str(receipt), line_items=(item,), address_to=address)


def _files(folder: Path) -> set[str]:
    return {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}


def test_ninety_days_after_delivery_the_buyer_s_data_goes_and_the_record_stays(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    clear_finished_orders(workspace, printify, products, now=DUE)

    folder = workspace.root / ".state" / "orders" / str(RECEIPT)
    assert _files(folder) == {"order.json", "events.jsonl", "print/print.png"}
    order = store.require_custom(RECEIPT)
    assert (order.status, order.buyer_data_deleted_at) == ("closed", DUE)
    [note] = [e for e in store.events(RECEIPT) if e.at == DUE]
    assert note.kind == "app"
    assert "print file is kept" in str(note.payload["note"])


def test_the_design_runs_lose_the_crops_and_candidates_but_keep_their_records(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    """The skill writes the photo crop and every candidate into the run folder, and a classify
    run's brief quotes the buyer."""
    run = workspace.order_dir(RECEIPT) / "runs" / f"{RECEIPT}-1"
    run.mkdir(parents=True)
    for name in ("run.json", "budget.json", "ledger.jsonl", "brief.txt", "crop.png", "nb-1.png"):
        (run / name).write_bytes(b"{}")

    clear_finished_orders(workspace, printify, products, now=DUE)

    assert sorted(p.name for p in run.iterdir()) == ["budget.json", "ledger.jsonl", "run.json"]
    assert f"orders/{RECEIPT}/runs/{RECEIPT}-1/crop.png" in BackupRewrites(workspace).pending()


def test_an_order_delivered_less_than_ninety_days_ago_keeps_everything(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    before = _files(workspace.order_dir(RECEIPT))

    clear_finished_orders(workspace, printify, products, now=DUE - timedelta(minutes=1))

    assert _files(workspace.order_dir(RECEIPT)) == before
    assert store.require_custom(RECEIPT).buyer_data_deleted_at is None
    assert BackupRewrites(workspace).pending() == ()
    assert products.deleted == []


def test_orders_not_yet_delivered_are_left_alone(
    workspace: Workspace, printify: FakePrintifyOrderClient, products: FakePrintifyClient
) -> None:
    store = OrderStore(workspace)
    finishing_order(store, 1, key_design())

    clear_finished_orders(workspace, printify, products, now=AT + timedelta(days=365))

    assert (workspace.order_dir(1) / layout.ORDER_VERSIONS_DIR / "v1.png").is_file()
    assert store.require_custom(1).buyer_data_deleted_at is None


def test_the_one_off_printify_product_is_deleted_once(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    [product] = list(products.products)

    clear_finished_orders(workspace, printify, products, now=DUE)
    clear_finished_orders(workspace, printify, products, now=DUE + timedelta(days=1))

    assert products.deleted == [product]
    assert products.products == {}


def test_a_product_delete_that_fails_still_deletes_the_buyer_s_data_and_retries_next_day(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    [product] = list(products.products)
    working = products.delete_product

    def unavailable(shop_id: int, product_id: str) -> None:
        raise PrintifyApiError(503, code=None, reason="Service Unavailable")

    monkeypatch.setattr(products, "delete_product", unavailable)
    clear_finished_orders(workspace, printify, products, now=DUE)

    assert _files(workspace.order_dir(RECEIPT)) == {"order.json", "events.jsonl", "print/print.png"}
    assert store.require_custom(RECEIPT).buyer_data_deleted_at is None
    monkeypatch.setattr(products, "delete_product", working)
    clear_finished_orders(workspace, printify, products, now=DUE + timedelta(days=1))

    assert products.deleted == [product]
    assert store.require_custom(RECEIPT).buyer_data_deleted_at == DUE + timedelta(days=1)


def test_the_backup_rewrites_the_deleted_folders_before_its_next_prune(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
    tmp_path: Path,
) -> None:
    clear_finished_orders(workspace, printify, products, now=DUE)
    restic = InMemoryRestic(lambda: DUE)
    home = tmp_path / "home"

    record = BackupRunner(
        workspace, ResticBinaries(home=home), home=home, restic=restic, now=lambda: DUE
    ).run()

    assert record.outcome == "succeeded"
    assert restic.rewritten == [DELETED]
    assert restic.operations.index("rewrite") < restic.operations.index("prune")
    assert BackupRewrites(workspace).pending() == ()


def _converse(workspace: Workspace) -> None:
    said = Message(message_id="m1", sender="buyer", text="It's Biscuit", at=AT, recorded_at=AT)
    read = CustomRead(
        at=AT, recorded_at=AT, messages=["m1"], by="ai", value="changes", change_notes="Biscuit"
    )
    ConversationStore(workspace).append(RECEIPT, said, read)


def test_the_conversation_keeps_who_wrote_when_but_no_words(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    _converse(workspace)

    clear_finished_orders(workspace, printify, products, now=DUE)

    conversation = ConversationStore(workspace).load(RECEIPT)
    assert conversation.redacted
    assert [(m.message_id, m.text) for m in conversation.messages()] == [("m1", "")]
    reading = conversation.custom_reading("m1")
    assert reading is not None
    assert (reading.value, reading.change_notes) == ("changes", None)
    assert b"Biscuit" not in workspace.conversation_file(RECEIPT).read_bytes()
    assert BackupRewrites(workspace).pending() == (*DELETED, f"conversations/{RECEIPT}.jsonl")


def test_the_backup_rewrites_the_conversation_out_of_every_snapshot(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
    tmp_path: Path,
) -> None:
    _converse(workspace)
    clear_finished_orders(workspace, printify, products, now=DUE)
    restic = InMemoryRestic(lambda: DUE)
    home = tmp_path / "home"

    BackupRunner(
        workspace, ResticBinaries(home=home), home=home, restic=restic, now=lambda: DUE
    ).run()

    assert restic.rewritten == [(*DELETED, f"conversations/{RECEIPT}.jsonl")]
    assert BackupRewrites(workspace).pending() == ()


def test_a_second_sweep_asks_for_no_second_rewrite(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    _converse(workspace)
    clear_finished_orders(workspace, printify, products, now=DUE)
    BackupRewrites(workspace).done(BackupRewrites(workspace).pending())

    clear_finished_orders(workspace, printify, products, now=DUE + timedelta(days=1))

    assert BackupRewrites(workspace).pending() == ()


def test_a_migration_after_retention_clears_only_this_receipts_copies(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    clear_finished_orders(workspace, printify, products, now=DUE)
    _converse(workspace)
    folder = workspace.migrations_dir() / "conversations-20261206T120000Z"
    # Named as the copies were before orders moved under .state/, and still are.
    original = record_name(workspace, workspace.order_events_file(RECEIPT))
    assert original == f"orders/{RECEIPT}/events.jsonl"
    copied = folder / original
    copied.parent.mkdir(parents=True)
    copied.write_text("buyer words", encoding="utf-8")
    other = folder / record_name(workspace, workspace.order_events_file(123))
    other.parent.mkdir(parents=True)
    other.write_text("keep", encoding="utf-8")

    clear_finished_orders(workspace, printify, products, now=DUE + timedelta(days=1))

    assert not copied.exists()
    assert other.read_text(encoding="utf-8") == "keep"
    assert original in BackupRewrites(workspace).pending()
    assert ConversationStore(workspace).load(RECEIPT).messages()[0].text == ""


def test_the_orders_migration_copies_of_a_cleared_order_go_too(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    """``migrate orders`` copied the old ``order.json`` (the buyer's answers) and follow-up
    (ADR-0070); the live ``order.json`` stays, so only its copy goes, not its backups."""
    folder = workspace.migrations_dir() / "orders-20261208T120000Z"
    copies = []
    for original in (workspace.order_file(RECEIPT), follow_up_file(workspace, RECEIPT)):
        copy = folder / record_name(workspace, original)
        copy.parent.mkdir(parents=True, exist_ok=True)
        copy.write_text("Biscuit, my late dog", encoding="utf-8")
        copies.append(copy)

    clear_finished_orders(workspace, printify, products, now=DUE)

    assert [copy.exists() for copy in copies] == [False, False]
    pending = BackupRewrites(workspace).pending()
    assert f"follow-ups/{RECEIPT}.json" in pending
    assert f"orders/{RECEIPT}/order.json" not in pending


CANCELLED = AT + timedelta(days=2)
DAY = timedelta(days=1)


def _cancelled_with_printify(store: OrderStore, printify: FakePrintifyOrderClient) -> None:
    """Cancelled on Etsy while its Printify order sat on hold."""
    finishing_order(store, 2, key_design())
    printify_id = printify.create_order(SHOP_ID, _spec())
    transitions.printify_status(store, 2, status="on_hold", printify_order_id=printify_id, at=AT)
    transitions.cancelled(store, 2, at=CANCELLED)


def test_a_cancelled_order_s_buyer_data_goes_90_days_after_cancellation(
    workspace: Workspace, printify: FakePrintifyOrderClient, products: FakePrintifyClient
) -> None:
    """A cancelled order never delivers, so its clock starts at cancellation; design.md,
    *Data retention*, keeps no buyer data for good. Without a Printify order, Printify is
    never asked."""
    store = OrderStore(workspace)
    approved_order(store, 2, key_design())
    transitions.cancelled(store, 2, at=CANCELLED)
    versions = workspace.order_dir(2) / layout.ORDER_VERSIONS_DIR

    clear_finished_orders(workspace, printify, products, now=CANCELLED + KEEP_FOR - DAY)
    assert versions.is_dir()

    clear_finished_orders(workspace, printify, products, now=CANCELLED + KEEP_FOR)
    assert not versions.exists()
    assert store.require_custom(2).buyer_data_deleted_at == CANCELLED + KEEP_FOR
    assert products.deleted == []
    assert BackupRewrites(workspace).pending() == ("orders/2/versions",)


def test_a_cancelled_order_s_printify_product_goes_once_its_printify_order_is_cancelled(
    workspace: Workspace, printify: FakePrintifyOrderClient, products: FakePrintifyClient
) -> None:
    """Fulfilment cancels the on-hold Printify order (plan PR 17). Until it has, the product
    stays and the order is tried again; the buyer's files go regardless."""
    store = OrderStore(workspace)
    _cancelled_with_printify(store, printify)
    [product] = list(products.products)
    due = CANCELLED + KEEP_FOR

    clear_finished_orders(workspace, printify, products, now=due)
    assert not (workspace.order_dir(2) / layout.ORDER_VERSIONS_DIR).exists()
    assert (products.deleted, store.require_custom(2).buyer_data_deleted_at) == ([], None)

    store.update_custom(2, lambda o: o.model_copy(update={"printify_cancel_needed": False}))
    clear_finished_orders(workspace, printify, products, now=due + DAY)
    assert products.deleted == [product]
    assert store.require_custom(2).buyer_data_deleted_at == due + DAY


def test_an_order_cancelled_while_its_printify_create_timed_out_loses_its_product(
    workspace: Workspace, printify: FakePrintifyOrderClient, products: FakePrintifyClient
) -> None:
    """The create landed but its answer never came, so the order has no Printify id
    (*Idempotency*); its product is found by the receipt as external id."""
    store = OrderStore(workspace)
    finishing_order(store, 2, key_design())
    store.update_custom(2, lambda o: o.model_copy(update={"printify_create_started": AT}))
    printify.create_times_out = "landed"
    with pytest.raises(OrderCreateUncertainError):
        printify.create_order(SHOP_ID, _spec(receipt=2))
    transitions.cancelled(store, 2, at=CANCELLED)
    store.update_custom(2, lambda o: o.model_copy(update={"printify_cancel_needed": False}))
    [product] = list(products.products)

    clear_finished_orders(workspace, printify, products, now=CANCELLED + KEEP_FOR)

    assert products.deleted == [product]


def test_a_listing_s_samples_are_not_buyer_data_and_stay(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    sample = (
        workspace.listing_samples_dir(store.require_custom(RECEIPT).listing) / "s1" / "photo.png"
    )
    sample.parent.mkdir(parents=True)
    sample.write_bytes(b"the seller's sample")

    clear_finished_orders(workspace, printify, products, now=DUE)

    assert sample.is_file()
    assert not any("samples" in pattern for pattern in BackupRewrites(workspace).pending())


def _shipped_never_delivered(store: OrderStore, printify: FakePrintifyOrderClient) -> datetime:
    """Order 2 shipped and Printify never reported it delivered: when it shipped."""
    finishing_order(store, 2, key_design())
    printify_id = printify.create_order(SHOP_ID, _spec(receipt=2))
    transitions.printify_status(store, 2, status="on_hold", printify_order_id=printify_id, at=AT)
    shipped = AT + timedelta(days=4)
    tracking = Parcel(number="9400222", carrier="USPS", pushed_at=shipped)
    transitions.shipment(store, 2, parcel=tracking, at=shipped)
    return shipped


def test_a_shipped_order_with_no_delivery_report_closes_60_days_after_its_last_shipment(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    shipped = _shipped_never_delivered(store, printify)

    clear_finished_orders(workspace, printify, products, now=shipped + timedelta(days=59))
    assert store.require_custom(2).status == "shipped"

    closed_at = shipped + CLOSE_UNREPORTED_AFTER
    clear_finished_orders(workspace, printify, products, now=closed_at)

    assert store.require_custom(2).status == "closed"
    [closing] = [e.payload for e in store.events(2) if e.payload.get("to") == "closed"]
    assert closing["unreported"] is True
    notes = [str(e.payload.get("note")) for e in store.events(2) if e.kind == "app"]
    assert "Closed: no delivery was reported in the 60 days after the last shipment." in notes

    clear_finished_orders(workspace, printify, products, now=closed_at + KEEP_FOR)

    assert store.require_custom(2).buyer_data_deleted_at == closed_at + KEEP_FOR


def test_a_later_shipment_restarts_the_60_days(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    shipped = _shipped_never_delivered(store, printify)
    later = shipped + timedelta(days=30)
    tracking = Parcel(number="9400333", carrier="USPS", pushed_at=later)
    transitions.shipment(store, 2, parcel=tracking, at=later)

    clear_finished_orders(workspace, printify, products, now=shipped + timedelta(days=61))

    assert store.require_custom(2).status == "shipped"


def test_a_regular_order_is_never_cleared(
    workspace: Workspace,
    store: OrderStore,
    printify: FakePrintifyOrderClient,
    products: FakePrintifyClient,
) -> None:
    """Retention clears only a custom order's buyer data (ADR-0070, *Consequences*)."""
    before = seed_regular_order(workspace, at=DUE)

    clear_finished_orders(workspace, printify, products, now=DUE)

    assert store.require_custom(RECEIPT).buyer_data_deleted_at == DUE
    assert_regular_order_untouched(workspace, before)
