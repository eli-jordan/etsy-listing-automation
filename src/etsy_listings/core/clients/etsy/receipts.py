"""A shop's receipts: the orders custom listings take, and their tracking.

Shapes are spike 1 and 2's real test order (spike report, *Spikes 1 and 2*):
each photo upload slot is its own property-54 variation with a public
``i.etsystatic.com`` JPEG URL, a text answer is a property-54 variation with
the text as its value, ``buyer_email`` is null, and the address is complete.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

from pydantic import BaseModel, ConfigDict, field_validator

from etsy_listings.core.clients.etsy.models import InventoryPropertyValue
from etsy_listings.core.clients.etsy.transport import Transport, results_of

PERSONALIZATION_PROPERTY_ID = 54
"""The property every personalization answer arrives under, photo or text."""

PAGE_SIZE = 100
"""Etsy's ceiling on ``limit`` for ``getShopReceipts``."""

CANCELLED_STATUSES = frozenset({"canceled", "fully refunded"})
"""Etsy's receipt statuses for an order that will not be made. A partial refund still
is."""


class TransactionVariation(BaseModel):
    """One choice on a transaction: a variation (size, colour) or a
    personalization answer. A photo answer is one variation per upload slot,
    labelled by ``formatted_name``, all carrying the question's id."""

    model_config = ConfigDict(extra="ignore", frozen=True)

    property_id: int
    value_id: int | None = None
    formatted_name: str = ""
    formatted_value: str = ""
    question_id: int | None = None
    mime_type: str | None = None

    @property
    def is_personalization(self) -> bool:
        return self.property_id == PERSONALIZATION_PROPERTY_ID

    @property
    def photo_url(self) -> str | None:
        """The upload's URL. Etsy re-encodes every upload as JPEG and refuses
        HEIC at upload, so the URL is always a JPEG; it downloads without
        credentials."""
        if self.is_personalization and self.mime_type is not None:
            return self.formatted_value
        return None


