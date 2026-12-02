"""What `FakeEtsyListingClient` does for custom listings beyond the replayed
cassettes: the measured behaviours a stage has to cope with, and refusals
where Etsy was never measured."""

from __future__ import annotations

from dataclasses import replace
from decimal import Decimal

import pytest

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.listings import (
    DraftListing,
    InventoryNotReadBackError,
    InventoryWrite,
    ProductWrite,
    PropertyChoice,
)
from etsy_listings.core.clients.etsy.models import ProcessingProfile, ProductionPartner
from etsy_listings.core.clients.etsy.personalization import PersonalizationQuestion
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.config.money import Money

SHOP_ID = 67961328
READINESS = 1513785863458
DRAFT = DraftListing(
    title="Custom pet portrait tee",
    description="Your pet, drawn for you.",
    price=Money(Decimal(299), "NOK"),
    quantity=999,
    taxonomy_id=482,
    who_made="someone_else",
    when_made="made_to_order",
    shipping_profile_id=315930439120,
    readiness_state_id=READINESS,
    production_partner_id=5785693,
)


def _fake() -> FakeEtsyListingClient:
    fake = FakeEtsyListingClient(
        production_partners=[ProductionPartner(production_partner_id=5785693)]
    )
    fake.seed_processing_profile(
        ProcessingProfile(
            readiness_state_id=READINESS,
            readiness_state="made_to_order",
            min_processing_days=2,
            max_processing_days=5,
        )
    )
    return fake


def _one_product(price: str, sku: str = "TEE-S") -> ProductWrite:
    return ProductWrite(
        sku=sku,
        choices=(PropertyChoice(62809790533, "Size", "S"),),
        price=Money(Decimal(price), "NOK"),
        quantity=999,
        readiness_state_id=READINESS,
    )


def test_an_unknown_production_partner_is_dropped_without_an_error() -> None:
    listing = _fake().create_draft_listing(SHOP_ID, replace(DRAFT, production_partner_id=123))

    assert listing.production_partners == ()


def test_a_price_meant_in_another_currency_reads_back_in_the_shops() -> None:
    fake = _fake()
    fake.currency = "USD"
    listing = fake.create_draft_listing(SHOP_ID, DRAFT)

    with pytest.raises(InventoryNotReadBackError, match="TEE-S"):
        fake.write_inventory(
            listing.listing_id,
            InventoryWrite(
                products=(_one_product("299"),), price_on_property=(), sku_on_property=()
            ),
        )


def test_prices_that_vary_need_a_property_to_vary_by() -> None:
    fake = _fake()
    listing = fake.create_draft_listing(SHOP_ID, DRAFT)
    inventory = InventoryWrite(
        products=(_one_product("299"), _one_product("339", sku="TEE-M")),
        price_on_property=(),
        sku_on_property=(62809790533,),
    )

    with pytest.raises(EtsyApiError, match="price must be consistent across all products"):
        fake.write_inventory(listing.listing_id, inventory)


def test_writes_to_a_listing_the_fake_never_saw_are_refused_as_unmeasured() -> None:
    fake = _fake()
    inventory = InventoryWrite(products=(), price_on_property=(), sku_on_property=())
    question = PersonalizationQuestion(question_type="text_input", question_text="Name")

    with pytest.raises(ValueError, match="unmeasured"):
        fake.write_inventory(1, inventory)
    with pytest.raises(ValueError, match="unmeasured"):
        fake.update_personalization(SHOP_ID, 1, [question])
    with pytest.raises(ValueError, match="unmeasured"):
        fake.create_draft_listing(SHOP_ID, replace(DRAFT, readiness_state_id=1))
