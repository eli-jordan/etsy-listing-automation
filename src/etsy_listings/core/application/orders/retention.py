"""The ``retention`` job: 90 days after delivery, a custom order's buyer data goes (customizable
designs technical design, *Retention and backups*; design.md, *Data retention*; ADR-0063; ADR-0076).

The buyer's photo, the versions and the proofs are deleted, and so are the design runs' own
files (the photo crop, candidate designs, briefs quoting the buyer) and the one-off product
Printify made when the app created the order (spike 3). The receipt's conversation keeps who
wrote when and how each reply read, with every word emptied (ADR-0069). ``order.json``,
``events.jsonl``, each run's record, budget and ledger, and ``print/`` stay, so the approved
print file is there for a reprint. Older backup snapshots age out on restic's normal retention
schedule without history rewrites (ADR-0076).

A cancelled order never delivers, so its clock starts at cancellation; design.md keeps no buyer
data for good. Its Printify product goes only once fulfilment has cancelled the Printify order.

Each step can run again: the order is marked done once its product is gone too. A Printify
failure leaves the product for the next day's run; the buyer's files never wait on it.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from pathlib import Path
from typing import Final

from etsy_listings.core.clients.printify import Order as PrintifyOrder
from etsy_listings.core.clients.printify import PrintifyClient, PrintifyOrderClient
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.orders import CustomPart, OrderStore, new_event, transitions
from etsy_listings.core.orders.events import AppNote
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.runs import BUDGET_FILE, LEDGER_FILE, RUN_FILE
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.trees import remove_tree
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

OLD_FOLLOW_UPS_DIR: Final = "follow-ups"
KEEP_FOR: Final = timedelta(days=90)
"""design.md, *Data retention*: covers the return and case window."""
CLOSE_UNREPORTED_AFTER: Final = timedelta(days=60)
"""A shipped order whose delivery Printify never reports closes this long after its last
shipment, so its buyer data is cleared :data:`KEEP_FOR` after that like a delivered order's."""
BUYER_DATA_DIRS: Final = (
    layout.ORDER_PHOTO_DIR,
    layout.ORDER_VERSIONS_DIR,
    layout.ORDER_PROOFS_DIR,
)
RUN_RECORDS: Final = frozenset({RUN_FILE, BUDGET_FILE, LEDGER_FILE})
"""What a run folder keeps: everything else in it was made from the buyer's photo or words."""


def clear_finished_orders(
    workspace: Workspace,
    orders: PrintifyOrderClient,
    products: PrintifyClient,
    *,
    now: datetime,
) -> None:
    """Every order delivered or cancelled at least :data:`KEEP_FOR` ago and not yet cleared;
    one that fails is logged and tried again on the next run."""
    store = OrderStore(workspace)
    close_unreported(store, now=now)
    for order in store.all_custom():
        try:
            if order.buyer_data_deleted_at is not None:
                _clear_conversation(workspace, order.receipt, now)
            elif (
                finished := _finished_at(store, order)
            ) is not None and now - finished >= KEEP_FOR:
                _clear(store, order, orders, products, now=now)
        except Exception:
            logger.exception("order %s: clearing its buyer data failed", order.receipt)


def close_unreported(store: OrderStore, *, now: datetime) -> None:
    """Each shipped order whose last shipment is :data:`CLOSE_UNREPORTED_AFTER` old with no
    delivery reported closes, with a timeline line saying why."""
    for order in store.all_custom():
        shipped = _last_shipment(store, order) if transitions.allows(order, "closed") else None
        if shipped is None or now - shipped < CLOSE_UNREPORTED_AFTER:
            continue
        try:
            transitions.closed(store, order.receipt, at=now, unreported=True)
        except transitions.TransitionRefusedError:
            continue
        days = CLOSE_UNREPORTED_AFTER.days
        note = f"Closed: no delivery was reported in the {days} days after the last shipment."
        store.append(order.receipt, new_event(AppNote(note=note), now))


def _last_shipment(store: OrderStore, order: CustomPart) -> datetime | None:
    """The last parcel the app pushed to Etsy; with none (a parcel Etsy reported itself, or
    one recorded without its time), the order's move to shipped."""
    parcels = store.require(order.receipt).parcels
    pushed = [p.pushed_at for p in parcels if p.pushed_at is not None]
    if pushed:
        return max(pushed)
    return OrderLog(store.events(order.receipt)).last_moved_to("shipped")


def _finished_at(store: OrderStore, order: CustomPart) -> datetime | None:
    """When the order closed (the ``printify_orders`` job closes it once Printify reports every
    package delivered) or was cancelled."""
    if not transitions.part_ended(order):
        return None
    return OrderLog(store.events(order.receipt)).last_moved_to(order.status)


