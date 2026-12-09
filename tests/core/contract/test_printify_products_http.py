"""Contract layer for the product and upload calls: payload shape and the
projection that keeps a comparison honest.

`printify-product.json` is transcribed from a real response recorded on 2026-09-08
(docs/research/api-findings.md), including the parts that make the naive
implementation wrong: the product comes back carrying the *whole* blueprint
matrix, the placed image gains nine fields we never sent (fourteen come back for
our five), and an unused placeholder arrives empty rather than absent.
"""

from __future__ import annotations

import base64

import httpx
import pytest

from etsy_listings.core.clients.printify import HttpPrintifyClient
from etsy_listings.core.clients.printify.models import (
    PlacedImage,
    Placeholder,
    PrintAreaSpec,
    ProductSpec,
)
from etsy_listings.core.clients.printify.products import PRODUCTS_PAGE_SIZE
from etsy_listings.core.clients.printify.transport import PrintifyApiError

from tests.support.http import INSTANT, Recorder, recorded, transport

SHOP_ID = 28819281
PRODUCT_ID = "6a9ffdbfecfdc9324d023442"
UPLOAD_ID = "6a9ffd8a2c8e5a0d3f1b0c11"
PRODUCT = f"/v1/shops/{SHOP_ID}/products/{PRODUCT_ID}"
PRODUCT_PAYLOAD = recorded("printify-product")

NOT_FOUND = httpx.Response(404, json={"message": "Not Found"})


def _validation_failed(code: int, reason: str) -> httpx.Response:
    body = {"status": "error", "code": code, "message": "Validation failed."}
    return httpx.Response(400, json={**body, "errors": {"reason": reason, "code": code}})


WRONG_SHOP = _validation_failed(
    8104, f'Product "{PRODUCT_ID}" does not belongs to shop #{SHOP_ID}.'
)
"""Copied from a live response: the product another shop holds."""
OTHER_VALIDATION = _validation_failed(8251, "something else entirely")


def _client(handler) -> HttpPrintifyClient:
    return HttpPrintifyClient(transport(handler, policy=INSTANT))


SPEC = ProductSpec(
    title="Take A Hike Tee",
    description="A retro sunset.",
    blueprint_id=706,
    print_provider_id=29,
    variants={73196: 29900, 73200: 29900},
    print_areas=(
        PrintAreaSpec(
            variant_ids=(73196, 73200),
            placeholders=(Placeholder(position="front", images=(PlacedImage(id=UPLOAD_ID),)),),
        ),
    ),
)


# ------------------------------------------------------------------- uploads


def test_an_upload_sends_base64_contents_and_returns_the_id() -> None:
    seen = Recorder({"id": UPLOAD_ID, "file_name": "d.png", "width": 4200, "height": 4800})

    upload = _client(seen).upload_image("d.png", b"\x89PNG-bytes")

    assert seen.path == "/v1/uploads/images.json"
    assert base64.b64decode(seen.body["contents"]) == b"\x89PNG-bytes"
    assert upload.id == UPLOAD_ID
    assert (upload.width, upload.height) == (4200, 4800)


def test_an_upload_names_the_url_an_order_s_print_area_points_at() -> None:
    """Printify's upload properties list ``preview_url``; a custom order's print area names
    it, so Printify fetches the file from its own storage (spike 3)."""
    preview = "https://images-api.printify.com/preview/6a9ffd8a2c8e5a0d3f1b0c11.png"
    seen = Recorder(
        {
            "id": UPLOAD_ID,
            "file_name": "print.png",
            "height": 5400,
            "width": 4500,
            "size": 1138575,
            "mime_type": "image/png",
            "preview_url": preview,
            "upload_time": "2026-12-03 09:00:00",
        }
    )

    assert _client(seen).upload_image("print.png", b"PNG-bytes").preview_url == preview


# ---------------------------------------------------------------- create/read


def test_create_posts_to_the_shop_and_returns_the_product() -> None:
    seen = Recorder(PRODUCT_PAYLOAD)

    product = _client(seen).create_product(SHOP_ID, SPEC)

    assert (seen.method, seen.path) == ("POST", f"/v1/shops/{SHOP_ID}/products.json")
    assert product.id == PRODUCT_ID


