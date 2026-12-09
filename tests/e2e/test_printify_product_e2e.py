"""Four Printify behaviours the product stage is built on, against the real API.
``-m e2e``, skipped by default.

This began as the Phase 2 recon that specified the ``printify_product`` stage.
Its payloads now live as recordings under ``core/contract/test_printify_products_http.py``,
and ``core/clients/printify/products.py`` is the client. A recording can only prove
we decode what Printify sent last time, so what stays here are the four answers
that were not the obvious ones, re-asked live so the suite notices if Printify
changes them:

- The product comes back carrying **every** variant of the blueprint/provider
  pair, not the handful sent, so desired compares the *enabled subset*.
- ``variants`` on an update **merges by id**. Omitting a variant does not
  disable it; only an explicit ``is_enabled: false`` does.
- ``print_areas.*.variant_ids`` must cover **every product variant** on an
  update, though on create it covers only the ones being created.
- ``visible`` is writable, despite the API reference marking it read-only.

``docs/research/api-findings.md`` records the rest of what the recon measured.

**This layer costs state.** It creates exactly one product and deletes it in
teardown, in the shop named by ``PRINTIFY_SHOP_ID`` (or the account's only
shop). Nothing here publishes to a sales channel.
"""

from __future__ import annotations

import base64
import io
import uuid
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from PIL import Image, ImageDraw

from etsy_listings.core.clients.printify.catalog import HttpCatalogClient
from etsy_listings.core.clients.printify.models import Blueprint, PrintProvider, VariantSet
from etsy_listings.core.clients.printify.resolve import resolve_blueprint

pytestmark = pytest.mark.e2e

GARMENT_BRAND = "Comfort Colors"
GARMENT_MODEL = "1717"
PREFERRED_PROVIDER = "Monster Digital"
"""The blank and printer this shop actually sells, matching the workspace's
``preferred_print_provider``. Identified by brand and model, never by title --
ADR-0005, and ``test_printify_catalog_e2e.py`` for why."""

COLOURS = ("Black", "Ivory")
SIZES = ("S", "M", "L")
"""Two colours by three sizes: enough for the variant matrix to be a matrix,
small enough to read in a failure message."""

PRICE = 2499
"""USD cents -- $24.99. The API says so nowhere; Printify's web app does, and
``docs/research/api-findings.md`` records it."""


