"""A custom listing deployed by the app to a real Etsy draft in the seller's shop, read back
field by field, compared with one of the shop's Printify-created listings, then ordered from.
``-m e2e``, skipped by default.

**Real:** Etsy (the draft, its inventory, questions and photo, and the 3 to 7 day processing
profile when the shop lacks one), the Printify catalog, the print file upload and a Printify
product. **Faked:** the Etsy receipt (Etsy has no test orders), the ``t3`` design agent, the
upscaler binary (it needs a Vulkan GPU) and, by default, the Printify order: Printify can't
delete an order, only cancel it, so every real one stays in the shop's order list. The default
run creates the product the order would make, from the exact spec the app sends.

``E2E_REAL_PRINTIFY_ORDER=1`` sends the order for real instead: on hold, to a recipient named
as a test, read back and cancelled at once. Nothing here calls ``send_to_production``.

Teardown runs whatever step failed: cancel the order, delete the Printify products, delete the
Etsy draft, and delete the processing profile if this run created it."""

from __future__ import annotations

import json
import os
import random
import shutil
import time
import uuid
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx
import pytest
import yaml

from etsy_listings.core import connections
from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version, photo_crop
from etsy_listings.core.clients.etsy import HttpEtsyListingClient
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.clients.etsy.transport import Transport as EtsyTransport
from etsy_listings.core.clients.printify import (
    CatalogClient,
    HttpCatalogClient,
    HttpPrintifyClient,
    PrintifyApiError,
    ShippingAddress,
    resolve_blueprint,
    resolve_print_provider,
)
from etsy_listings.core.clients.printify import Transport as PrintifyTransport
from etsy_listings.core.clients.printify.carriers import ETSY_CARRIER_NAMES, OTHER
from etsy_listings.core.clients.printify.fakes import FakePrintifyOrderClient
from etsy_listings.core.clients.printify.models import (
    PlacedImage,
    Placeholder,
    PrintAreaSpec,
    ProductSpec,
    Upload,
)
from etsy_listings.core.clients.printify.orders import (
    STANDARD_SHIPPING,
    HttpPrintifyOrderClient,
    OrderSpec,
)
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.config.money import Money
from etsy_listings.core.config.slug import slugify
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stages.etsy_draft import T_SHIRT_TAXONOMY_ID
from etsy_listings.core.engine.stages.etsy_inventory import (
    COLOUR_PROPERTY,
    QUANTITY,
    SIZE_NAME,
    SIZE_PROPERTY,
)
from etsy_listings.core.imaging.realesrgan import REALESRGAN_BINARY_ENV_VAR
from etsy_listings.core.workspace.workspace import Workspace

from tests.conftest import FIXTURE_WORKSPACE
from tests.support.builders import (
    edit_garment_profile,
    set_etsy_listing_defaults,
    set_etsy_shop_id,
    set_shop_id,
    write_design,
)
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.custom_journey import (
    BUYER_TEXT,
    MODEL,
    CustomOrderApp,
    EditorListing,
    Upscaler,
    assert_print_file,
    extension_folder,
    jpeg,
)
from tests.support.listing_audit import (
    ListingBundle,
    Row,
    compare,
    read_bundle,
    write_comparison,
)
from tests.support.t3 import T3_PATH, DesignAgent, key_design, t3_completed, t3_shown

pytestmark = pytest.mark.e2e

REAL_ORDER_ENV = "E2E_REAL_PRINTIFY_ORDER"
ARTIFACT_ENV = "E2E_ARTIFACT_DIR"
REFERENCE_ENV = "E2E_REFERENCE_LISTING_ID"
"""Pins the listing compared with; by default the newest active one for the same garment."""
LISTING = "etsy-listings-e2e-custom"
GARMENT = "comfort-colors-1717"
SIZES = ["S", "M", "L", "XL", "2XL", "3XL", "4XL"]
"""The real catalog's names for the fixture profile's sizes."""
COLOURS = ["black", "blue-jean", "ivory", "moss"]
CELL = ("Black", "S")
QUANTITY_BOUGHT = 2
FALLBACK_PRICE = "349 NOK"
ART = (32, 32, 32)
BUYER_FIRST, BUYER_LAST = "etsy-listings", "e2e -- cancel"
"""The test order's recipient: how the leftover sweep and the workflow know the order."""
TEST_BUYER = {"name": f"{BUYER_FIRST} {BUYER_LAST}", "zip": "07081"}
"""Spike 1's receipt carries a made-up street in Springfield NJ; its zip is made a real one,
so a real order isn't refused for the address."""
ON_HOLD_SECONDS = 300
"""A new API order reads ``pending`` for up to 90 seconds before ``on-hold`` (spike 3), and
Printify cancels only from ``on-hold``."""
POLL_SECONDS = 5
NO_DELETE_SCOPE = "requires scope: listings_d"
"""Etsy's 403 when the sign-in predates ``listings_d``, as CI's did on 2026-12-03: the draft
stays, titled "safe to delete", and the run says so rather than failing."""
CANCELLABLE = frozenset({"on-hold", "payment-not-received"})
BEFORE_ON_HOLD = frozenset({"pending", "cost-calculation"})
SWEEP_PAGES = 3
"""Test orders are the shop's newest, so the first pages hold any an earlier run left."""


