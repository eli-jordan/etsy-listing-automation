"""Every order's timeline from its log and its conversation (ADR-0070, *Consequences*): a seeded
workspace, one regular order through its review and one custom order through shipping with its
follow-ups, built through the jobs and actions that record each fact, shows the entries the
order page showed when the follow-up's facts were derived from its fields, each message once."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups.sync import SyncSources, sync_follow_ups
from etsy_listings.core.application.orders.intake import take_in_receipts
from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.application.receipts import reports
from etsy_listings.core.application.receipts.reports import SentReport
from etsy_listings.core.application.receipts.timeline import receipt_timeline
from etsy_listings.core.clients.etsy.fakes import FakeEtsyReceiptClient, FakeEtsyReviewClient
from etsy_listings.core.clients.etsy.receipts import Receipt, ReceiptShipment, Transaction
from etsy_listings.core.clients.etsy.reviews import ShopReview
from etsy_listings.core.clients.printify.fakes import FakePrintifyOrderClient
from etsy_listings.core.clients.printify.orders import Order, OrderMetadata, Shipment
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.events import OrderPlaced
from etsy_listings.core.orders.model import Item, Parcel, new_event
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import (
    FIXTURE_LISTING,
    edit_listing,
    set_etsy_shop_id,
    set_follow_up_message,
    set_shop_id,
)

ETSY_SHOP = 67961328
PRINTIFY_SHOP = 28877318
REGULAR = 4270000001
CUSTOM = 4269902218
ORDERED = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)
MODEL = "nano-banana-2.1"
DELIVERED = "Printify reported it delivered"
CHOSE = "You chose to ask for a review before the buyer replied"
ASKED = "Would you leave a review?"


def _epoch(at: datetime) -> int:
    return int(at.timestamp())


def _at(days: float) -> datetime:
    return ORDERED + timedelta(days=days)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    set_etsy_shop_id(workspace_root, ETSY_SHOP)
    set_shop_id(workspace_root, PRINTIFY_SHOP)
    messages = {"proof": {"text": "Here's your proof"}}
    edit_listing(
        workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}], "messages": messages}
    )
    set_follow_up_message(workspace_root, "shipped", "It's on its way")
    set_follow_up_message(workspace_root, "delivered", "Did it arrive?")
    set_follow_up_message(workspace_root, "review-request", "Would you leave a review?")
    return Workspace.discover(root_override=workspace_root)


def _receipt(receipt_id: int, *, updated: datetime, **fields: object) -> Receipt:
    defaults: dict[str, object] = {
        "receipt_id": receipt_id,
        "status": "Paid",
        "is_paid": True,
        "name": "Sam Rivera",
        "buyer_user_id": 900,
        "created_timestamp": _epoch(ORDERED),
        "updated_timestamp": _epoch(updated),
        "transactions": (
            Transaction(
                transaction_id=5100000001, title="Duck Debugging Tee", quantity=2, listing_id=1
            ),
        ),
    }
    return Receipt.model_validate({**defaults, **fields})


def _printify(receipt_id: int, delivered: datetime) -> Order:
    return Order(
        id=f"po-{receipt_id}",
        status="fulfilled",
        metadata=OrderMetadata(shop_order_id=str(receipt_id)),
        created_at=f"{ORDERED:%Y-%m-%d %H:%M:%S}+00:00",
        shipments=(
            Shipment(
                carrier="usps",
                number="1Z999AA1",
                url="https://easyordertracking.aftership.com/1Z999AA1",
                delivered_at=f"{delivered:%Y-%m-%d %H:%M:%S}+00:00",
            ),
        ),
    )


def _review(transaction: int, *, rating: int, text: str | None, at: datetime) -> ShopReview:
    return ShopReview(
        transaction_id=transaction, rating=rating, review=text, created_timestamp=_epoch(at)
    )


def _no_photos(url: str) -> bytes:
    raise AssertionError(url)


def _send(
    workspace: Workspace, receipt: int, message: str, *, kind: str, text: str, at: datetime
) -> None:
    report = SentReport.model_validate(
        {"receipt": receipt, "message_id": message, "kind": kind, "text": text, "at": at}
    )
    reports.record_sent(workspace, report, now=at)


def _hear(workspace: Workspace, receipt: int, message: str, text: str, at: datetime) -> None:
    said = reports.CapturedMessage.model_validate(
        {"id": message, "sender": "buyer", "text": text, "at": at}
    )
    reports.record_captured(workspace, receipt, [said], at=at)


def _seed_regular(workspace: Workspace) -> None:
    etsy = FakeEtsyReceiptClient()
    printify = FakePrintifyOrderClient()
    reviews = FakeEtsyReviewClient()
    sources = SyncSources(orders=printify, reviews=reviews)

    def sync(now: datetime) -> None:
        take_in_receipts(workspace, etsy, fetch_photo=_no_photos, now=lambda: now)
        sync_follow_ups(workspace, sources, now=now)

    etsy.seed_receipt(ETSY_SHOP, _receipt(REGULAR, updated=_at(0)))
    sync(_at(0.1))
    shipment = ReceiptShipment(
        carrier_name="UPS", tracking_code="1Z999AA1", shipment_notification_timestamp=_epoch(_at(2))
    )
    shipped = _receipt(
        REGULAR, updated=_at(2), status="Completed", is_shipped=True, shipments=(shipment,)
    )
    etsy.seed_receipt(ETSY_SHOP, shipped)
    sync(_at(2.1))
    _send(workspace, REGULAR, "s1", kind="shipped", text="It's on its way", at=_at(2.2))
    printify.seed_order(PRINTIFY_SHOP, _printify(REGULAR, _at(5)))
    sync(_at(5.1))
    _send(workspace, REGULAR, "s2", kind="delivered", text="Did it arrive?", at=_at(6))
    actions.prepare_review_request(workspace, REGULAR, at=_at(7))
    _send(
        workspace,
        REGULAR,
        "s3",
        kind="review-request",
        text="Would you leave a review?",
        at=_at(7.1),
    )
    _hear(workspace, REGULAR, "m1", "Done, love it", _at(8))
    reviews.seed_review(ETSY_SHOP, _review(5100000001, rating=5, text="Lovely tee", at=_at(9)))
    sync(_at(9.1))


def _seed_custom(workspace: Workspace) -> None:
    store = OrderStore(workspace)
    order = CustomPart(
        receipt=CUSTOM, listing=FIXTURE_LISTING, variant=Variant(colour="Ivory", size="M")
    )
    fields = ReceiptFields(
        receipt=CUSTOM,
        ordered_at=ORDERED,
        buyer_first_name="Lena",
        items=[Item(transaction_id=5100000002, title="Pet Portrait Tee")],
    )
    placed = new_event(OrderPlaced(colour="Ivory", size="M", photos=1), ORDERED)
    transitions.intake(store, order, at=ORDERED, fields=fields, events=[placed])
    transitions.run_requested(store, CUSTOM, job="photo-check", at=ORDERED)
    transitions.photo_checked(store, CUSTOM, problem=None, at=ORDERED)
    versions = [Version(id="v1", model=MODEL, made_at=ORDERED)]
    store.update_custom(CUSTOM, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, CUSTOM, at=ORDERED, current="v1")
    settings = workspace.capture_settings().custom_designs
    _send(workspace, CUSTOM, "s1", kind="proof", text="Here's your proof", at=_at(1))
    _hear(workspace, CUSTOM, "m1", "Love it, print it", _at(1.5))
    transitions.reply_classified(
        store, CUSTOM, classification="approval", at=_at(1.6), settings=settings
    )
    transitions.print_file_ready(store, CUSTOM, at=_at(2))
    transitions.printify_status(store, CUSTOM, status="on_hold", printify_order_id="p1", at=_at(2))
    transitions.shipment(store, CUSTOM, parcel=Parcel(carrier="USPS", number="9400"), at=_at(4))
    _send(workspace, CUSTOM, "s2", kind="shipped", text="It's on its way", at=_at(4.1))
    printify = FakePrintifyOrderClient()
    printify.seed_order(PRINTIFY_SHOP, _printify(CUSTOM, _at(7)))
    reviews = FakeEtsyReviewClient()
    sources = SyncSources(printify, reviews)
    sync_follow_ups(workspace, sources, now=_at(7.1))
    _send(workspace, CUSTOM, "s3", kind="delivered", text="Did it arrive?", at=_at(8))
    _hear(workspace, CUSTOM, "m2", "It's perfect", _at(8.5))
    reviews.seed_review(ETSY_SHOP, _review(5100000002, rating=4, text=None, at=_at(10)))
    sync_follow_ups(workspace, sources, now=_at(10.1))


def _shown(workspace: Workspace, receipt: int) -> list[tuple[object, ...]]:
    found = receipts.load(workspace, receipt)
    assert found is not None
    return [
        (e.at, e.kind, e.who, e.icon, e.title, e.detail, e.message, e.tag)
        for e in receipt_timeline(workspace, found)
        if not e.hidden
    ]


def test_a_regular_order_through_its_review_shows_the_same_entries(workspace: Workspace) -> None:
    _seed_regular(workspace)

    assert _shown(workspace, REGULAR) == [
        (_at(0), "order", "Sam", "etsy", "Ordered", "×2", None, None),
        (_at(2), "status", "App", "app", "Shipped with UPS", "1Z999AA1", None, None),
        (
            _at(2.2),
            "seller_message",
            "You",
            "seller",
            None,
            None,
            "It's on its way",
            "Shipped note",
        ),
        (_at(5), "status", "App", "app", "Delivered", DELIVERED, None, None),
        (_at(6), "seller_message", "You", "seller", None, None, "Did it arrive?", "Check-in"),
        (_at(7), "seller_message", "You", "seller", CHOSE, None, None, None),
        (_at(7.1), "seller_message", "You", "seller", None, None, ASKED, "Review request"),
        (_at(8), "buyer_message", "Sam", "buyer", None, None, "Done, love it", None),
        (_at(9), "buyer_message", "Sam", "buyer", "Left a review ★★★★★", "Lovely tee", None, None),
    ]


def test_a_custom_order_shipped_with_follow_ups_shows_the_same_entries(
    workspace: Workspace,
) -> None:
    _seed_custom(workspace)

    assert _shown(workspace, CUSTOM) == [
        (ORDERED, "order", "Etsy", "etsy", "Order placed", "Ivory · M · 1 photo", None, None),
        (_at(1), "seller_message", "You", "seller", None, None, "Here's your proof", None),
        (_at(1.5), "buyer_message", "Lena", "buyer", None, None, "Love it, print it", None),
        (
            _at(4.1),
            "seller_message",
            "You",
            "seller",
            None,
            None,
            "It's on its way",
            "Shipped note",
        ),
        (_at(7), "status", "App", "app", "Delivered", DELIVERED, None, None),
        (_at(8), "seller_message", "You", "seller", None, None, "Did it arrive?", "Check-in"),
        (_at(8.5), "buyer_message", "Lena", "buyer", None, None, "It's perfect", None),
        (_at(10), "buyer_message", "Lena", "buyer", "Left a review ★★★★", None, None, None),
    ]
