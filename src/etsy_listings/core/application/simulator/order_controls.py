"""What a tester does to a simulated order outside its conversation: Printify's side (the
seller's approval, the shipment, the delivery), the buyer's on Etsy (a review, a cancellation),
and the follow-ups' waits skipped. Each answers what it did in a sentence; the API then runs
the jobs that would notice it, as the hourly runs would."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Final, Literal

from etsy_listings.core.application.receipts.receipt import is_custom
from etsy_listings.core.application.simulator.clients import (
    StoredPrintifyOrderClient,
    StoredReceiptClient,
)
from etsy_listings.core.application.simulator.state import SimRecords, SimulatorState
from etsy_listings.core.clients.etsy.receipts import Receipt, ShipmentRequest
from etsy_listings.core.clients.etsy.reviews import ShopReview
from etsy_listings.core.clients.printify import Order as PrintifyOrder
from etsy_listings.core.clients.printify.fakes import CANCELLABLE
from etsy_listings.core.config.follow_ups import DELIVERY_WAIT, REPLY_WAIT, FollowUpsSettings
from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.follow_ups.model import FollowUp, on_follow_up
from etsy_listings.core.follow_ups.progress import check_in_at
from etsy_listings.core.orders.model import ShipByChange
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

Action = Literal["approve", "ship", "deliver", "review", "cancel", "skip-wait"]
CARRIER: Final = "USPS"
_JUST_PAST: Final = timedelta(minutes=1)


def no_receipt(receipt: int) -> MissingError:
    return MissingError(f"the simulator has no Etsy receipt {receipt}")


@dataclass(frozen=True)
class Available:
    action: Action
    label: str
    hint: str


@dataclass(frozen=True)
class OrderControls:
    custom: bool
    printify: str | None
    """The Printify order's state in a few words, or ``None`` before there is one."""
    etsy: str
    actions: tuple[Available, ...]


@dataclass(frozen=True)
class Controls:
    """The simulator's fakes and the workspace one action works on."""

    workspace: Workspace
    state: SimulatorState
    orders: StoredPrintifyOrderClient
    receipts: StoredReceiptClient

    @property
    def printify_shop(self) -> int:
        shop_id = self.workspace.defaults.printify.shop_id
        if shop_id is None:
            raise RefusedError("no Printify shop is set in the workspace")
        return shop_id

    @property
    def etsy_shop(self) -> int:
        shop_id = self.workspace.defaults.etsy.shop_id
        if shop_id is None:
            raise RefusedError("no Etsy shop is set in the workspace")
        return shop_id

    def receipt(self, receipt: int) -> Receipt:
        found = next(
            (r for r in self.state.read().receipts if r.get("receipt_id") == receipt), None
        )
        if found is None:
            raise no_receipt(receipt)
        return Receipt.model_validate(found)

    def printify_order(self, receipt: int) -> PrintifyOrder | None:
        """The receipt's Printify order: newest first, a cancelled one only when it is all."""
        found = self.orders.orders_by_external_id(self.printify_shop, str(receipt))
        live = [o for o in found if o.status != "canceled"]
        chosen = live or found
        return chosen[0] if chosen else None


def controls(c: Controls, receipt: int, *, now: datetime) -> OrderControls:
    on_etsy = c.receipt(receipt)
    printify = c.printify_order(receipt)
    custom = is_custom(c.workspace, receipt)
    actions = [
        *([] if on_etsy.is_cancelled else _printify_actions(printify)),
        *_etsy_actions(c.state.read(), on_etsy),
        *_waits(c.workspace, receipt, now),
    ]
    return OrderControls(custom, _printify_state(printify), _etsy_state(on_etsy), tuple(actions))


def _printify_actions(order: PrintifyOrder | None) -> list[Available]:
    if order is None or order.status == "canceled":
        return []
    if order.status == "on-hold":
        hint = "The seller approves the order in Printify, which starts production."
        return [Available("approve", "Approve in Printify", hint)]
    if not order.shipments:
        hint = f"Printify ships it with {CARRIER}; the tracking reaches Etsy."
        return [Available("ship", "Ship", hint)]
    if order.delivered_at is None:
        return [Available("deliver", "Deliver", "The carrier reports the parcel delivered.")]
    return []