def _real_order() -> bool:
    return os.environ.get(REAL_ORDER_ENV) == "1"


# ------------------------------------------------------------------- the garment


@dataclass(frozen=True)
class Garment:
    """The fixture garment profile as the real catalog makes it."""

    profile: GarmentProfile
    blueprint_id: int
    provider_id: int
    variants: dict[tuple[str, str], int]
    """``(colour, size)`` in Printify's names, to the variant id."""

    def cells(self) -> set[tuple[str, str]]:
        """The listing's colours in the profile's sizes, as far as the provider makes them."""
        return {
            (colour, size)
            for colour, size in self.variants
            if slugify(colour) in COLOURS and size in SIZES
        }


def _garment(catalog: CatalogClient) -> Garment:
    profile = GarmentProfile.model_validate(
        yaml.safe_load((FIXTURE_WORKSPACE / "garment-profiles" / f"{GARMENT}.yaml").read_bytes())
    )
    blueprint = resolve_blueprint(
        profile.blueprint.brand, profile.blueprint.model, catalog.blueprints()
    )
    provider = resolve_print_provider(profile.print_provider, catalog.print_providers(blueprint.id))
    variants = catalog.variants(blueprint.id, provider.id).variants
    return Garment(
        profile=profile,
        blueprint_id=blueprint.id,
        provider_id=provider.id,
        variants={(v.options.color, v.options.size): v.id for v in variants},
    )


@pytest.fixture(scope="module")
def garment(printify_token: str) -> Garment:
    return _garment(HttpCatalogClient(PrintifyTransport(printify_token)))


# --------------------------------------------------------------- the reference


@pytest.fixture(scope="module")
def etsy_transport(credentials_workspace: Workspace) -> EtsyTransport:
    return connections.etsy_transport(credentials_workspace.root)


def _printify_products(api: httpx.Client, shop_id: int) -> Iterator[dict[str, Any]]:
    page = 1
    while True:
        body = api.get(f"/shops/{shop_id}/products.json", params={"page": page, "limit": 50})
        body.raise_for_status()
        document = body.json()
        yield from document["data"]
        if page >= int(document["last_page"]):
            return
        page += 1


def _reference_id(
    api: httpx.Client, shop_id: int, garment: Garment, etsy: HttpEtsyListingClient
) -> int:
    """The newest active listing a Printify product of the same blueprint and provider made:
    the app's normal deploy path. Reads only."""
    pinned = os.environ.get(REFERENCE_ENV)
    if pinned:
        return int(pinned)
    published = [
        p
        for p in _printify_products(api, shop_id)
        if (p.get("blueprint_id"), p.get("print_provider_id"))
        == (garment.blueprint_id, garment.provider_id)
        and (p.get("external") or {}).get("id")
        and not p.get("is_deleted")
    ]
    published.sort(key=lambda p: str(p.get("created_at")), reverse=True)
    candidates = [int(p["external"]["id"]) for p in published[:100]]
    states = etsy.listing_states(candidates)
    for candidate in candidates:
        if states.get(candidate) == "active":
            return candidate
    pytest.fail(f"no active Etsy listing from a Printify product of {garment.profile.blueprint}")


@dataclass(frozen=True)
class Reference:
    listing_id: int
    bundle: ListingBundle
    section: str | None


@pytest.fixture(scope="module")
def reference(
    printify_api: httpx.Client,
    credentials_workspace: Workspace,
    garment: Garment,
    etsy_client: HttpEtsyListingClient,
    etsy_transport: EtsyTransport,
) -> Reference:
    printify_shop = credentials_workspace.defaults.printify.require_shop_id()
    etsy_shop = credentials_workspace.defaults.etsy.require_shop_id()
    listing_id = _reference_id(printify_api, printify_shop, garment, etsy_client)
    bundle = read_bundle(etsy_transport.get, etsy_shop, listing_id)
    section_id = bundle.listing.get("shop_section_id")
    sections = {s.shop_section_id: s.title for s in etsy_client.shop_sections(etsy_shop)}
    return Reference(listing_id, bundle, sections.get(section_id) if section_id else None)


def _shop_defaults(reference: Reference) -> dict[str, Any]:
    """The reference listing's shop settings, as ``listing_defaults``: the custom draft is
    deployed with what the shop's own listings carry, so the comparison shows the deploy's
    differences, not the test's."""
    listing = reference.bundle.listing
    policy = reference.bundle.return_policy or {}
    shipping = reference.bundle.shipping_profile or {}
    partners = [p.get("partner_name") for p in listing.get("production_partners") or []]
    defaults: dict[str, Any] = {
        "who_made": listing["who_made"],
        "when_made": listing["when_made"],
        "is_supply": bool(listing.get("is_supply")),
        "renewal": "auto" if listing.get("should_auto_renew") else "manual",
        "shipping_profile": shipping.get("title"),
        "return_policy": {
            "accepts_returns": bool(policy.get("accepts_returns")),
            "accepts_exchanges": bool(policy.get("accepts_exchanges")),
            "within_days": policy.get("return_deadline"),
        },
    }
    if partners:
        defaults["production_partner"] = partners[0]
    return defaults