def _clear(
    store: OrderStore,
    order: CustomPart,
    orders: PrintifyOrderClient,
    products: PrintifyClient,
    *,
    now: datetime,
) -> None:
    workspace = store.workspace
    folder = workspace.order_dir(order.receipt)
    for name in BUYER_DATA_DIRS:
        path = folder / name
        if path.exists():
            remove_tree(path)
    for path in _run_buyer_files(folder / layout.ORDER_RUNS_DIR):
        _remove(path)
    _clear_conversation(workspace, order.receipt, now)
    for copy in legacy_copies(workspace, order.receipt):
        copy.unlink()
    store.update(
        order.receipt,
        lambda o: o.model_copy(update={"buyer_name": None, "recipient_name": None}),
    )
    printify_order = store.require(order.receipt).printify_order_id
    if not _delete_product(workspace, order, printify_order, orders, products):
        return
    store.update_custom(
        order.receipt, lambda o: o.model_copy(update={"buyer_data_deleted_at": now})
    )
    note = _note(order, printify_order)
    store.append(order.receipt, new_event(AppNote(note=note), now))


def _clear_conversation(workspace: Workspace, receipt: int, now: datetime) -> None:
    store = ConversationStore(workspace)
    copies = migration_copies(workspace, receipt)
    with store.lock(receipt):
        store.redact(receipt, at=now)
        for copy in copies:
            copy.unlink()


def _run_buyer_files(runs: Path) -> list[Path]:
    """Each run folder's top-level entries but its records, which hold no buyer data."""
    return sorted(
        entry
        for run in (runs.iterdir() if runs.is_dir() else ())
        if run.is_dir()
        for entry in run.iterdir()
        if entry.name not in RUN_RECORDS
    )


def _remove(path: Path) -> None:
    if path.is_dir():
        remove_tree(path)
    else:
        path.unlink(missing_ok=True)


def _note(order: CustomPart, printify_order: str | None) -> str:
    after = "cancellation" if transitions.was_cancelled(order) else "delivery"
    product = " and the order's product in Printify" if printify_order else ""
    return (
        f"Deleted the buyer's photo, the designs, the proofs and the words of the Etsy "
        f"messages{product} 90 days after {after}. The print file is kept for reprints."
    )


def _delete_product(
    workspace: Workspace,
    order: CustomPart,
    printify_order: str | None,
    orders: PrintifyOrderClient,
    products: PrintifyClient,
) -> bool:
    """True once the order has no product left in Printify. Printify answers absent for a
    product already deleted, so a repeat is harmless, and an order Printify no longer has leaves
    no product to find. A Printify order still to cancel keeps its product until fulfilment has
    cancelled it."""
    if order.printify_cancel_needed:
        logger.info("order %s: its Printify product waits for the order's cancel", order.receipt)
        return False
    if printify_order is None and order.printify_create_started is None:
        return True
    shop_id = workspace.defaults.printify.shop_id
    if shop_id is None:
        raise ValueError("shop.yaml has no Printify shop id, so the order's product can't be found")
    made = _printify_orders(order.receipt, printify_order, orders, shop_id)
    items = (item for live in made for item in live.line_items)
    for product_id in dict.fromkeys(item.product_id for item in items if item.product_id):
        products.delete_product(shop_id, product_id)
    return True


def _printify_orders(
    receipt: int, printify_order: str | None, orders: PrintifyOrderClient, shop_id: int
) -> list[PrintifyOrder]:
    """By its id, or by the receipt as external id when a create timed out before the id came
    back and the order was cancelled meanwhile (*Idempotency*)."""
    if printify_order is None:
        return orders.orders_by_external_id(shop_id, str(receipt))
    live = orders.get_order(shop_id, printify_order)
    if live is None:
        logger.info("order %s: Printify has no order %s", receipt, printify_order)
    return [] if live is None else [live]


def record_name(workspace: Workspace, path: Path) -> str:
    """A path under ``.state/`` named from ``.state/``, any other from the workspace root: how
    the retired migrations' copies name an order's or conversation's file on either side of the
    2026-12-08 move."""
    state = workspace.root / layout.STATE_DIR
    return path.relative_to(state if path.is_relative_to(state) else workspace.root).as_posix()


def migration_copies(workspace: Workspace, receipt: int) -> list[Path]:
    """Each copy the retired conversations and orders migrations kept of this receipt's files
    (ADR-0069, ADR-0070, ADR-0073)."""
    originals = (
        workspace.order_file(receipt),
        workspace.order_events_file(receipt),
        workspace.root / OLD_FOLLOW_UPS_DIR / f"{receipt}.json",
        workspace.conversation_file(receipt),
    )
    migrations = workspace.migrations_dir()
    folders = sorted([*migrations.glob("conversations-*"), *migrations.glob("orders-*")])
    return [
        copy
        for source in originals
        for folder in folders
        if (copy := folder / record_name(workspace, source)).is_file()
        and copy.resolve().is_relative_to(migrations)
    ]


def legacy_copies(workspace: Workspace, receipt: int) -> list[Path]:
    """This receipt's files from before ``state.db``: the archived ones, and any the import
    (``state_import.py``) could not read and left in place."""
    originals = (
        workspace.order_file(receipt),
        workspace.order_events_file(receipt),
        workspace.conversation_file(receipt),
    )
    archives = workspace.legacy_backup_dir().glob("*")
    folders = [workspace.state_dir(), *sorted(archives)]
    return [
        copy
        for folder in folders
        for source in originals
        if (copy := folder / record_name(workspace, source)).is_file()
    ]
