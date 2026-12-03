"""The ``printify_orders`` job: each Printify order followed to in production and shipped, and
its tracking pushed to Etsy (technical design, *Print files and fulfilment*, *Timed work*;
design.md, *Etsy order lifecycle*; plan PR 17).

Etsy has no production state: an order stays open on Etsy until tracking is posted, which
completes it and emails the buyer, so the app posts each distinct tracking number once with
``createReceiptShipment`` when Printify reports the shipment (spike 9). Printify reports one
shipment per line item, repeating the number (spike 3). A number is recorded on the order
after it is posted, and one Etsy already shows is recorded without posting again, so a run
that stops halfway never emails the buyer twice (technical design, *Idempotency*).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Final

from etsy_listings.core.clients.etsy.receipts import EtsyReceiptClient, ShipmentRequest
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.clients.printify import BEFORE_ON_HOLD, PrintifyOrderClient
from etsy_listings.core.clients.printify import Order as PrintifyOrder
from etsy_listings.core.orders import Order, OrderStore, Status, Tracking, new_event, transitions
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

FOLLOWED: Final[frozenset[Status]] = frozenset({"on_hold_in_printify", "in_production", "shipped"})
"""Statuses whose Printify order the job reads; a closed order is no longer followed."""
_NOT_YET_APPROVED: Final = BEFORE_ON_HOLD | {"on-hold", "payment-not-received", "canceled"}
"""Printify's statuses before the seller's approval (or instead of it)."""
_FULFILLED = "fulfilled"


def follow_printify_orders(
    workspace: Workspace,
    orders: PrintifyOrderClient,
    receipts: EtsyReceiptClient,
    *,
    now: datetime,
) -> None:
    """Every followed order, one at a time; one that fails is logged and read again next
    run."""
    shop_id = workspace.defaults.printify.shop_id
    etsy_shop_id = workspace.defaults.etsy.shop_id
    if shop_id is None or etsy_shop_id is None:
        return
    store = OrderStore(workspace)
    for order in store.all():
        if order.status not in FOLLOWED or order.printify_order_id is None:
            continue
        try:
            _Follow(store, orders, receipts, shop_id, etsy_shop_id, now).order(order)
        except Exception:
            logger.exception("order %s: following its Printify order failed", order.receipt)


@dataclass(frozen=True)
class _Follow:
    store: OrderStore
    orders: PrintifyOrderClient
    receipts: EtsyReceiptClient
    shop_id: int
    etsy_shop_id: int
    at: datetime

    def order(self, order: Order) -> None:
        live = self.orders.get_order(self.shop_id, order.printify_order_id or "")
        if live is None or live.status == "canceled":
            gone = "has no such order" if live is None else "was cancelled in Printify"
            self._warn_once(order, f"Printify order {_name(order, live)} {gone}")
            return
        order = self._push(self._approval(order, live), live)
        if order.status == "shipped" and _delivered(live):
            transitions.closed(self.store, order.receipt, at=self.at)

    def _approval(self, order: Order, live: PrintifyOrder) -> Order:
        """The seller approved the order in Printify, which design.md leaves to them."""
        if order.status != "on_hold_in_printify" or not _approved(live):
            return order
        return transitions.printify_status(
            self.store,
            order.receipt,
            status="in_production",
            printify_order_id=live.id,
            label=live.app_order_id,
            at=self.at,
        )

    def _push(self, order: Order, live: PrintifyOrder) -> Order:
        """Each number not yet recorded to Etsy, unless the receipt already shows it."""
        pushed = {t.number for t in order.tracking}
        shipments = [s for s in live.distinct_shipments if s.number not in pushed]
        if not shipments:
            return order
        posted = self.receipts.get_receipt(self.etsy_shop_id, order.receipt).shipments
        on_etsy = {s.tracking_code for s in posted}
        for shipment in shipments:
            carrier = shipment.etsy_carrier_name
            if shipment.number not in on_etsy and not self._posted(order, shipment.number, carrier):
                continue
            tracking = Tracking(number=shipment.number, carrier=carrier)
            order = transitions.shipment(self.store, order.receipt, tracking=tracking, at=self.at)
            note = f"Sent tracking {shipment.number} ({carrier}) to Etsy, which emailed the buyer."
            self.store.append(order.receipt, new_event("app", self.at, note=note))
        return order

    def _posted(self, order: Order, number: str, carrier: str) -> bool:
        """``False`` when Etsy refuses it: retried hourly, but a refusal won't pass on its own,
        so the seller is told once."""
        request = ShipmentRequest(tracking_code=number, carrier_name=carrier)
        try:
            self.receipts.create_receipt_shipment(self.etsy_shop_id, order.receipt, request)
        except EtsyApiError as exc:
            if not _refused(exc):
                raise
            self._warn_once(order, f"Etsy refused tracking {number} ({carrier}): {exc}")
            return False
        return True

    def _warn_once(self, order: Order, title: str) -> None:
        events = self.store.events(order.receipt)
        if not any(e.kind == "warning" and e.payload.get("title") == title for e in events):
            self.store.append(order.receipt, new_event("warning", self.at, title=title))


def _refused(exc: EtsyApiError) -> bool:
    return _HTTP_BAD_REQUEST <= exc.status_code < _HTTP_SERVER_ERROR


_HTTP_BAD_REQUEST: Final = 400
_HTTP_SERVER_ERROR: Final = 500


def _approved(live: PrintifyOrder) -> bool:
    return live.status not in _NOT_YET_APPROVED or live.sent_to_production_at is not None


def _delivered(live: PrintifyOrder) -> bool:
    """Printify fills ``delivered_at`` from the carrier (spike 3)."""
    shipments = live.shipments
    return live.status == _FULFILLED and bool(shipments) and all(s.delivered_at for s in shipments)


def _name(order: Order, live: PrintifyOrder | None) -> str:
    label = live.app_order_id if live is not None else None
    return label or order.printify_order_label or order.printify_order_id or "?"