def _etsy_money(price: dict[str, Any]) -> Money:
    return Money.parse(f"{price['amount'] / price['divisor']} {price['currency_code']}")


def _cell_prices(inventory: dict[str, Any]) -> Iterator[tuple[set[str], Money]]:
    for product in inventory.get("products", []):
        values = {v for pv in product.get("property_values", []) for v in pv.get("values", [])}
        offerings = product.get("offerings") or []
        if offerings and offerings[0].get("price"):
            yield values, _etsy_money(offerings[0]["price"])


def _reference_prices(reference: Reference) -> dict[str, str]:
    """The reference's price per size, so the custom draft's prices compare like for like."""
    prices: dict[str, str] = {}
    for values, price in _cell_prices(reference.bundle.inventory):
        for size in values.intersection(SIZES):
            prices.setdefault(size, str(price))
    return {size: prices.get(size, FALLBACK_PRICE) for size in SIZES}


# ------------------------------------------------------------------ cleaning up


@dataclass
class Leftovers:
    """What this run made on the real shops, removed in teardown in the order that keeps
    nothing referenced: the order, its products, the draft, the processing profile."""

    printify_shop: int
    etsy_shop: int
    printify_api: httpx.Client
    printify: HttpPrintifyClient
    etsy: HttpEtsyListingClient
    etsy_transport: EtsyTransport
    profiles_before: set[int]
    orders: list[str] = field(default_factory=list)
    products: list[str] = field(default_factory=list)
    listings: list[int] = field(default_factory=list)
    report: list[str] = field(default_factory=list)
    kept: list[int] = field(default_factory=list)
    """Drafts the token may not delete (no ``listings_d``): titled "safe to delete"."""

    def clean(self, workspace: Workspace) -> None:
        self._listing_from_lock(workspace)
        problems: list[str] = []
        for step in (self._cancel_orders, self._sweep, self._delete_products, self._delete_drafts):
            problems += step()
        if self.kept:
            self.report.append("Etsy processing profiles kept: a draft left behind uses them")
        else:
            problems += self._delete_new_profiles()
        print("\n".join(["e2e cleanup:", *self.report, *problems]))
        assert not problems, problems

    def _listing_from_lock(self, workspace: Workspace) -> None:
        lock = Lockfile.read(workspace.lock_file(LISTING))
        found = lock.remote.get("etsy_listing_id") if lock is not None else None
        if found and int(found) not in self.listings:
            self.listings.append(int(found))

    def _cancel_orders(self) -> list[str]:
        problems = []
        for order_id in self.orders:
            status = cancel_test_order(self.printify_api, self.printify_shop, order_id)
            self.report.append(f"Printify order {order_id}: {status}")
            if status != "canceled":
                problems.append(f"CANCEL BY HAND: Printify order {order_id} is {status}")
        return problems

    def _sweep(self) -> list[str]:
        """A real order the run made but never recorded: found by its recipient."""
        if not _real_order():
            return []
        swept = sweep_test_orders(self.printify_api, self.printify_shop)
        self.report += [f"swept test order {s}" for s in swept]
        return [f"CANCEL BY HAND: Printify order {s}" for s in swept if not s.endswith("canceled")]

    def _delete_products(self) -> list[str]:
        problems = []
        for product_id in self.products:
            try:
                self.printify.delete_product(self.printify_shop, product_id)
                self.report.append(f"Printify product {product_id}: deleted")
            except PrintifyApiError as exc:
                problems.append(f"Printify product {product_id} not deleted: {exc}")
        return problems

    def _delete_drafts(self) -> list[str]:
        problems = []
        for listing_id in self.listings:
            try:
                self.etsy.delete_listing(listing_id)
            except EtsyAuthError as exc:
                if NO_DELETE_SCOPE not in str(exc):
                    raise
                self.kept.append(listing_id)
                self.report.append(f"LEFT ON ETSY, safe to delete: draft {listing_id} ({exc})")
                continue
            except EtsyApiError as exc:
                problems.append(f"Etsy draft {listing_id} not deleted (safe to delete): {exc}")
                continue
            gone = self.etsy.get_listing(listing_id) is None
            self.report.append(f"Etsy draft {listing_id}: {'deleted' if gone else 'STILL THERE'}")
            if not gone:
                problems.append(f"Etsy draft {listing_id} still reads after its delete")
        return problems

    def _delete_new_profiles(self) -> list[str]:
        """The 3 to 7 day processing profile, when this run created it: the shop had none."""
        now = {p.readiness_state_id for p in self.etsy.processing_profiles(self.etsy_shop)}
        problems = []
        for profile_id in sorted(now - self.profiles_before):
            path = (
                f"/v3/application/shops/{self.etsy_shop}/readiness-state-definitions/{profile_id}"
            )
            try:
                self.etsy_transport.delete(path)
                self.report.append(f"Etsy processing profile {profile_id}: deleted")
            except EtsyApiError as exc:
                problems.append(f"Etsy processing profile {profile_id} not deleted: {exc}")
        return problems