def _test_design(size: tuple[int, int]) -> bytes:
    """A deterministic PNG. Uploads are content-addressed, so a generator with
    no clock or randomness in it means a re-run reuses the upload it made last
    time instead of accumulating one per run."""
    width, height = size
    image = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rectangle(
        [0, 0, width - 1, height - 1], outline=(20, 20, 20, 255), width=max(2, width // 100)
    )
    draw.ellipse(
        [width // 4, height // 4, width * 3 // 4, height * 3 // 4], fill=(200, 40, 40, 255)
    )
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


@pytest.fixture(scope="session")
def garment(catalog: HttpCatalogClient) -> Blueprint:
    return resolve_blueprint(GARMENT_BRAND, GARMENT_MODEL, catalog.blueprints())


@pytest.fixture(scope="session")
def provider(catalog: HttpCatalogClient, garment: Blueprint) -> PrintProvider:
    providers = catalog.print_providers(garment.id)
    assert providers, f"no print providers for blueprint {garment.id}"
    return next((p for p in providers if p.title == PREFERRED_PROVIDER), providers[0])


@pytest.fixture(scope="session")
def variants(catalog: HttpCatalogClient, garment: Blueprint, provider: PrintProvider) -> VariantSet:
    return catalog.variants(garment.id, provider.id)


@pytest.fixture(scope="session")
def wanted_variant_ids(variants: VariantSet) -> list[int]:
    """The colour x size matrix this product sells, as integer variant ids."""
    wanted = {(colour, size) for colour in COLOURS for size in SIZES}
    chosen = [v.id for v in variants.variants if (v.options.color, v.options.size) in wanted]
    assert len(chosen) == len(wanted), (
        f"expected {len(wanted)} variants for {COLOURS} x {SIZES}, resolved {len(chosen)}"
    )
    return sorted(chosen)


@pytest.fixture(scope="session")
def design(printify_api: httpx.Client) -> dict[str, Any]:
    """A print file at a plausible resolution for the 4200x4800 print area.
    Not *at* it: the point of the upload is the API contract, and the bytes
    would be four megabytes of nothing."""
    response = printify_api.post(
        "/uploads/images.json",
        json={
            "file_name": "e2e-test-design.png",
            "contents": base64.b64encode(_test_design((1200, 1440))).decode(),
        },
    )
    response.raise_for_status()
    body: dict[str, Any] = response.json()
    return body


@pytest.fixture(scope="session")
def create_spec(
    garment: Blueprint,
    provider: PrintProvider,
    wanted_variant_ids: list[int],
    design: dict[str, Any],
) -> dict[str, Any]:
    """Every data element Printify needs to make a product."""
    return {
        # Unique per session, so nothing here can mistake an earlier run's
        # leftover on the shared shop for this run's product.
        "title": f"etsy-listings e2e {uuid.uuid4().hex[:8]} -- safe to delete",
        "description": "Created by an automated test. Deleted in teardown.",
        "blueprint_id": garment.id,
        "print_provider_id": provider.id,
        "variants": _priced(wanted_variant_ids),
        "print_areas": [
            {
                "variant_ids": wanted_variant_ids,
                "placeholders": [
                    {
                        "position": "front",
                        "images": [
                            {"id": design["id"], "x": 0.5, "y": 0.5, "scale": 1.0, "angle": 0}
                        ],
                    }
                ],
            }
        ],
    }


@pytest.fixture(scope="session")
def product(
    printify_api: httpx.Client, printify_shop: dict[str, Any], create_spec: dict[str, Any]
) -> Iterator[dict[str, Any]]:
    """One product for the whole session, deleted afterwards whatever happens.
    The update tests below each restore what they changed."""
    shop_id = printify_shop["id"]
    response = printify_api.post(f"/shops/{shop_id}/products.json", json=create_spec)
    assert response.status_code == 200, f"create failed: {response.status_code} {response.text}"
    created: dict[str, Any] = response.json()
    try:
        yield created
    finally:
        deleted = printify_api.delete(f"/shops/{shop_id}/products/{created['id']}.json")
        assert deleted.status_code == 200, (
            f"the throwaway product {created['id']} was left behind: "
            f"{deleted.status_code} {deleted.text}"
        )


@pytest.fixture
def live(
    printify_api: httpx.Client, printify_shop: dict[str, Any], product: dict[str, Any]
) -> dict[str, Any]:
    """The product as Printify holds it now."""
    response = printify_api.get(f"/shops/{printify_shop['id']}/products/{product['id']}.json")
    response.raise_for_status()
    body: dict[str, Any] = response.json()
    return body


@pytest.fixture
def update(printify_api: httpx.Client, printify_shop: dict[str, Any], product: dict[str, Any]):
    """PUT a partial body and hand back the response, decoded."""

    def _update(body: dict[str, Any], *, expect: int = 200) -> dict[str, Any]:
        response = printify_api.put(
            f"/shops/{printify_shop['id']}/products/{product['id']}.json", json=body
        )
        assert response.status_code == expect, f"{response.status_code}: {response.text}"
        decoded: dict[str, Any] = response.json()
        return decoded

    return _update


def _priced(variant_ids: list[int]) -> list[dict[str, Any]]:
    return [{"id": v, "price": PRICE, "is_enabled": True} for v in variant_ids]


def _enabled(product: dict[str, Any]) -> list[int]:
    return sorted(v["id"] for v in product["variants"] if v["is_enabled"])


def test_the_whole_blueprint_matrix_comes_back_with_the_requested_variants(
    live: dict[str, Any], wanted_variant_ids: list[int], variants: VariantSet
) -> None:
    """A product created with six variants returns every variant of the pair --
    the catalog's, plus discontinued combinations the catalog no longer offers --
    all but ours disabled. ``desired`` compares the *enabled subset*."""
    assert _enabled(live) == wanted_variant_ids
    assert len(live["variants"]) >= len(variants.variants) > len(wanted_variant_ids)


def test_an_update_merges_variants_by_id(update, wanted_variant_ids: list[int]) -> None:
    """A listing that drops a colour and sends only the colours it kept would go
    on selling the dropped one, so the stage sends an explicit disable for every
    variant it retires."""
    kept = wanted_variant_ids[:3]
    assert _enabled(update({"variants": _priced(kept)})) == wanted_variant_ids


def test_an_update_must_cover_every_product_variant(update, create_spec: dict[str, Any]) -> None:
    """``print_areas`` on an update must cover every variant the *product* has,
    not the ones being sold. On create the two sets are the same, so the
    payload that created the product is rejected as an update of it."""
    error = update({"print_areas": create_spec["print_areas"]}, expect=400)
    assert error["code"] == 8251
    assert "print_areas" in error["errors"]["reason"]


def test_visible_is_writable_despite_being_documented_read_only(
    update, live: dict[str, Any]
) -> None:
    """The API reference marks ``visible`` read-only. It can be set; whether
    setting it makes an Etsy publish land as a draft is a separate question --
    see ``docs/research/api-findings.md``."""
    assert live["visible"] is True
    after = update({"visible": False})
    try:
        assert after["visible"] is False
    finally:
        assert update({"visible": True})["visible"] is True
