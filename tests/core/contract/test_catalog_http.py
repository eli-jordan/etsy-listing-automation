"""Contract layer for the Printify catalog client: payload shape, auth, and
error decoding, driven through real ``httpx`` with a mock transport standing
in for the network (ADR-0010's "cassette" job -- a fake would tell us nothing about
the wire format or the headers that actually go out).

The reason this file exists: Printify's catalog endpoints are *not*
unauthenticated, contrary to what the catalog client used to claim. Every
``/v1/catalog/*.json`` call needs a personal access token with the
``catalog.read`` scope, so a token-less client gets a bare 401 and ``new``
falls over before it can prompt for anything.
"""

from __future__ import annotations

import httpx
import pytest

from etsy_listings.core.clients.printify import (
    HttpCatalogClient,
    PrintifyApiError,
    PrintifyAuthError,
)

from tests.support.http import Recorder, recorded, transport

BLUEPRINTS_PAYLOAD = [
    {"id": 6, "title": "Comfort Colors 1717", "brand": "Comfort Colors", "model": "1717"},
]
PROVIDERS_PAYLOAD = [{"id": 29, "title": "Monster Digital"}]
VARIANTS_PAYLOAD = recorded("printify-variants")
"""Transcribed from a real response (blueprint 706 / provider 29), not invented. An
earlier fixture put `placeholders` at the top level, which Printify does not, and that
fiction is what let a profile ship with no print area at all: every layer above agreed
with the fixture and none of them agreed with the API. A contract fixture that is not a
transcript is worse than no contract test."""


def _client(handler, token: str = "test-token") -> HttpCatalogClient:
    return HttpCatalogClient(transport(handler, token=token))


def test_every_catalog_request_carries_the_bearer_token() -> None:
    """The bug: no Authorization header at all, so Printify answers 401."""
    seen = Recorder(BLUEPRINTS_PAYLOAD, PROVIDERS_PAYLOAD, VARIANTS_PAYLOAD)

    client = _client(seen)
    client.blueprints()
    client.print_providers(6)
    client.variants(6, 29)

    assert [r.headers.get("authorization") for r in seen.requests] == ["Bearer test-token"] * 3


def test_blueprints_decodes_the_documented_payload_shape() -> None:
    blueprints = _client(Recorder(BLUEPRINTS_PAYLOAD)).blueprints()
    assert [b.title for b in blueprints] == ["Comfort Colors 1717"]


def test_variants_decodes_variants_and_placeholders() -> None:
    variant_set = _client(Recorder(VARIANTS_PAYLOAD)).variants(6, 29)
    assert variant_set.colors == ["Black"]
    assert variant_set.placeholder("front") is not None


def test_placeholders_are_read_from_inside_each_variant() -> None:
    """The bug: they were read from a top-level `placeholders` key that the
    response does not have, so every set came back with none and `new` died
    with "has no 'front' placeholder. Available: (none)"."""
    variant_set = _client(Recorder(VARIANTS_PAYLOAD)).variants(6, 29)

    assert "placeholders" not in VARIANTS_PAYLOAD  # the key it used to look for
    assert sorted(variant_set.positions()) == ["back", "front"]
    assert [(v.id, len(v.placeholders)) for v in variant_set.variants] == [(1, 2), (2, 2)]
    fronts = {
        v.id: [(p.width, p.height) for p in v.placeholders if p.position == "front"]
        for v in variant_set.variants
    }
    assert fronts == {1: [(3461, 3955)], 2: [(4200, 4800)]}, "which wins is test_catalog.py's"


def test_fields_printify_adds_later_are_ignored_not_fatal() -> None:
    """`decoration_method`/`decoration_methods` are in the real payload and
    mean nothing here. A third-party payload grows fields; decoding must not
    break when it does."""
    variant_set = _client(Recorder(VARIANTS_PAYLOAD)).variants(6, 29)
    assert variant_set.variants[0].placeholders[0].position == "front"