def _order_json(api: httpx.Client, shop_id: int, order_id: str) -> dict[str, Any]:
    response = api.get(f"/shops/{shop_id}/orders/{order_id}.json")
    response.raise_for_status()
    return dict(response.json())


def cancel_test_order(api: httpx.Client, shop_id: int, order_id: str) -> str:
    """Waits out the statuses before ``on-hold`` (``pending``, then ``cost-calculation``, as the
    real order of 2026-12-03 read), cancels from ``on-hold``, and answers the status read back."""
    deadline = time.monotonic() + ON_HOLD_SECONDS
    status = _order_json(api, shop_id, order_id)["status"]
    while status in BEFORE_ON_HOLD and time.monotonic() < deadline:
        time.sleep(POLL_SECONDS)
        status = _order_json(api, shop_id, order_id)["status"]
    if status in CANCELLABLE:
        api.post(f"/shops/{shop_id}/orders/{order_id}/cancel.json").raise_for_status()
        status = _order_json(api, shop_id, order_id)["status"]
    return str(status)


def _is_test_order(order: dict[str, Any]) -> bool:
    address = order.get("address_to") or {}
    return (address.get("first_name"), address.get("last_name")) == (BUYER_FIRST, BUYER_LAST)


def sweep_test_orders(api: httpx.Client, shop_id: int) -> list[str]:
    """Cancels this test's orders an earlier run left open, and touches no other order."""
    swept: list[str] = []
    for page in range(1, SWEEP_PAGES + 1):
        response = api.get(f"/shops/{shop_id}/orders.json", params={"page": page, "limit": 10})
        response.raise_for_status()
        mine = [
            order["id"]
            for order in response.json().get("data", [])
            if _is_test_order(order) and order.get("status") != "canceled"
        ]
        swept.extend(f"{order}: {cancel_test_order(api, shop_id, order)}" for order in mine)
    return swept


@pytest.fixture
def leftovers(
    workspace: Workspace,
    printify_api: httpx.Client,
    printify_client: HttpPrintifyClient,
    etsy_client: HttpEtsyListingClient,
    etsy_transport: EtsyTransport,
) -> Iterator[Leftovers]:
    printify_shop = workspace.defaults.printify.require_shop_id()
    etsy_shop = workspace.defaults.etsy.require_shop_id()
    swept = sweep_test_orders(printify_api, printify_shop)
    assert not [s for s in swept if not s.endswith("canceled")], swept
    found = Leftovers(
        printify_shop=printify_shop,
        etsy_shop=etsy_shop,
        printify_api=printify_api,
        printify=printify_client,
        etsy=etsy_client,
        etsy_transport=etsy_transport,
        profiles_before={p.readiness_state_id for p in etsy_client.processing_profiles(etsy_shop)},
    )
    found.report += [f"earlier test order {s}" for s in swept]
    yield found
    found.clean(workspace)


# ------------------------------------------------------------------ the workspace


@pytest.fixture
def copy_token() -> str:
    return uuid.uuid4().hex[:8]


@pytest.fixture
def editor(reference: Reference, copy_token: str) -> EditorListing:
    etsy: dict[str, Any] = {"section": reference.section} if reference.section else {}
    return EditorListing(
        name=LISTING,
        title=f"etsy-listings e2e {copy_token} -- safe to delete",
        prices=_reference_prices(reference),
        colours=COLOURS,
        tags=["custom pet shirt", "pet portrait tee", "etsy listings e2e"],
        lead=f"Created by automated test run {copy_token}. The draft is deleted in teardown.",
        etsy=etsy,
    )


@pytest.fixture
def workspace(
    tmp_path_factory: pytest.TempPathFactory,
    monkeypatch: pytest.MonkeyPatch,
    credentials_workspace: Workspace,
    reference: Reference,
) -> Workspace:
    root = tmp_path_factory.mktemp("custom-e2e") / "workspace"
    shutil.copytree(FIXTURE_WORKSPACE, root)
    monkeypatch.setenv(REALESRGAN_BINARY_ENV_VAR, str(root.parent / "realesrgan-ncnn-vulkan"))
    set_shop_id(root, credentials_workspace.defaults.printify.require_shop_id())
    set_etsy_shop_id(root, credentials_workspace.defaults.etsy.require_shop_id())
    set_etsy_listing_defaults(root, **_shop_defaults(reference))
    edit_garment_profile(root, GARMENT, sizes=SIZES)
    write_design(root, (4500, 5400), name="western-sample")
    settings = {"custom_designs": {"design_runs": {"t3_project": "e2e-scripted-agent"}}}
    (root / "settings.yaml").write_bytes(yaml.safe_dump(settings).encode())
    return Workspace.discover(root_override=root)