def _etsy_actions(records: SimRecords, receipt: Receipt) -> list[Available]:
    if receipt.is_cancelled:
        return []
    if not receipt.is_shipped:
        hint = "The buyer's order is cancelled on Etsy before it ships."
        return [Available("cancel", "Cancel on Etsy", hint)]
    if _reviewed(records, receipt):
        return []
    return [Available("review", "Leave a review", "The buyer reviews the order on Etsy.")]


def _reviewed(records: SimRecords, receipt: Receipt) -> bool:
    ids = {t.transaction_id for t in receipt.transactions}
    return any(r.get("transaction_id") in ids for r in records.reviews)


def _printify_state(order: PrintifyOrder | None) -> str | None:
    if order is None:
        return None
    if order.status == "canceled":
        return "Cancelled"
    if order.status == "on-hold":
        return "On hold, waiting for the seller's approval"
    if not order.shipments:
        return "In production"
    return "Delivered" if order.delivered_at is not None else "Shipped, on its way"


def _etsy_state(receipt: Receipt) -> str:
    if receipt.is_cancelled:
        return "Cancelled"
    return "Shipped" if receipt.is_shipped else "Paid"


# ---------------------------------------------------------------------------
# Printify


def add_stock_order(c: Controls, receipt: int) -> PrintifyOrder:
    """The Printify order its Etsy sync makes for a stock design."""
    quantity = sum(t.quantity for t in c.receipt(receipt).transactions) or 1
    return c.orders.add_synced(c.printify_shop, receipt, quantity=quantity)


def approve(c: Controls, receipt: int) -> str:
    order = _require_order(c, receipt, "on-hold", "isn't on hold in Printify")
    c.orders.submit(c.printify_shop, order.id)
    return f"Approved Printify order {order.app_order_id or order.id}: in production."


def ship(c: Controls, receipt: int) -> str:
    """A custom order's tracking reaches Etsy through the app's ``printify_orders`` job; a stock
    order's through Printify's own Etsy sync, so it is posted here."""
    order = _require_order(c, receipt, "in-production", "isn't in production")
    number = f"9400{receipt}"
    shipped = c.orders.ship(c.printify_shop, order.id, carrier=CARRIER, number=number)
    if not is_custom(c.workspace, receipt):
        carrier = shipped.distinct_shipments[0].etsy_carrier_name
        request = ShipmentRequest(tracking_code=number, carrier_name=carrier)
        c.receipts.create_receipt_shipment(c.etsy_shop, receipt, request)
    return f"Printify shipped it with {CARRIER}, tracking {number}."


def deliver(c: Controls, receipt: int, *, now: datetime) -> str:
    order = c.printify_order(receipt)
    if order is None or not order.shipments or order.delivered_at is not None:
        raise RefusedError(f"order {receipt} has no parcel on its way")
    c.orders.deliver(c.printify_shop, order.id, at=_printify_time(now))
    return "The carrier reported the parcel delivered."


def _require_order(c: Controls, receipt: int, status: str, refusal: str) -> PrintifyOrder:
    order = c.printify_order(receipt)
    if order is None or order.status != status:
        raise RefusedError(f"order {receipt} {refusal}")
    return order


def _printify_time(at: datetime) -> str:
    return at.astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S+00:00")


# ---------------------------------------------------------------------------
# Etsy


def review(c: Controls, receipt: int, *, rating: int, text: str, now: datetime) -> str:
    on_etsy = c.receipt(receipt)
    if not on_etsy.is_shipped or on_etsy.is_cancelled:
        raise RefusedError(f"order {receipt} can't be reviewed before it ships")
    if not 1 <= rating <= 5:  # noqa: PLR2004 -- Etsy's stars
        raise RefusedError("a review is 1 to 5 stars")
    first = on_etsy.transactions[0]
    shop_review = ShopReview(
        transaction_id=first.transaction_id,
        listing_id=first.listing_id,
        rating=rating,
        review=text.strip() or None,
        created_timestamp=int(now.timestamp()),
    )

    def add(records: SimRecords) -> None:
        if _reviewed(records, on_etsy):
            raise RefusedError(f"order {receipt} is already reviewed")
        records.reviews.append(shop_review.model_dump(mode="json"))

    c.state.apply(add)
    return f"The buyer left {rating} {'star' if rating == 1 else 'stars'}."