def test_a_create_body_lists_only_the_variants_being_created() -> None:
    """On create, `print_areas.variant_ids` covers the variants being created.
    On update it must cover every variant the product has -- the same payload
    is rejected as an update of the product it made (docs/research/api-findings.md)."""
    seen = Recorder(PRODUCT_PAYLOAD)

    _client(seen).create_product(SHOP_ID, SPEC)

    assert seen.body["print_areas"][0]["variant_ids"] == [73196, 73200]
    assert [v["id"] for v in seen.body["variants"]] == [73196, 73200]


def test_every_variant_in_the_body_carries_a_price() -> None:
    """Measured: `{id, is_enabled}` alone is a 400. A variant entry is never
    partial, not even one being switched off."""
    seen = Recorder(PRODUCT_PAYLOAD)

    _client(seen).create_product(SHOP_ID, SPEC)

    assert all("price" in v for v in seen.body["variants"])


def test_a_created_product_is_hidden() -> None:
    """`visible` is writable despite the reference marking it read-only. A
    product that has not been reviewed has no business being visible."""
    seen = Recorder(PRODUCT_PAYLOAD)

    _client(seen).create_product(SHOP_ID, SPEC)

    assert seen.body["visible"] is False


@pytest.mark.parametrize(
    "response",
    [
        # Deleted in Printify's UI between runs is a normal thing to happen, and it means
        # "create one", not "crash".
        pytest.param(NOT_FOUND, id="gone"),
        # Reconnecting a store gives the account a new shop id, and the lockfile still
        # names the product the old one held. Printify answers that with a `400`/8104
        # rather than a `404`, so catching only `404` turns an ordinary re-point into a
        # failed `plan` instead of a re-create.
        pytest.param(WRONG_SHOP, id="another-shop"),
    ],
)
def test_get_product_returns_none_for_a_product_this_shop_does_not_have(
    response: httpx.Response,
) -> None:
    assert _client(Recorder(response)).get_product(SHOP_ID, PRODUCT_ID) is None


def test_get_product_still_raises_for_a_validation_error_that_is_not_the_wrong_shop() -> None:
    """The 8104 branch is a named code, not "any 400" -- otherwise a genuine
    bad request reads as "no product" and silently becomes a create."""
    with pytest.raises(PrintifyApiError):
        _client(Recorder(OTHER_VALIDATION)).get_product(SHOP_ID, PRODUCT_ID)


# ------------------------------------------------------------ the projection


def _product():
    product = _client(Recorder(PRODUCT_PAYLOAD)).get_product(SHOP_ID, PRODUCT_ID)
    assert product is not None
    return product


def test_only_enabled_variants_survive_the_projection() -> None:
    """The product returns the whole blueprint matrix -- 238 for a product
    created with 6. Comparing that against desired is a diff of 238 against 6,
    forever."""
    assert _product().enabled_variants() == {73196: 29900, 73200: 29900}


def test_the_placement_is_projected_to_the_five_fields_we_set() -> None:
    """We send five; fourteen come back, including an `imageId` distinct from
    the upload id. Comparing all of them is a permanent spurious diff."""
    placed = _product().print_areas[0].placeholders[0].images[0]
    assert placed.model_dump() == {"id": UPLOAD_ID, "x": 0.5, "y": 0.5, "scale": 1.0, "angle": 0}


def test_an_empty_placeholder_is_dropped_from_the_projection() -> None:
    """We send `front`; `back` comes back with `images: []`. A placeholder we
    never placed anything in is not a difference."""
    assert [p.position for p in _product().print_areas[0].placeholders] == ["front"]


def test_visible_is_kept_as_a_tripwire() -> None:
    assert _product().visible is False


def test_external_is_absent_rather_than_null_before_a_publish() -> None:
    assert _product().external is None


# ----------------------------------------------------------------- the update


def _update(spec: ProductSpec, payload: dict = PRODUCT_PAYLOAD) -> dict:
    """``spec`` written over the product ``payload`` describes; the body the update sent."""
    seen = Recorder(payload)
    client = _client(seen)
    live = client.get_product(SHOP_ID, PRODUCT_ID)
    assert live is not None
    client.update_product(SHOP_ID, PRODUCT_ID, spec, live=live)
    assert [r.method for r in seen.requests] == ["GET", "PUT"]
    return seen.body


def test_an_update_covers_every_variant_the_product_has() -> None:
    """The coverage rule. The union across all print_areas must name all 238
    or Printify answers 400 code 8251 -- which is why an update has to read
    the product before it can write it."""
    body = _update(SPEC)

    assert set(body["print_areas"][0]["variant_ids"]) == {73196, 73200, 99999}