class RecordedUploads(HttpPrintifyClient):
    """The real Printify client, keeping every upload it made."""

    def __init__(self, transport: PrintifyTransport) -> None:
        super().__init__(transport)
        self.uploads: list[Upload] = []

    def upload_image(self, file_name: str, contents: bytes) -> Upload:
        upload = super().upload_image(file_name, contents)
        self.uploads.append(upload)
        return upload


@dataclass
class Shops:
    """The app over the real Etsy and Printify, with the receipt, agent and upscaler faked."""

    app: CustomOrderApp
    printify: RecordedUploads
    orders: FakePrintifyOrderClient
    upscaler: Upscaler


def _agent(workspace: Workspace) -> DesignAgent:
    def photo_check(run: str) -> Any:
        """The skill crops the buyer's photo to the dog: an order with no crop is blocked."""
        photo_crop(workspace, run, jpeg(), None)
        return t3_completed({"summary": "One dog, sharp."})

    def generate(run: str) -> Any:
        art = "#{:02x}{:02x}{:02x}".format(*ART)
        add_version(workspace, run, key_design(art=art), AgentVersion(MODEL, "Likeness ok"))
        return t3_completed({"summary": "One version."})

    return DesignAgent(
        {
            "photo-check": photo_check,
            "generate": generate,
            "classify": lambda _run: t3_completed(
                {"summary": "The buyer approves.", "classification": "approval"}
            ),
        }
    )


@pytest.fixture
def shops(
    workspace: Workspace,
    tmp_path: Path,
    printify_token: str,
    etsy_client: HttpEtsyListingClient,
) -> Iterator[Shops]:
    upscaler = Upscaler()
    printify = RecordedUploads(PrintifyTransport(printify_token))
    orders = FakePrintifyOrderClient()
    clients = FakeClients(
        etsy_listing=etsy_client,
        printify=printify,
        printify_orders=orders,
        catalog=HttpCatalogClient(PrintifyTransport(printify_token)),
        cli_host=ScriptedCliHost(
            installed={"t3": T3_PATH},
            managed={("thread", "start"): _agent(workspace), (): upscaler},
            runs={("thread", "show"): t3_shown()},
        ),
    )
    if _real_order():
        clients.real_printify_orders = HttpPrintifyOrderClient(PrintifyTransport(printify_token))
    receipt = 9_000_000_000 + random.randrange(10**8)
    app = CustomOrderApp(
        workspace, clients, etsy_client, receipt=receipt, extension_dir=extension_folder(tmp_path)
    )
    with app.deploying():
        yield Shops(app, printify, orders, upscaler)


# --------------------------------------------------------------------- the draft


def _artifacts(tmp_path: Path) -> Path:
    configured = os.environ.get(ARTIFACT_ENV)
    return Path(configured) if configured else tmp_path / "artifacts"


def _write_comparison(
    folder: Path, custom: ListingBundle, listing_id: int, reference: Reference
) -> list[Row]:
    rows = compare(custom, reference.bundle)
    ids = {"custom": listing_id, "reference": reference.listing_id}
    markdown = write_comparison(
        folder, rows, {"custom": custom, "reference": reference.bundle}, ids
    )
    different = [f"{r.section}: {r.field}" for r in rows if not r.same]
    print(f"comparison written to {markdown}; {len(different)} fields differ")
    return rows


def _assert_parity_rows(rows: list[Row]) -> None:
    """The rows the custom deploy now matches the Printify listing on: the size property's
    name and (absent) scale, and every listing attribute."""
    wanted = {
        ("variation properties", f"property {SIZE_PROPERTY} name"),
        ("variation properties", f"property {SIZE_PROPERTY} scale"),
    }
    attributes = [r for r in rows if r.section == "listing properties"]
    assert attributes, "the reference listing has attributes to match"
    found = [r for r in rows if (r.section, r.field) in wanted] + attributes
    assert len(found) == len(wanted) + len(attributes)
    assert [r for r in found if not r.same] == []


def _assert_listing(
    bundle: ListingBundle, workspace: Workspace, editor: EditorListing, cells: int
) -> None:
    """The draft against the listing config, the shop defaults and the spec (design.md,
    *Custom listing*; ADR-0064)."""
    listing = bundle.listing
    defaults = workspace.defaults.etsy.listing_defaults
    lock = Lockfile.read(workspace.lock_file(LISTING))
    assert lock is not None
    applied = lock.applied["etsy_listing"]
    assert listing["state"] == "draft"
    assert (listing["title"], listing["description"]) == (editor.title, applied["description"])
    assert sorted(listing["tags"]) == sorted(editor.tags)
    assert listing["materials"] == ["cotton"], "the garment profile's materials"
    assert (listing["who_made"], listing["when_made"]) == (defaults.who_made, defaults.when_made)
    assert listing["is_supply"] is defaults.is_supply
    assert listing["should_auto_renew"] is (defaults.renewal == "auto")
    assert listing["taxonomy_id"] == T_SHIRT_TAXONOMY_ID
    assert listing["quantity"] == QUANTITY * cells, "999 of each size and colour"
    assert listing["listing_type"] == "physical"
    assert listing["has_variations"] is True
    assert listing["is_personalizable"] is True
    assert listing["shipping_profile_id"] == applied["shipping_profile_id"]
    assert listing["return_policy_id"] == applied["return_policy_id"]
    assert listing.get("shop_section_id") == applied.get("shop_section_id")
    assert [p["partner_name"] for p in listing["production_partners"]] == ["Monster Digital"]
    assert (listing["processing_min"], listing["processing_max"]) == (3, 7)
    assert len(listing["images"]) == len(editor.media)