def cancel(c: Controls, receipt: int, *, now: datetime) -> str:
    """Etsy cancels the receipt; a stock order's Printify order is cancelled with it while
    Printify still lets it be (not once in production). A custom order's is the app's to
    cancel."""
    stamp = int(now.timestamp())

    def change(records: SimRecords) -> None:
        found = next((r for r in records.receipts if r.get("receipt_id") == receipt), None)
        if found is None:
            raise no_receipt(receipt)
        if Receipt.model_validate(found).is_shipped:
            raise RefusedError(f"order {receipt} has shipped; Etsy won't cancel it")
        found.update(status="Canceled", updated_timestamp=stamp)

    c.state.apply(change)
    order = c.printify_order(receipt)
    if order is None or is_custom(c.workspace, receipt):
        return "Etsy cancelled the order."
    if order.status not in CANCELLABLE:
        return f"Etsy cancelled the order; Printify won't cancel one {order.status}."
    c.orders.cancel_order(c.printify_shop, order.id)
    return "Etsy cancelled the order, and Printify's with it."


# ---------------------------------------------------------------------------
# The follow-ups' waits


@dataclass(frozen=True)
class _Wait:
    label: str
    hint: str
    by: timedelta
    """How far back the order's past moves for the wait to have just passed."""


def _waits(workspace: Workspace, receipt: int, now: datetime) -> list[Available]:
    order = OrderStore(workspace).load(receipt)
    f = FollowUp.of(order) if order is not None else None
    wait = _wait(f, workspace.capture_settings().follow_ups, now) if f else None
    return [Available("skip-wait", wait.label, wait.hint)] if wait else []


def _wait(f: FollowUp, settings: FollowUpsSettings, now: datetime) -> _Wait | None:
    """The follow-ups' running wait: the check-in's delay after delivery, the reply the check-in
    waits for, or a delivery never reported."""
    if f.cancelled_at is not None or f.review is not None:
        return None
    check_in = f.message("delivered")
    at = check_in_at(f, settings)
    if at is not None and now < at and not check_in.settled and settings.delivered.send:
        hint = "Moves the order back in time so the check-in is due now."
        return _Wait("Skip the check-in delay", hint, at - now + _JUST_PAST)
    sent = check_in.sent_at
    if sent is not None and now - sent <= REPLY_WAIT and not f.turns("follow_up"):
        hint = (
            f"Moves the order back {REPLY_WAIT.days} days past the check-in, "
            "so the buyer never replied."
        )
        return _Wait("Skip the reply wait", hint, REPLY_WAIT - (now - sent) + _JUST_PAST)
    if f.shipped_at is not None and f.delivered_at is None and now - f.shipped_at <= DELIVERY_WAIT:
        hint = (
            f"Moves the order back {DELIVERY_WAIT.days} days past the shipment, "
            "so no delivery was reported."
        )
        return _Wait(
            "Skip the delivery wait", hint, DELIVERY_WAIT - (now - f.shipped_at) + _JUST_PAST
        )
    return None


def _earlier(f: FollowUp, by: timedelta) -> FollowUp:
    """Everything that has happened to the order, moved back together, so its timeline still
    reads in order."""

    def back(at: datetime | None) -> datetime | None:
        return at - by if at is not None else None

    messages = {
        kind: state.model_copy(update={"sent_at": back(state.sent_at)})
        for kind, state in f.messages.items()
    }
    return f.model_copy(
        update={
            "ordered_at": f.ordered_at - by,
            "ship_by": back(f.ship_by),
            "ship_by_change": _change_earlier(f.ship_by_change, by),
            "shipped_at": back(f.shipped_at),
            "delivered_at": back(f.delivered_at),
            "parcels": [p.model_copy(update={"pushed_at": back(p.pushed_at)}) for p in f.parcels],
            "handled_at": back(f.handled_at),
            "messages": messages,
        }
    )


def _change_earlier(change: ShipByChange | None, by: timedelta) -> ShipByChange | None:
    if change is None:
        return None
    return ShipByChange(original=change.original - by, to=change.to - by, at=change.at - by)


def skip_wait(workspace: Workspace, receipt: int, *, now: datetime) -> str:
    settings = workspace.capture_settings().follow_ups
    store = OrderStore(workspace)
    order = store.load(receipt)
    found = FollowUp.of(order) if order is not None else None
    wait = _wait(found, settings, now) if found else None
    if wait is None:
        raise RefusedError(f"order {receipt} has no follow-up wait running")
    store.update(receipt, on_follow_up(lambda f: _earlier(f, wait.by)))
    return f"{wait.label}: done."
