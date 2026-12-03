"""Contract layer for building a custom listing on Etsy: the draft, the 3 to 7
day processing profile, and size x colour inventory written then read back.

Cassettes are spike 8's draft 4630158848 (2026-12-01): its create response,
the shop's processing profiles and the 15-product inventory read after the
write (plan P4). The profile-create answer was not recorded, since the spike
did not create one; it is the list row's shape with the 3 to 7 day values.
The refusal texts are spike 8's, quoted in its findings. ``properties-read`` is
the attributes Printify's sync set on the shop's listing 4626428931, read by e2e
run 47074747602 (2026-12-03); Etsy's answer to one property's write was not
recorded, so the replay answers with that read's row.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from decimal import Decimal
from urllib.parse import parse_qs

import httpx
import pytest

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.listings import (
    AttributeWrite,
    DraftListing,
    EtsyCustomListingClient,
    HttpEtsyListingClient,
    InventoryNotReadBackError,
    InventoryWrite,
    ProductWrite,
    PropertyChoice,
    ensure_processing_profile,
)
from etsy_listings.core.clients.etsy.models import ProcessingProfile, ProductionPartner
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.config.money import Money

from tests.support.etsy_cassettes import cassette
from tests.support.http import etsy_transport

SHOP_ID = 67961328
LISTING_ID = 4630158848
PARTNER = 5785693
READINESS = 1513785863458
SIZE, COLOUR = 513, 514
MATERIAL = AttributeWrite(property_id=148789511893, value_ids=(102,), values=("Cotton",))
PRICES = {"S": "299", "M": "299", "L": "299", "XL": "299", "2X": "339"}

DRAFT = DraftListing(
    title="SPIKE custom listing - safe to delete",
    description=(
        "Throwaway technical spike for an API-built custom listing. Safe to delete. Not for sale."
    ),
    price=Money(Decimal(299), "NOK"),
    quantity=999,
    taxonomy_id=482,
    who_made="someone_else",
    when_made="made_to_order",
    shipping_profile_id=315930439120,
    readiness_state_id=READINESS,
    production_partner_id=PARTNER,
    return_policy_id=1513785862328,
)


def _inventory(prices: dict[str, str] = PRICES, **on_property: tuple[int, ...]) -> InventoryWrite:
    products = tuple(
        ProductWrite(
            sku=f"SPIKE-{size}-{colour}",
            choices=(
                PropertyChoice(SIZE, "Clothing sizes", size),
                PropertyChoice(COLOUR, "Color", colour),
            ),
            price=Money(Decimal(prices[size]), "NOK"),
            quantity=999,
            readiness_state_id=READINESS,
        )
        for size in PRICES
        for colour in ("Black", "Pepper", "Ivory")
    )
    both = (SIZE, COLOUR)
    return InventoryWrite(
        products=products,
        price_on_property=on_property.get("price_on_property", both),
        sku_on_property=on_property.get("sku_on_property", both),
    )


# ---------------------------------------------------------------- HTTP only


def test_a_draft_is_created_with_spike_8s_form_body() -> None:
    """Price in major units of the shop currency; the one production partner
    as a single value, since repeated form keys keep only the last."""
    seen: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"] = request.url.path
        seen["form"] = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        return httpx.Response(201, json=cassette("draft-created.json"))

    listing = HttpEtsyListingClient(etsy_transport(handler)).create_draft_listing(SHOP_ID, DRAFT)

    assert seen["path"] == f"/v3/application/shops/{SHOP_ID}/listings"
    assert seen["form"] == {
        "title": DRAFT.title,
        "description": DRAFT.description,
        "price": "299.00",
        "quantity": "999",
        "taxonomy_id": "482",
        "who_made": "someone_else",
        "when_made": "made_to_order",
        "is_supply": "false",
        "should_auto_renew": "false",
        "shipping_profile_id": "315930439120",
        "readiness_state_id": str(READINESS),
        "production_partner_ids": str(PARTNER),
        "return_policy_id": "1513785862328",
    }
    assert (listing.listing_id, listing.state) == (LISTING_ID, "draft")
    assert [p.production_partner_id for p in listing.production_partners] == [PARTNER]


def test_inventory_is_put_as_json_then_read_back() -> None:
    seen: list[tuple[str, str]] = []
    body: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.path))
        if request.method == "PUT":
            body.update(json.loads(request.content))
        return httpx.Response(200, json=cassette("inventory-read.json"))

    HttpEtsyListingClient(etsy_transport(handler)).write_inventory(LISTING_ID, _inventory())

    path = f"/v3/application/listings/{LISTING_ID}/inventory"
    assert seen == [("PUT", path), ("GET", path)]
    assert body["products"][0] == {
        "sku": "SPIKE-S-Black",
        "property_values": [
            {"property_id": SIZE, "property_name": "Clothing sizes", "values": ["S"]},
            {"property_id": COLOUR, "property_name": "Color", "values": ["Black"]},
        ],
        "offerings": [
            {"price": 299.0, "quantity": 999, "is_enabled": True, "readiness_state_id": READINESS}
        ],
    }
    assert (body["price_on_property"], body["sku_on_property"]) == ([SIZE, COLOUR], [SIZE, COLOUR])
    assert (body["quantity_on_property"], body["readiness_state_on_property"]) == ([], [])


def test_an_attribute_is_put_as_json_to_its_shop_scoped_property() -> None:
    """JSON rather than the documented form, so a value holding a comma stays one value."""
    seen: list[tuple[str, str]] = []
    body: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.path))
        body.update(json.loads(request.content))
        return httpx.Response(200, json=_property_row(MATERIAL.property_id))

    written = HttpEtsyListingClient(etsy_transport(handler)).update_listing_property(
        SHOP_ID, LISTING_ID, MATERIAL
    )

    path = f"/v3/application/shops/{SHOP_ID}/listings/{LISTING_ID}/properties/148789511893"
    assert seen == [("PUT", path)]
    assert body == {"value_ids": [102], "values": ["Cotton"]}
    assert (written.property_name, written.values) == ("Material multi", ("Cotton",))


def test_a_listings_attributes_are_read_from_its_shop_scoped_path() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.path)
        return httpx.Response(200, json=cassette("properties-read.json"))

    read = HttpEtsyListingClient(etsy_transport(handler)).get_listing_properties(
        SHOP_ID, LISTING_ID
    )

    assert seen == [f"/v3/application/shops/{SHOP_ID}/listings/{LISTING_ID}/properties"]
    assert {p.property_name: p.values for p in read} == {
        "Neckline": ("Crew",),
        "Material multi": ("Cotton",),
        "Sleeve length": ("Short sleeve",),
    }


def test_an_inventory_that_reads_back_differently_is_reported() -> None:
    """Etsy accepted an integer price of 29900 as 29,900 NOK without an
    error (spike 8); only reading back catches a write it understood differently."""
    read = cassette("inventory-read.json")
    read["products"][0]["offerings"][0]["price"]["amount"] = 2990000

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=read)

    client = HttpEtsyListingClient(etsy_transport(handler))
    with pytest.raises(InventoryNotReadBackError, match="SPIKE-S-Black"):
        client.write_inventory(LISTING_ID, _inventory())


def test_a_profile_another_deploy_created_meanwhile_is_found_after_the_conflict() -> None:
    """Etsy answers 409 when a matching profile exists (its reference)."""
    created = cassette("processing-profile-created.json")
    lists = [{"count": 0, "results": []}, {"count": 1, "results": [created]}]

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(409, json={"error": "A matching definition exists"})
        return httpx.Response(200, json=lists.pop(0))

    client = HttpEtsyListingClient(etsy_transport(handler))
    profile = ensure_processing_profile(client, SHOP_ID)

    assert profile.readiness_state_id == created["readiness_state_id"]


@pytest.mark.parametrize("status", [204, 404])
def test_deleting_a_listing_calls_etsy_and_a_gone_listing_is_no_error(status: int) -> None:
    """ADR-0064: a custom listing has no Printify product whose deletion
    cascades, so delete calls Etsy. Etsy's reference answers 204; a listing
    already gone is the outcome that was asked for. Not recorded by a spike."""
    seen: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.path))
        if status == 404:
            return httpx.Response(404, json={"error": "Listing not found"})
        return httpx.Response(204)

    HttpEtsyListingClient(etsy_transport(handler)).delete_listing(LISTING_ID)

    assert seen == [("DELETE", f"/v3/application/listings/{LISTING_ID}")]


def test_the_listing_client_writes_personalization_through_the_same_transport() -> None:
    """The deploy engine reaches every Etsy write through one client."""
    seen: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.path))
        return httpx.Response(200, json=cassette("personalization-read.json"))

    client = HttpEtsyListingClient(etsy_transport(handler))
    questions = client.get_personalization(LISTING_ID)
    client.update_personalization(SHOP_ID, LISTING_ID, questions)

    assert questions
    assert seen == [
        ("GET", f"/v3/application/listings/{LISTING_ID}/personalization"),
        ("POST", f"/v3/application/shops/{SHOP_ID}/listings/{LISTING_ID}/personalization"),
    ]


# ------------------------------------------------- shared with the fake


def _property_row(property_id: int) -> dict:
    rows = cassette("properties-read.json")["results"]
    return next(row for row in rows if row["property_id"] == property_id)


def _replaying_properties(request: httpx.Request) -> httpx.Response:
    if request.method == "PUT":
        return httpx.Response(200, json=_property_row(int(request.url.path.rsplit("/", 1)[1])))
    return httpx.Response(200, json=cassette("properties-read.json"))


def _replaying_etsy(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    if "/properties" in path:
        return _replaying_properties(request)
    if path.endswith("/readiness-state-definitions"):
        if request.method == "POST":
            return httpx.Response(201, json=cassette("processing-profile-created.json"))
        return httpx.Response(200, json=cassette("processing-profiles.json"))
    if path.endswith("/listings"):
        return httpx.Response(201, json=cassette("draft-created.json"))
    if request.method == "PUT" and '"price_on_property":[513]' in request.content.decode():
        return httpx.Response(400, json={"error": ON_PROPERTY_REFUSAL})
    return httpx.Response(200, json=cassette("inventory-read.json"))


ON_PROPERTY_REFUSAL = (
    "price_on_property: unsupported number of property IDs. Supports only zero or all 2 "
    "variation properties, as at least one *_on_property field is linked to all 2 properties."
)


def _http() -> EtsyCustomListingClient:
    return HttpEtsyListingClient(etsy_transport(_replaying_etsy))


def _fake() -> EtsyCustomListingClient:
    fake = FakeEtsyListingClient(
        production_partners=[ProductionPartner(production_partner_id=PARTNER)]
    )
    for row in cassette("processing-profiles.json")["results"]:
        fake.seed_processing_profile(ProcessingProfile.model_validate(row))
    return fake


@pytest.fixture(params=[_http, _fake], ids=["http", "fake"])
def client(request: pytest.FixtureRequest) -> EtsyCustomListingClient:
    factory: Callable[[], EtsyCustomListingClient] = request.param
    return factory()


def test_a_created_draft_names_its_production_partner(client: EtsyCustomListingClient) -> None:
    listing = client.create_draft_listing(SHOP_ID, DRAFT)

    assert listing.state == "draft"
    assert [p.production_partner_id for p in listing.production_partners] == [PARTNER]
    assert (listing.processing_min, listing.processing_max) == (2, 5)


def test_the_3_to_7_day_profile_is_created_when_the_shop_lacks_it(
    client: EtsyCustomListingClient,
) -> None:
    """The shop had only its 2 to 5 day profile (spike 8)."""
    profile = ensure_processing_profile(client, SHOP_ID)

    assert (profile.readiness_state, profile.min_processing_days) == ("made_to_order", 3)
    assert profile.max_processing_days == 7
    assert profile.readiness_state_id != READINESS


def test_an_existing_profile_is_found_rather_than_created(client: EtsyCustomListingClient) -> None:
    profile = ensure_processing_profile(client, SHOP_ID, min_days=2, max_days=5)

    assert profile.readiness_state_id == READINESS


def test_written_inventory_reads_back_with_etsys_own_value_ids(
    client: EtsyCustomListingClient,
) -> None:
    """Etsy gives each size a listing-level value id, not the taxonomy's, so
    the read-back compares values rather than ids."""
    listing = client.create_draft_listing(SHOP_ID, DRAFT)

    inventory = client.write_inventory(listing.listing_id, _inventory())

    assert len(inventory.products) == 15
    by_sku = {p.sku: p for p in inventory.products}
    offering = by_sku["SPIKE-2X-Ivory"].offerings[0]
    assert offering.price is not None
    assert offering.price.to_money() == Money(Decimal(339), "NOK")
    assert offering.readiness_state_id == READINESS
    [size, colour] = by_sku["SPIKE-S-Black"].property_values
    assert (size.values, colour.values) == (("S",), ("Black",))
    assert size.value_ids
    assert size.value_ids != (2137,)


def test_a_price_on_one_of_two_linked_properties_is_refused(
    client: EtsyCustomListingClient,
) -> None:
    listing = client.create_draft_listing(SHOP_ID, DRAFT)

    with pytest.raises(EtsyApiError) as refused:
        client.write_inventory(listing.listing_id, _inventory(price_on_property=(SIZE,)))

    assert refused.value.status_code == 400
    assert refused.value.error == ON_PROPERTY_REFUSAL


def test_a_deleted_draft_is_gone() -> None:
    fake = _fake()
    assert isinstance(fake, FakeEtsyListingClient)
    listing = fake.create_draft_listing(SHOP_ID, DRAFT)

    fake.delete_listing(listing.listing_id)

    assert fake.get_listing(listing.listing_id) is None


def test_a_written_attribute_reads_back_with_its_values(client: EtsyCustomListingClient) -> None:
    listing = client.create_draft_listing(SHOP_ID, DRAFT)

    written = client.update_listing_property(SHOP_ID, listing.listing_id, MATERIAL)

    read = {p.property_id: p for p in client.get_listing_properties(SHOP_ID, listing.listing_id)}
    assert (written.value_ids, written.values) == ((102,), ("Cotton",))
    assert read[MATERIAL.property_id].values == ("Cotton",)