def _assert_processing_profile(bundle: ListingBundle) -> None:
    profile = bundle.readiness_state
    assert profile is not None, "the draft's processing profile reads back"
    assert profile["readiness_state"] == "made_to_order"
    assert (profile["min_processing_days"], profile["max_processing_days"]) == (3, 7)


def _assert_inventory(bundle: ListingBundle, garment: Garment, editor: EditorListing) -> None:
    """Every colour × size the garment profile enables, priced as the listing says, and
    nothing more."""
    inventory = bundle.inventory
    both = sorted([SIZE_PROPERTY, COLOUR_PROPERTY])
    assert sorted(inventory["price_on_property"]) == both
    assert sorted(inventory["sku_on_property"]) == both
    assert sorted(inventory["quantity_on_property"]) == both
    assert (inventory.get("readiness_state_on_property") or []) == []
    readiness = _profile_id(bundle)
    cells = {}
    for product in inventory["products"]:
        if product.get("is_deleted"):
            continue
        cell = _assert_product(product, editor, readiness)
        cells[cell] = product
    assert set(cells) == garment.cells()


def _profile_id(bundle: ListingBundle) -> int:
    assert bundle.readiness_state is not None
    return int(bundle.readiness_state["readiness_state_id"])


def _assert_product(
    product: dict[str, Any], editor: EditorListing, readiness: int
) -> tuple[str, str]:
    values = {int(v["property_id"]): v for v in product["property_values"]}
    assert set(values) == {SIZE_PROPERTY, COLOUR_PROPERTY}
    size, colour = values[SIZE_PROPERTY], values[COLOUR_PROPERTY]
    assert (size["property_name"], size["scale_id"]) == (SIZE_NAME, None), "as Printify's"
    [size_value], [colour_value] = size["values"], colour["values"]
    [offering] = [o for o in product["offerings"] if not o.get("is_deleted")]
    assert _etsy_money(offering["price"]) == Money.parse(editor.prices[size_value])
    assert (offering["quantity"], offering["is_enabled"]) == (QUANTITY, True)
    assert offering["readiness_state_id"] == readiness
    assert product["sku"] == f"{slugify(colour_value)}-{size_value}"
    return colour_value, size_value


def _assert_attributes(bundle: ListingBundle, garment: Garment) -> None:
    """The garment profile's attributes, as ``getListingProperties`` reads them."""
    read = {int(p["property_id"]): p for p in bundle.properties}
    wanted = garment.profile.etsy_attributes
    assert wanted, "the fixture profile gets Comfort Colors 1717's known attributes"
    for attribute in wanted:
        found = read.get(attribute.property_id)
        assert found is not None, f"{attribute.name} is not set"
        assert (tuple(found["value_ids"]), tuple(found["values"])) == (
            attribute.value_ids,
            attribute.values,
        )


def _assert_questions(bundle: ListingBundle) -> None:
    assert bundle.personalization is not None
    questions = bundle.personalization["personalization_questions"]
    photo, name = sorted(questions, key=lambda q: q["question_type"] != "unlabeled_upload")
    assert (photo["question_text"], photo["required"]) == ("Main photo", True)
    assert (name["question_type"], name["question_text"]) == (
        "text_input",
        "Name to add (optional)",
    )
    assert (name["required"], name["max_allowed_characters"]) == (False, 12)


# --------------------------------------------------------------------- the order


def _order_and_approve(shops: Shops, etsy_shop: int, listing_id: int) -> None:
    """A receipt on the real draft's listing, questions and Black / S product; the scripted
    agent's photo check and design; one proof, approved."""
    app = shops.app
    app.buy(etsy_shop, listing_id, cell=CELL, quantity=QUANTITY_BOUGHT, **TEST_BUYER)
    sync = app.api.post("/api/orders/sync")
    assert sync.status_code == 200, sync.text
    order = app.store.require(app.receipt)
    assert (order.listing, order.variant.colour, order.variant.size) == (LISTING, *CELL)
    assert order.quantity == QUANTITY_BOUGHT
    assert order.answers == {"photo": "photo/1.jpg", "name": BUYER_TEXT}
    app.design_runs()
    assert app.shown() == ("awaiting_review", "Pick a proof")
    assert app.sent("proof", "1302199000101")["proof"] == 1
    app.reply("1302199155201", "Perfect, thank you!")
    app.design_runs()
    assert app.store.require(app.receipt).status == "approved"


