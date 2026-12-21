"""A fake buyer's checkout: a paid Etsy receipt shaped as Etsy sends one (spike 1's shape: size
and colour variations, and on a custom listing one property-54 variation per answer, the photo
as an upload URL), kept for the fake receipt client, and the conversation it opens."""

from __future__ import annotations

import io
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from html import escape
from typing import Final, Literal

from PIL import Image, UnidentifiedImageError

from etsy_listings.core.application.simulator.clients import upload_url
from etsy_listings.core.application.simulator.shop import ShopListing, shop_listing
from etsy_listings.core.application.simulator.stand_in import approve_with_stand_in
from etsy_listings.core.application.simulator.state import (
    SimConversation,
    SimRecords,
    SimulatorState,
)
from etsy_listings.core.clients.etsy.receipts import (
    PERSONALIZATION_PROPERTY_ID,
    Receipt,
    Transaction,
    TransactionVariation,
)
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.garment_shape.facts import COLOUR_PROPERTY, SIZE_PROPERTY
from etsy_listings.core.orders.model import Variant
from etsy_listings.core.workspace.workspace import Workspace

Country = Literal["GB", "US"]


@dataclass(frozen=True)
class Address:
    city: str
    state: str | None
    zip: str
    country: str
    first_line: str = "1 Simulator Street"


ADDRESSES: Final[dict[Country, Address]] = {
    "GB": Address(city="Leeds", state=None, zip="LS1 1AA", country="United Kingdom"),
    "US": Address(city="Portland", state="OR", zip="97201", country="United States"),
}
SHIP_WITHIN: Final = timedelta(days=5)


@dataclass(frozen=True)
class Purchase:
    listing: str
    buyer: str
    country: Country
    colour: str
    size: str
    answers: dict[str, str] = field(default_factory=dict)
    """Question id → the text or choice answered."""
    photos: dict[str, bytes] = field(default_factory=dict)
    """Photo question id → the image the buyer uploaded."""
    note: str | None = None
    stand_in: bool = False
    """The custom order skips its design (``stand_in.approve``), so it needs no photo."""


def place(
    workspace: Workspace,
    state: SimulatorState,
    purchase: Purchase,
    *,
    base_url: str,
    now: datetime,
) -> int:
    """The new receipt's id. Nothing is taken in here, the next intake run reads it, unless
    the design is skipped: then the order is made at once, approved with a stand-in, before
    the receipt is recorded, so a receipts run going at the time (the one at start-up) can't
    take it in as well."""
    listing = shop_listing(workspace, purchase.listing)
    _check_variant(listing, purchase)
    photos = {
        question: upload_url(base_url, state.save_upload(_as_jpeg(image), ".jpg"))
        for question, image in purchase.photos.items()
    }
    variations = (
        TransactionVariation(
            property_id=SIZE_PROPERTY, formatted_name="Size", formatted_value=purchase.size
        ),
        TransactionVariation(
            property_id=COLOUR_PROPERTY, formatted_name="Colour", formatted_value=purchase.colour
        ),
        *_answers(listing, purchase, photos),
    )

    def reserve(records: SimRecords) -> int:
        records.next_receipt += 1
        return records.next_receipt - 1

    def record(records: SimRecords, receipt_id: int) -> None:
        stamp = int(now.timestamp())
        transaction = Transaction(
            transaction_id=receipt_id * 10 + 1,
            listing_id=listing.etsy_listing_id,
            title=escape(listing.title),
            quantity=1,
            expected_ship_date=int((now + SHIP_WITHIN).timestamp()),
            variations=variations,
        )
        address = ADDRESSES[purchase.country]
        receipt = Receipt(
            receipt_id=receipt_id,
            status="Paid",
            is_paid=True,
            name=purchase.buyer,
            country_iso=purchase.country,
            first_line=address.first_line,
            city=address.city,
            state=address.state,
            zip=address.zip,
            message_from_buyer=purchase.note or None,
            created_timestamp=stamp,
            updated_timestamp=stamp,
            transactions=(transaction,),
        )
        records.receipts.append(receipt.model_dump(mode="json"))
        records.conversations.append(
            SimConversation(
                receipt=receipt_id,
                buyer=purchase.buyer,
                place=f"{address.city}, {address.country}",
                checkout_note=purchase.note or None,
                created_at=now,
            )
        )

    receipt = state.apply(reserve)
    if purchase.stand_in and listing.custom:
        approve_with_stand_in(
            workspace,
            receipt,
            listing,
            buyer=purchase.buyer,
            variant=Variant(colour=purchase.colour, size=purchase.size),
            answers=dict(purchase.answers),
            ship_by=now + SHIP_WITHIN,
            now=now,
        )
    state.apply(lambda records: record(records, receipt))
    return receipt


def _check_variant(listing: ShopListing, purchase: Purchase) -> None:
    if not purchase.buyer.strip():
        raise RefusedError("the buyer needs a name")
    if listing.variants and not any(
        v.colour == purchase.colour and v.size == purchase.size for v in listing.variants
    ):
        raise RefusedError(f"{listing.name} has no {purchase.colour} in {purchase.size} on Etsy")
    missing = [
        q.label
        for q in listing.questions
        if q.required
        and not (purchase.answers.get(q.id) or purchase.photos.get(q.id))
        and not (purchase.stand_in and q.type == "photo")
    ]
    if missing:
        raise RefusedError(f"required questions unanswered: {', '.join(missing)}")


def _answers(
    listing: ShopListing, purchase: Purchase, photos: dict[str, str]
) -> list[TransactionVariation]:
    answered: list[TransactionVariation] = []
    for question in listing.questions:
        url = photos.get(question.id)
        text = (purchase.answers.get(question.id) or "").strip()
        if question.type == "photo" and url:
            answered.append(_variation(question.etsy_id, question.label, url, "image/jpeg"))
        elif question.type != "photo" and text:
            answered.append(_variation(question.etsy_id, question.label, text, None))
    return answered


def _variation(
    etsy_id: int | None, label: str, value: str, mime_type: str | None
) -> TransactionVariation:
    return TransactionVariation(
        property_id=PERSONALIZATION_PROPERTY_ID,
        question_id=etsy_id,
        formatted_name=label,
        formatted_value=value,
        mime_type=mime_type,
    )


def _as_jpeg(image: bytes) -> bytes:
    """Etsy re-encodes every upload as JPEG (spike 1), and intake saves it as one."""
    try:
        with Image.open(io.BytesIO(image)) as opened:
            converted = opened.convert("RGB")
    except (UnidentifiedImageError, OSError) as exc:
        raise RefusedError("the photo is not an image") from exc
    out = io.BytesIO()
    converted.save(out, format="JPEG", quality=92)
    return out.getvalue()