@pytest.mark.parametrize("status", [401, 403])
def test_rejected_credentials_become_an_actionable_error(status: int) -> None:
    """A raw ``HTTPStatusError`` traceback tells the user nothing about what to
    do. The decoded error has to name the token, the scope and the file."""
    seen = Recorder(httpx.Response(status, json={"error": "Unauthenticated."}))

    with pytest.raises(PrintifyAuthError) as exc_info:
        _client(seen).blueprints()

    message = str(exc_info.value)
    assert "PRINTIFY_API_TOKEN" in message
    assert "catalog.read" in message


def test_other_http_errors_are_not_swallowed_as_auth_failures() -> None:
    """A 500 is decoded, not auth-flavoured -- and not a bare
    ``HTTPStatusError`` either, which is what a catalog read used to raise.

    The reader called ``raise_for_status()`` while the write side ran the same
    failure through ``decode_error``, so identical refusals from one host
    reached the user in two shapes depending on which half asked. Sharing the
    transport is what makes there be one.
    """
    with pytest.raises(PrintifyApiError) as exc_info:
        _client(Recorder(httpx.Response(500, text="boom"))).blueprints()

    assert "500" in str(exc_info.value)
    assert "boom" in str(exc_info.value)


def test_a_rate_limited_catalog_read_is_retried() -> None:
    """The behaviour this reader did not have. A 429 on ``blueprints.json``
        failed a ``new`` run outright, while the identical 429 on a product write
        rode out its backoff window -- two implementations of one concern, drifted
    ."""
    seen = Recorder(httpx.Response(429, headers={"Retry-After": "0"}), BLUEPRINTS_PAYLOAD)

    blueprints = _client(seen).blueprints()

    assert seen.calls == 2
    assert [b.id for b in blueprints] == [6]


def test_token_is_resolved_lazily_so_a_cache_hit_never_needs_one() -> None:
    """``plan``/``apply`` build a catalog client eagerly but never call it in
    Phase 0/1. Resolving the token at construction time would have made every
    ``plan`` in a workspace with no ``.env`` fail."""
    calls: list[int] = []

    def token() -> str:
        calls.append(1)
        return "lazy-token"

    client = HttpCatalogClient(transport(Recorder(BLUEPRINTS_PAYLOAD), token=token))
    assert calls == []
    client.blueprints()
    assert calls == [1]


SHIPPING_PAYLOAD = {
    "handling_time": {"value": 10, "unit": "day"},
    "profiles": [
        {
            "variant_ids": [1, 2],
            "first_item": {"currency": "USD", "cost": 500},
            "additional_items": {"currency": "USD", "cost": 200},
            "countries": ["US"],
        }
    ],
}


def test_shipping_request_carries_the_bearer_token() -> None:
    seen = Recorder(SHIPPING_PAYLOAD)

    _client(seen).shipping(6, 29)
    assert seen.path.endswith("/blueprints/6/print_providers/29/shipping.json")
    assert seen.headers["authorization"] == "Bearer test-token"


def test_shipping_decodes_profiles_and_ignores_unknown_fields() -> None:
    """`handling_time`/`countries` are in the real payload and mean nothing
    here -- a third-party payload grows fields, decoding must not break."""
    rates = _client(Recorder(SHIPPING_PAYLOAD)).shipping(6, 29)

    assert rates.first_item_cost_cents(1) == 500
    assert rates.first_item_cost_cents(2) == 500
    assert rates.first_item_cost_cents(999) is None


def test_every_print_provider_comes_from_the_catalog_wide_list() -> None:
    """The Admin page's preferred provider offers the whole catalog, not one
    blueprint's providers (Admin plan, *Shop*). Printify's own documented
    shape; `location` is extra detail the model ignores."""
    seen = Recorder(
        [
            {"id": 29, "title": "Monster Digital", "location": {"country": "US"}},
            {"id": 99, "title": "Printify Choice"},
        ]
    )

    providers = _client(seen).all_print_providers()

    assert [r.url.path for r in seen.requests] == ["/v1/catalog/print_providers.json"]
    assert [(p.id, p.title) for p in providers] == [
        (29, "Monster Digital"),
        (99, "Printify Choice"),
    ]