def _expected_address() -> ShippingAddress:
    return ShippingAddress(
        first_name=BUYER_FIRST,
        last_name=BUYER_LAST,
        country="US",
        region="NJ",
        address1="1 Example Street",
        address2="Apt 2",
        city="Springfield",
        zip="07081",
    )


def _assert_spec(spec: OrderSpec, receipt: int, garment: Garment, upload: Upload) -> None:
    """The order the app sends, field by field (design.md, *Fulfilment*)."""
    [item] = spec.line_items
    assert spec.external_id == str(receipt)
    assert (item.blueprint_id, item.print_provider_id) == (
        garment.blueprint_id,
        garment.provider_id,
    )
    assert (item.variant_id, item.quantity) == (garment.variants[CELL], QUANTITY_BOUGHT)
    assert item.print_areas == {garment.profile.placeholder: upload.preview_url}
    assert spec.address_to == _expected_address()
    body = spec.body()
    assert (body["label"], body["shipping_method"]) == (str(receipt), STANDARD_SHIPPING)
    assert (body["is_printify_express"], body["is_economy_shipping"]) == (False, False)
    assert body["send_shipping_notification"] is False
    assert "email" not in body["address_to"]
    assert "phone" not in body["address_to"]


def _product_for_spec(  # noqa: PLR0917 -- the order and what it is checked against
    shops: Shops,
    leftovers: Leftovers,
    spec: OrderSpec,
    upload: Upload,
    garment: Garment,
    prices: dict[str, str],
) -> str:
    """The product a real order would make (spike 3): every cell the draft sells, the print
    file on the profile's placeholder. Titled so the workflow's leftover check finds it."""
    [item] = spec.line_items
    variants = {
        garment.variants[cell]: Money.parse(prices[cell[1]]).minor_units for cell in garment.cells()
    }
    variant_ids = sorted(variants)
    product = shops.printify.create_product(
        leftovers.printify_shop,
        ProductSpec(
            title=f"etsy-listings e2e order product {spec.external_id} -- safe to delete",
            description="The product the app's Printify order would make; deleted in teardown.",
            blueprint_id=item.blueprint_id,
            print_provider_id=item.print_provider_id,
            variants=variants,
            print_areas=(
                PrintAreaSpec(
                    variant_ids=tuple(variant_ids),
                    placeholders=(
                        Placeholder(
                            position=garment.profile.placeholder,
                            images=(PlacedImage(id=upload.id),),
                        ),
                    ),
                ),
            ),
        ),
    )
    leftovers.products.append(product.id)
    return product.id


def _assert_product_has(
    leftovers: Leftovers, product_id: str, garment: Garment, upload: Upload
) -> None:
    """Printify's own record of the product: the ordered variant is Black / S, enabled in the
    product made from the spec, and the print file is on the front. The product a real order
    makes is reported as Printify shaped it."""
    response = leftovers.printify_api.get(
        f"/shops/{leftovers.printify_shop}/products/{product_id}.json"
    )
    response.raise_for_status()
    product = response.json()
    assert (product["blueprint_id"], product["print_provider_id"]) == (
        garment.blueprint_id,
        garment.provider_id,
    )
    variants = {v["id"]: v for v in product["variants"]}
    ordered = variants[garment.variants[CELL]]
    assert ordered["is_enabled"] is True or _real_order()
    assert set(ordered["title"].split(" / ")) == set(CELL), "Printify writes S / Black"
    images = [
        image
        for area in product["print_areas"]
        for placeholder in area["placeholders"]
        if placeholder["position"] == garment.profile.placeholder
        for image in placeholder["images"]
    ]
    assert images, "the print file is on the front"
    leftovers.report.append(
        f"Printify product {product_id} {product.get('title')!r}: ordered variant enabled "
        f"{ordered['is_enabled']}, front image {images[0].get('id')} (upload {upload.id})"
    )


def _real_order_product(
    shops: Shops, leftovers: Leftovers, garment: Garment, upload: Upload
) -> str:
    """The order the app created on hold: read back, asserted, cancelled at once. Answers the
    product Printify made for it."""
    order = shops.app.store.require(shops.app.receipt)
    assert order.printify_order_id is not None
    live = _order_json(leftovers.printify_api, leftovers.printify_shop, order.printify_order_id)
    leftovers.report.append(f"Printify order {order.printify_order_id} created: {live['status']}")
    [item] = live["line_items"]
    leftovers.products.append(str(item["product_id"]))
    assert live["status"] in {"pending", "on-hold"}
    assert live.get("sent_to_production_at") is None
    assert (item["blueprint_id"], item["print_provider_id"]) == (
        garment.blueprint_id,
        garment.provider_id,
    )
    assert (item["variant_id"], item["quantity"]) == (garment.variants[CELL], QUANTITY_BOUGHT)
    address = live["address_to"]
    assert (address["first_name"], address["last_name"]) == (BUYER_FIRST, BUYER_LAST)
    assert live["metadata"]["shop_order_id"] == str(shops.app.receipt)
    assert live.get("shipping_method") == STANDARD_SHIPPING
    status = cancel_test_order(leftovers.printify_api, leftovers.printify_shop, live["id"])
    assert status == "canceled"
    return str(item["product_id"])