def _text(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _null_is_empty(value: object) -> object:
    return () if value is None else value


class Transaction(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    transaction_id: int
    title: str = ""
    listing_id: int | None = None
    product_id: int | None = None
    sku: str | None = None
    quantity: int = 1
    expected_ship_date: int | None = None
    variations: tuple[TransactionVariation, ...] = ()
    product_data: tuple[InventoryPropertyValue, ...] = ()
    """The product's size and colour. ``null`` once the receipt has shipped
    (spike 2's response)."""

    _variations = field_validator("variations", "product_data", mode="before")(_null_is_empty)

    @property
    def personalization_answers(self) -> tuple[TransactionVariation, ...]:
        return tuple(v for v in self.variations if v.is_personalization)

    @property
    def photo_answers(self) -> tuple[TransactionVariation, ...]:
        return tuple(v for v in self.variations if v.photo_url is not None)


class ReceiptShipment(BaseModel):
    model_config = ConfigDict(extra="ignore", frozen=True)

    receipt_shipping_id: int | None = None
    carrier_name: str | None = None
    tracking_code: str | None = None
    shipment_notification_timestamp: int | None = None


class Receipt(BaseModel):
    """A purchase. ``status`` is as Etsy capitalises it (``Paid``,
    ``Completed``), not as its reference lists the enum."""

    model_config = ConfigDict(extra="ignore", frozen=True)

    receipt_id: int
    status: str
    is_paid: bool = False
    is_shipped: bool = False
    buyer_user_id: int | None = None
    buyer_email: str | None = None
    """Always null for this app (spike 1)."""
    name: str = ""
    """Who it ships to, as the address names them: on a gift, the recipient."""
    is_gift: bool | None = None
    first_line: str = ""
    second_line: str | None = None
    city: str = ""
    state: str | None = None
    zip: str = ""
    country_iso: str = ""
    formatted_address: str = ""
    message_from_buyer: str | None = None
    created_timestamp: int | None = None
    updated_timestamp: int | None = None
    transactions: tuple[Transaction, ...] = ()
    shipments: tuple[ReceiptShipment, ...] = ()

    _lists = field_validator("transactions", "shipments", mode="before")(_null_is_empty)

    @property
    def is_cancelled(self) -> bool:
        return self.status.casefold() in CANCELLED_STATUSES


@dataclass(frozen=True)
class ShipmentRequest:
    tracking_code: str
    carrier_name: str
    """A name Etsy recognises, or ``other``, which loses the carrier's
    tracking states (spike 9)."""
    note_to_buyer: str | None = None
    send_bcc: bool = False

    def body(self) -> dict[str, Any]:
        body: dict[str, Any] = {
            "tracking_code": self.tracking_code,
            "carrier_name": self.carrier_name,
            "send_bcc": self.send_bcc,
        }
        if self.note_to_buyer is not None:
            body["note_to_buyer"] = self.note_to_buyer
        return body


@dataclass(frozen=True)
class AccountName:
    first: str | None
    full: str | None


class EtsyReceiptClient(Protocol):
    def receipts_changed_since(self, shop_id: int, since: int) -> list[Receipt]: ...

    def get_receipt(self, shop_id: int, receipt_id: int) -> Receipt:
        """One receipt as it is now: the address an order ships to, and the
        shipments already posted. A receipt outside the shop is a 404
        ``EtsyApiError``."""
        ...

    def create_receipt_shipment(
        self, shop_id: int, receipt_id: int, shipment: ShipmentRequest
    ) -> Receipt: ...

    def buyer_name(self, user_id: int) -> AccountName:
        """The name on a buyer's Etsy account, which may differ from the receipt's ship-to
        name (a gift). Needs ``email_r``."""
        ...


class HttpEtsyReceiptClient:
    def __init__(self, transport: Transport, *, page_size: int = PAGE_SIZE) -> None:
        self._transport = transport
        self._page_size = page_size

    def receipts_changed_since(self, shop_id: int, since: int) -> list[Receipt]:
        """Every receipt modified at or after ``since`` (epoch seconds).

        Etsy lists newest first, so a receipt changed while the pages are
        read pushes earlier rows onto the next page: one seen twice is kept
        once, at its first position."""
        found: dict[int, Receipt] = {}
        offset = 0
        while True:
            body: Any = self._transport.get(
                f"/v3/application/shops/{shop_id}/receipts",
                params={"min_last_modified": since, "limit": self._page_size, "offset": offset},
            ).json()
            rows = results_of(body)
            for row in rows:
                receipt = Receipt.model_validate(row)
                found.setdefault(receipt.receipt_id, receipt)
            offset += len(rows)
            total = body.get("count") if isinstance(body, dict) else None
            if len(rows) < self._page_size or not isinstance(total, int) or offset >= total:
                return list(found.values())

    def get_receipt(self, shop_id: int, receipt_id: int) -> Receipt:
        response = self._transport.get(f"/v3/application/shops/{shop_id}/receipts/{receipt_id}")
        return Receipt.model_validate(response.json())

    def buyer_name(self, user_id: int) -> AccountName:
        body: Any = self._transport.get(f"/v3/application/users/{user_id}").json()
        account = body if isinstance(body, dict) else {}
        first, last = (_text(account.get(key)) for key in ("first_name", "last_name"))
        return AccountName(first=first or None, full=f"{first} {last}".strip() or None)

    def create_receipt_shipment(
        self, shop_id: int, receipt_id: int, shipment: ShipmentRequest
    ) -> Receipt:
        """Post tracking. Etsy completes the receipt and emails the buyer
        (spike 2). A receipt outside the shop is a 404 ``EtsyApiError``."""
        response = self._transport.post(
            f"/v3/application/shops/{shop_id}/receipts/{receipt_id}/tracking",
            json=shipment.body(),
        )
        return Receipt.model_validate(response.json())