def test_coverage_widens_only_the_last_print_area_so_the_ink_split_survives() -> None:
    front = (Placeholder(position="front", images=(PlacedImage(id=UPLOAD_ID),)),)
    split = SPEC.model_copy(
        update={
            "print_areas": (
                PrintAreaSpec(variant_ids=(73196,), placeholders=front),
                PrintAreaSpec(variant_ids=(73200,), placeholders=front),
            )
        }
    )

    body = _update(split)

    assert [area["variant_ids"] for area in body["print_areas"]] == [[73196], [73200, 99999]]


def test_an_update_leaves_out_variants_the_print_areas_never_named() -> None:
    """Measured on 2026-11-23: an older product's `variants` listed 399 while
    its print areas named 238. The other 161 were unavailable and disabled, and
    naming them got 400 code 8251; the 238 alone was accepted. The print areas
    say which variants the product has, not the variant list."""
    disabled = PRODUCT_PAYLOAD["variants"][2]
    discontinued = {**disabled, "id": 88888, "is_available": False}
    payload = {**PRODUCT_PAYLOAD, "variants": [*PRODUCT_PAYLOAD["variants"], discontinued]}

    body = _update(SPEC, payload)

    assert set(body["print_areas"][0]["variant_ids"]) == {73196, 73200, 99999}


def test_an_update_disables_what_the_spec_dropped() -> None:
    """Omission means "no opinion", not "off" -- a `PUT` carrying three of six
    enabled variants left all six enabled. A dropped colour would keep
    selling."""
    body = _update(SPEC.model_copy(update={"variants": {73196: 29900}}))

    by_id = {v["id"]: v for v in body["variants"]}
    assert by_id[73196]["is_enabled"] is True
    assert by_id[73200]["is_enabled"] is False, "explicitly retired, not merely omitted"
    assert "price" in by_id[73200], "a disabled variant still needs a price (400 otherwise)"


# --------------------------------------------------------- the duplicate walk


def _page(products: list[dict], *, page: int = 1, last: int = 1) -> dict:
    return {"current_page": page, "last_page": last, "per_page": 50, "data": products}


@pytest.mark.parametrize(
    ("products", "title", "description", "found"),
    [
        # ADR-0023. There is no natural key and no filter -- `title`, `search` and `sku`
        # are all accepted and ignored -- so the match is client-side.
        pytest.param(
            [PRODUCT_PAYLOAD],
            "Take A Hike Tee",
            "A retro sunset.",
            PRODUCT_ID,
            id="test_the_walk_finds_a_product_matching_title_and_description",
        ),
        pytest.param(
            [PRODUCT_PAYLOAD],
            "Something Else",
            "A retro sunset.",
            None,
            id="test_the_walk_returns_none_when_nothing_matches",
        ),
        # Title alone would collide across a shop selling the same design on two garments.
        pytest.param(
            [PRODUCT_PAYLOAD],
            "Take A Hike Tee",
            "Different.",
            None,
            id="test_the_description_has_to_match_too",
        ),
        # `is_deleted` products stay in the list. Adopting one would bind the lockfile to
        # a product that cannot be updated.
        pytest.param(
            [{**PRODUCT_PAYLOAD, "is_deleted": True}],
            "Take A Hike Tee",
            "A retro sunset.",
            None,
            id="test_a_deleted_product_is_not_a_match",
        ),
    ],
)
def test_the_duplicate_walk_matches_on_copy(
    products: list[dict], title: str, description: str, found: str | None
) -> None:
    seen = Recorder(_page(products))

    assert _client(seen).find_product_by_copy(SHOP_ID, title=title, description=description) == (
        found
    )


def test_the_walk_follows_every_page() -> None:
    seen = Recorder(
        _page([{**PRODUCT_PAYLOAD, "id": "other", "title": "Other"}], page=1, last=2),
        _page([PRODUCT_PAYLOAD], page=2, last=2),
    )

    found = _client(seen).find_product_by_copy(
        SHOP_ID, title="Take A Hike Tee", description="A retro sunset."
    )

    assert found == PRODUCT_ID
    assert [r.url.params.get("page", "1") for r in seen.requests] == ["1", "2"]


