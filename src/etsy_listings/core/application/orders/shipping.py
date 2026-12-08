"""The ``printify_orders`` job: each Printify order followed to in production and shipped, and
its tracking pushed to Etsy (technical design, *Print files and fulfilment*, *Timed work*;
design.md, *Etsy order lifecycle*; plan PR 17).

Etsy has no production state: an order stays open on Etsy until tracking is posted, which
completes it and emails the buyer, so the app posts each distinct tracking number once with
``createReceiptShipment`` when Printify reports the shipment (spike 9). Printify reports one
shipment per line item, repeating the number (spike 3). A number is recorded on the order's
parcels with ``pushed_at`` after it is posted, and one Etsy already shows (a parcel the
receipts job read, or a post the app never recorded) is recorded without posting again, so a
run that stops halfway never emails the buyer twice (technical design, *Idempotency*).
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
from etsy_listings.core.follow_ups.tracking import carrier_tracking_url
from etsy_listings.core.orders import CustomPart, Order, OrderStore, Parcel, new_event, transitions
from etsy_listings.core.orders.events import AppNote, Warned, tracking_sent_note
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

_NOT_YET_APPROVED: Final = BEFORE_ON_HOLD | {"on-hold", "payment-not-received", "canceled"}
"""Printify's statuses before the seller's approval (or instead of it)."""


def close_delivered(store: OrderStore, receipt: int, *, at: datetime) -> None:
    """A shipped custom order closes once its order has ``delivered_at``. Only the follow-ups
    sync learns delivery from Printify (plan PR 4b); it calls this when it sets the date, and
    this job calls it after a shipment, for a delivery learned before the order shipped here."""
    order = store.load_order(receipt)
    if order is None or order.custom is None or order.delivered_at is None:
        return
    if order.custom.status == "shipped":
        transitions.closed(store, receipt, at=at)


def follow_printify_orders(
    workspace: Workspace,
    orders: PrintifyOrderClient,
    receipts: EtsyReceiptClient,
    *,
    now: datetime,
) -> None:
    """Every order a shipment may still move (a closed one is no longer followed), one at a
    time; one that fails is logged and read again next run."""
    shop_id = workspace.defaults.printify.shop_id
    etsy_shop_id = workspace.defaults.etsy.shop_id
    if shop_id is None or etsy_shop_id is None:
        return
    store = OrderStore(workspace)
    for order in store.all_orders():
        if order.custom is None or order.printify_order_id is None:
            continue
        if not transitions.allows(order.custom, "shipment"):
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
            self._warn_once(order.receipt, f"Printify order {_name(order, live)} {gone}")
            return
        self._push(self._approval(_custom(order), live), live)
        close_delivered(self.store, order.receipt, at=self.at)

    def _approval(self, order: CustomPart, live: PrintifyOrder) -> CustomPart:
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

    def _push(self, order: CustomPart, live: PrintifyOrder) -> CustomPart:
        """Each number not yet pushed: one Etsy reported (a parcel without ``pushed_at``)
        moves the order without a post, and so does one the receipt already shows."""
        parcels = {p.number: p for p in self.store.require_order(order.receipt).parcels}
        shipments = [s for s in live.distinct_shipments if _unpushed(parcels.get(s.number))]
        on_etsy = self._on_etsy(order) if any(s.number not in parcels for s in shipments) else set()
        for shipment in shipments:
            number, carrier = shipment.number, shipment.etsy_carrier_name
            if number in parcels:
                parcel = Parcel(number=number, carrier=carrier)
                order = transitions.shipment(self.store, order.receipt, parcel=parcel, at=self.at)
            elif number in on_etsy or self._posted(order, number, carrier):
                order = self._pushed(order, number, carrier)
        return order

    def _on_etsy(self, order: CustomPart) -> set[str | None]:
        posted = self.receipts.get_receipt(self.etsy_shop_id, order.receipt).shipments
        return {s.tracking_code for s in posted}

    def _pushed(self, order: CustomPart, number: str, carrier: str) -> CustomPart:
        url = carrier_tracking_url(carrier, number)
        parcel = Parcel(number=number, carrier=carrier, url=url, pushed_at=self.at)
        order = transitions.shipment(self.store, order.receipt, parcel=parcel, at=self.at)
        note = tracking_sent_note(number, carrier)
        self.store.append(order.receipt, new_event(AppNote(note=note), self.at))
        return order

    def _posted(self, order: CustomPart, number: str, carrier: str) -> bool:
        """``False`` when Etsy refuses it: retried hourly, but a refusal won't pass on its own,
        so the seller is told once."""
        request = ShipmentRequest(tracking_code=number, carrier_name=carrier)
        try:
            self.receipts.create_receipt_shipment(self.etsy_shop_id, order.receipt, request)
        except EtsyApiError as exc:
            if not _refused(exc):
                raise
            self._warn_once(order.receipt, f"Etsy refused tracking {number} ({carrier}): {exc}")
            return False
        return True

    def _warn_once(self, receipt: int, title: str) -> None:
        if not OrderLog(self.store.events(receipt)).warned(title):
            self.store.append(receipt, new_event(Warned(title=title), self.at))


def _refused(exc: EtsyApiError) -> bool:
    return _HTTP_BAD_REQUEST <= exc.status_code < _HTTP_SERVER_ERROR


_HTTP_BAD_REQUEST: Final = 400
_HTTP_SERVER_ERROR: Final = 500


def _approved(live: PrintifyOrder) -> bool:
    return live.status not in _NOT_YET_APPROVED or live.sent_to_production_at is not None


def _unpushed(parcel: Parcel | None) -> bool:
    return parcel is None or parcel.pushed_at is None


def _custom(order: Order) -> CustomPart:
    if order.custom is None:
        raise ValueError(f"order {order.receipt} has no custom part")
    return order.custom


def _name(order: Order, live: PrintifyOrder | None) -> str:
    label = live.app_order_id if live is not None else None
    return label or order.printify_order_label or order.printify_order_id or "?"