def _finish(shops: Shops, leftovers: Leftovers, garment: Garment, prices: dict[str, str]) -> None:
    """The ``print_files`` job: the upscaler (faked), the real cutout and checks, the real
    upload, and the order (real only when asked)."""
    app = shops.app
    app.jobs["print_files"].run()
    order = app.store.require(app.receipt)
    if _real_order() and order.printify_order_id is not None:
        leftovers.orders.append(order.printify_order_id)
    assert order.status == "on_hold_in_printify", order
    printed = (app.workspace.order_dir(app.receipt) / "print" / "print.png").read_bytes()
    assert_print_file(printed, ART)
    [argv] = shops.upscaler.calls
    assert argv[argv.index("-s") + 1] == "4"
    [upload] = shops.printify.uploads
    area = garment.profile.print_area
    assert (upload.width, upload.height) == (area.width, area.height)
    if _real_order():
        product_id = _real_order_product(shops, leftovers, garment, upload)
    else:
        [spec] = shops.orders.created
        _assert_spec(spec, app.receipt, garment, upload)
        product_id = _product_for_spec(shops, leftovers, spec, upload, garment, prices)
    _assert_product_has(leftovers, product_id, garment, upload)


# ------------------------------------------------------------------- the journey


@dataclass(frozen=True)
class Journey:
    shops: Shops
    leftovers: Leftovers
    editor: EditorListing
    garment: Garment
    reference: Reference
    artifacts: Path


@pytest.fixture
def journey(  # noqa: PLR0917 -- the real shops' fixtures, gathered once
    shops: Shops,
    leftovers: Leftovers,
    editor: EditorListing,
    garment: Garment,
    reference: Reference,
    tmp_path: Path,
) -> Journey:
    return Journey(shops, leftovers, editor, garment, reference, _artifacts(tmp_path))


def test_a_custom_listing_deploys_to_a_real_etsy_draft_and_is_ordered_from(
    journey: Journey,
) -> None:
    """Teardown (``leftovers``) removes what each step made, wherever it stopped."""
    app, leftovers, editor = journey.shops.app, journey.leftovers, journey.editor
    app.create_listing(editor)
    listing_id = app.deploy_listing(LISTING)
    leftovers.listings.append(listing_id)
    custom = read_bundle(leftovers.etsy_transport.get, leftovers.etsy_shop, listing_id)
    rows = _write_comparison(journey.artifacts, custom, listing_id, journey.reference)
    _assert_listing(custom, app.workspace, editor, len(journey.garment.cells()))
    _assert_processing_profile(custom)
    _assert_inventory(custom, journey.garment, editor)
    _assert_attributes(custom, journey.garment)
    _assert_parity_rows(rows)
    _assert_questions(custom)
    _order_and_approve(journey.shops, leftovers.etsy_shop, listing_id)
    _finish(journey.shops, leftovers, journey.garment, editor.prices)


# ------------------------------------------------------------------- the carriers


def _origin_countries(transport: EtsyTransport, shop_id: int) -> list[str]:
    """US, as the custom shipping profile ships from, and every origin the shop's own
    profiles name."""
    profiles = transport.get(f"/v3/application/shops/{shop_id}/shipping-profiles").json()
    found = {str(p["origin_country_iso"]) for p in profiles.get("results", [])}
    return sorted(found | {"US"})


def test_every_carrier_name_the_app_sends_is_one_etsy_lists(
    etsy_transport: EtsyTransport, credentials_workspace: Workspace, tmp_path: Path
) -> None:
    """``createReceiptShipment``'s ``carrier_name`` takes the names ``getShippingCarriers``
    lists, which Etsy's docs give nowhere else. Reads only."""
    shop_id = credentials_workspace.defaults.etsy.require_shop_id()
    listed: dict[str, list[str]] = {}
    for country in _origin_countries(etsy_transport, shop_id):
        body = etsy_transport.get(
            "/v3/application/shipping-carriers", params={"origin_country_iso": country}
        ).json()
        listed[country] = sorted(str(c["name"]) for c in body.get("results", []))
    folder = _artifacts(tmp_path)
    folder.mkdir(parents=True, exist_ok=True)
    mapped = sorted(set(ETSY_CARRIER_NAMES.values()))
    document = {"mapped": mapped, "other": OTHER, "listed": listed}
    (folder / "shipping-carriers.json").write_bytes(json.dumps(document, indent=1).encode())
    print(f"Etsy's carriers: {listed}")
    missing = [name for name in mapped if name not in listed["US"]]
    assert missing == [], f"not Etsy carrier names from the US: {missing}"
