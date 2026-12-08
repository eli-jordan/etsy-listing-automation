"""The receipt's own facts on its order (ADR-0070, *One intake*): the receipts job
(``orders/intake.py``) records every paid receipt's items, ship-by, shipment, parcels and
cancellation here, making the order when there is none. Written only when they change, so
reading a receipt twice writes nothing."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from functools import partial

from etsy_listings.core.clients.etsy.receipts import Receipt, Transaction
from etsy_listings.core.config.follow_ups import SHIPPED_TOO_LATE, FollowUpKind
from etsy_listings.core.engine.status import remote_ids
from etsy_listings.core.follow_ups.model import FollowUp, Item, Parcel, SentOrSkipped, on_follow_up
from etsy_listings.core.follow_ups.tracking import carrier_tracking_url
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace


def record_receipt(
    store: OrderStore, receipt: Receipt, *, listings: dict[int, str], now: datetime
) -> None:
    """The receipt's own facts on its order, made when there is none. Written only when they
    change, so reading a receipt twice writes nothing."""
    store.upsert(
        receipt.receipt_id,
        create=lambda: _new(receipt, now).onto(None),
        change=on_follow_up(partial(_from_receipt, receipt=receipt, now=now, listings=listings)),
    )


def listing_names_by_id(workspace: Workspace) -> dict[int, str]:
    """Each deployed workspace listing by its Etsy listing id."""
    found: dict[int, str] = {}
    for name in workspace.listing_names():
        etsy_id, _ = remote_ids(workspace, name)
        if etsy_id is not None:
            found[etsy_id] = name
    return found


def _new(receipt: Receipt, now: datetime) -> FollowUp:
    return FollowUp(
        receipt=receipt.receipt_id,
        ordered_at=_epoch(receipt.created_timestamp) or now,
        buyer_first_name=receipt.name.split()[0] if receipt.name.strip() else None,
        buyer_user_id=receipt.buyer_user_id,
    )


def _from_receipt(
    f: FollowUp,
    *,
    receipt: Receipt,
    now: datetime,
    listings: dict[int, str],
) -> FollowUp:
    items = [
        Item(
            transaction_id=t.transaction_id,
            listing_id=t.listing_id,
            listing=listings.get(t.listing_id) if t.listing_id is not None else None,
            title=t.title,
            variant=_variant(t),
            quantity=t.quantity,
        )
        for t in receipt.transactions
    ]
    update: dict[str, object] = {"items": items or f.items}
    ship_by = min((s for t in receipt.transactions if (s := t.expected_ship_date)), default=None)
    if ship_by is not None:
        update["ship_by"] = _epoch(ship_by)
    if receipt.is_cancelled and f.cancelled_at is None:
        update["cancelled_at"] = now
        update["printify_approval_url"] = None
    update["parcels"] = _parcels(f.parcels, receipt)
    found = f.model_copy(update=update)
    if receipt.is_shipped and f.shipped_at is None:
        shipped_at = _shipped_at(receipt) or now
        found = found.model_copy(update={"shipped_at": shipped_at, "printify_approval_url": None})
        found = skip_late(found, "shipped", shipped_at, SHIPPED_TOO_LATE, now)
    return found


def _variant(t: Transaction) -> str | None:
    """Size and colour as Etsy shows them; personalization answers stay with custom orders."""
    chosen = [v.formatted_value for v in t.variations if not v.is_personalization]
    return " · ".join(v for v in chosen if v) or None


def _parcels(known: list[Parcel], receipt: Receipt) -> list[Parcel]:
    parcels = list(known)
    numbers = {p.number for p in parcels}
    for shipment in receipt.shipments:
        number = (shipment.tracking_code or "").strip()
        if not number or number in numbers:
            continue
        carrier = (shipment.carrier_name or "").strip()
        parcels.append(
            Parcel(number=number, carrier=carrier, url=carrier_tracking_url(carrier, number))
        )
        numbers.add(number)
    return parcels


def _shipped_at(receipt: Receipt) -> datetime | None:
    stamps = [s.shipment_notification_timestamp for s in receipt.shipments]
    first = min((stamp for stamp in stamps if stamp), default=None)
    return _epoch(first) or _epoch(receipt.updated_timestamp)


def skip_late(
    f: FollowUp, kind: FollowUpKind, at: datetime, limit: timedelta, now: datetime
) -> FollowUp:
    """The app learned of the shipment or delivery too late for ``kind`` to make sense."""
    if now - at <= limit or f.message(kind).settled:
        return f
    return f.with_message(kind, SentOrSkipped(skipped="late"))


def _epoch(stamp: int | None) -> datetime | None:
    return datetime.fromtimestamp(stamp, UTC) if stamp else None
