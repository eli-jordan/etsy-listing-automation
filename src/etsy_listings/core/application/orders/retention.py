"""The ``retention`` job: 90 days after delivery, a custom order's buyer data goes (customizable
designs technical design, *Retention and backups*; design.md, *Data retention*; ADR-0063).

The buyer's photo, the versions and the proofs are deleted, and so is the one-off product
Printify made when the app created the order (spike 3). ``order.json``, ``events.jsonl``, the run
records and ``print/`` stay, so the approved print file is there for a reprint. The backup is
asked to rewrite the deleted folders out of every snapshot before its next prune.

A cancelled order never delivers, so its clock starts at cancellation; design.md keeps no buyer
data for good. Its Printify product goes only once fulfilment has cancelled the Printify order.

Each step can run again: the rewrite is asked for before the folders go, only while one is still
there, and the order is marked done once its product is gone too. A Printify failure leaves the
product for the next day's run; the buyer's files never wait on it.
"""

from __future__ import annotations

import logging
import shutil
from datetime import datetime, timedelta
from typing import Final

from etsy_listings.core.application.backup_rewrites import BackupRewrites
from etsy_listings.core.clients.printify import PrintifyClient, PrintifyOrderClient
from etsy_listings.core.orders import Order, OrderStore, new_event
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

KEEP_FOR: Final = timedelta(days=90)
"""design.md, *Data retention*: covers the return and case window."""
BUYER_DATA_DIRS: Final = (
    layout.ORDER_PHOTO_DIR,
    layout.ORDER_VERSIONS_DIR,
    layout.ORDER_PROOFS_DIR,
)


def clear_delivered_orders(
    workspace: Workspace,
    orders: PrintifyOrderClient,
    products: PrintifyClient,
    *,
    now: datetime,
) -> None:
    """Every order delivered at least :data:`KEEP_FOR` ago and not yet cleared; one that fails
    is logged and tried again on the next run."""
    store = OrderStore(workspace)
    for order in store.all():
        delivered = _finished_at(store, order)
        if order.buyer_data_deleted_at is not None or delivered is None:
            continue
        if now - delivered < KEEP_FOR:
            continue
        try:
            _clear(store, order, orders, products, now=now)
        except Exception:
            logger.exception("order %s: clearing its buyer data failed", order.receipt)


def _finished_at(store: OrderStore, order: Order) -> datetime | None:
    """When the order closed (the ``printify_orders`` job closes it once Printify reports every
    package delivered) or was cancelled."""
    if order.status not in ("closed", "cancelled"):
        return None
    closings = [
        e.at
        for e in store.events(order.receipt)
        if e.kind == "status" and e.payload.get("to") == order.status
    ]
    return closings[-1] if closings else None


def _clear(
    store: OrderStore,
    order: Order,
    orders: PrintifyOrderClient,
    products: PrintifyClient,
    *,
    now: datetime,
) -> None:
    workspace = store.workspace
    folder = workspace.order_dir(order.receipt)
    present = [folder / name for name in BUYER_DATA_DIRS if (folder / name).exists()]
    if present:
        root = workspace.root
        BackupRewrites(workspace).request(path.relative_to(root).as_posix() for path in present)
    for path in present:
        shutil.rmtree(path)
    if not _delete_product(workspace, order, orders, products):
        return
    store.update(order.receipt, lambda o: o.model_copy(update={"buyer_data_deleted_at": now}))
    store.append(order.receipt, new_event("app", now, note=_note(order)))


def _note(order: Order) -> str:
    after = "cancellation" if order.status == "cancelled" else "delivery"
    product = " and the order's product in Printify" if order.printify_order_id else ""
    return (
        f"Deleted the buyer's photo, the designs and the proofs{product} 90 days after {after}. "
        "The print file is kept for reprints."
    )


def _delete_product(
    workspace: Workspace, order: Order, orders: PrintifyOrderClient, products: PrintifyClient
) -> bool:
    """True once the order has no product left in Printify. Printify answers absent for a
    product already deleted, so a repeat is harmless, and an order Printify no longer has leaves
    no product to find. A Printify order still to cancel keeps its product until fulfilment has
    cancelled it."""
    if order.printify_order_id is None:
        return True
    if order.printify_cancel_needed:
        logger.info("order %s: its Printify product waits for the order's cancel", order.receipt)
        return False
    shop_id = workspace.defaults.printify.shop_id
    if shop_id is None:
        raise ValueError("shop.yaml has no Printify shop id, so the order's product can't be found")
    live = orders.get_order(shop_id, order.printify_order_id)
    if live is None:
        logger.info("order %s: Printify has no order %s", order.receipt, order.printify_order_id)
        return True
    for product_id in dict.fromkeys(i.product_id for i in live.line_items if i.product_id):
        products.delete_product(shop_id, product_id)
    return True