def test_the_walk_pages_a_server_that_honours_page_and_limit() -> None:
    """A controlled two-page shop: the server slices one list of distinct
    products by the ``page`` and ``limit`` it is sent, as Printify does, and
    the match is the only product on page two. The walk has to send both
    parameters and read two different pages -- re-reading page one, or
    letting the server's own page size decide, sees different products.
    """
    others = [
        {**PRODUCT_PAYLOAD, "id": f"other-{n}", "title": f"Other {n}"}
        for n in range(PRODUCTS_PAGE_SIZE)
    ]
    shop = [*others, PRODUCT_PAYLOAD]
    served: list[tuple[int, list[str]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        page = int(request.url.params.get("page", 1))
        limit = int(request.url.params.get("limit", 10))  # Printify's own default
        data = shop[(page - 1) * limit : page * limit]
        served.append((page, [product["id"] for product in data]))
        last = -(-len(shop) // limit)
        return httpx.Response(200, json=_page(data, page=page, last=last))

    found = _client(handler).find_product_by_copy(
        SHOP_ID, title="Take A Hike Tee", description="A retro sunset."
    )

    assert found == PRODUCT_ID
    assert served == [
        (1, [product["id"] for product in others]),
        (2, [PRODUCT_ID]),
    ]


def test_the_walk_stops_at_the_last_page_rather_than_looping() -> None:
    seen = Recorder(_page([]))

    assert _client(seen).find_product_by_copy(SHOP_ID, title="x", description="y") is None
    assert seen.calls == 1


def test_delete_removes_the_product() -> None:
    seen = Recorder({})

    _client(seen).delete_product(SHOP_ID, PRODUCT_ID)

    assert (seen.method, seen.path) == ("DELETE", f"{PRODUCT}.json")


@pytest.mark.parametrize(
    "response",
    [
        # A retract that already deleted the product, then failed because the Etsy draft
        # survived, re-applies after the user removed the draft. The product is gone;
        # crashing on that 404 leaves the local files stuck.
        pytest.param(NOT_FOUND, id="gone"),
        # Same two absences as get_product: catching only 404 turns a store reconnect
        # into a stuck retract.
        pytest.param(WRONG_SHOP, id="another-shop"),
    ],
)
def test_delete_treats_a_product_this_shop_does_not_have_as_already_deleted(
    response: httpx.Response,
) -> None:
    _client(Recorder(response)).delete_product(SHOP_ID, PRODUCT_ID)


def test_delete_still_raises_for_a_validation_error_that_is_not_the_wrong_shop() -> None:
    with pytest.raises(PrintifyApiError):
        _client(Recorder(OTHER_VALIDATION)).delete_product(SHOP_ID, PRODUCT_ID)


# --------------------------------------------------------------------- publish


def test_set_visible_puts_only_the_flag() -> None:
    seen = Recorder(PRODUCT_PAYLOAD)

    _client(seen).set_visible(SHOP_ID, PRODUCT_ID, visible=True)

    assert (seen.method, seen.path) == ("PUT", f"{PRODUCT}.json")
    assert seen.body == {"visible": True}


def test_publish_posts_the_sync_flags() -> None:
    seen = Recorder({})
    flags = {
        "title": False,
        "description": False,
        "images": False,
        "variants": True,
        "tags": False,
        "keyFeatures": False,
        "shipping_template": False,
    }

    _client(seen).publish(SHOP_ID, PRODUCT_ID, flags)

    assert (seen.method, seen.path) == ("POST", f"{PRODUCT}/publish.json")
    assert seen.body == flags


def test_the_external_block_decodes_once_a_publish_lands() -> None:
    external = {
        "id": "4572537111",
        "handle": "https://www.etsy.com/listing/4572537111/probe",
        "shipping_template_id": "314944410819",
        "type": 4,
    }
    seen = Recorder({**PRODUCT_PAYLOAD, "external": external})

    product = _client(seen).get_product(SHOP_ID, PRODUCT_ID)

    assert product is not None
    assert product.external is not None
    assert (product.external.id, product.external.handle) == (external["id"], external["handle"])


def test_publishing_failed_clears_a_stuck_lock() -> None:
    seen = Recorder({})

    _client(seen).publishing_failed(SHOP_ID, PRODUCT_ID, reason="polling timed out")

    assert (seen.method, seen.path) == ("POST", f"{PRODUCT}/publishing_failed.json")
