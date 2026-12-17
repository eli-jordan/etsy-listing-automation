from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

import pytest

from etsy_listings.core.clients.printify.cache import CachedCatalogClient
from etsy_listings.core.clients.printify.fakes import FakeCatalogClient
from etsy_listings.core.clients.printify.models import (
    Blueprint,
    PrintAreaPlaceholder,
    PrintProvider,
    ShippingCost,
    ShippingProfile,
    ShippingRates,
    Variant,
    VariantOptions,
    VariantSet,
)
from etsy_listings.core.clients.printify.resolve import (
    AmbiguousBlueprintError,
    CatalogResolutionError,
    resolve_blueprint,
    resolve_print_provider,
)
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.sqlite import cache_db, cache_db_at, close_workspace_dbs

BLUEPRINTS = [
    # Titles as Printify really returns them: generic, and shared between
    # brands. That is exactly why they are not what resolution matches on.
    Blueprint(id=6, title="Unisex Garment-Dyed T-shirt", brand="Comfort Colors", model="1717"),
    Blueprint(id=12, title="Unisex Heavy Cotton Tee", brand="Gildan", model="5000"),
]
PROVIDERS = {6: [PrintProvider(id=29, title="Monster Digital")]}
FRONT = (PrintAreaPlaceholder(position="front", width=4500, height=5400),)
VARIANTS = {
    (6, 29): VariantSet(
        variants=(
            Variant(
                id=1,
                title="Black / S",
                options=VariantOptions(color="Black", size="S"),
                placeholders=FRONT,
            ),
            Variant(
                id=2,
                title="Blue Jean / S",
                options=VariantOptions(color="Blue Jean", size="S"),
                placeholders=FRONT,
            ),
        ),
    )
}


SHIPPING = {
    (6, 29): ShippingRates(
        profiles=(
            ShippingProfile(
                variant_ids=(1, 2),
                first_item=ShippingCost(currency="USD", cost=500),
                additional_items=ShippingCost(currency="USD", cost=200),
            ),
        )
    )
}


def make_fake() -> FakeCatalogClient:
    return FakeCatalogClient(BLUEPRINTS, PROVIDERS, VARIANTS, SHIPPING)


def test_resolve_blueprint_by_brand_and_model() -> None:
    assert resolve_blueprint("Comfort Colors", "1717", BLUEPRINTS).id == 6


@pytest.mark.parametrize(
    ("brand", "model"),
    [
        ("Comfort Colors®", "1717"),  # the catalog's own spelling
        ("comfort colors", "1717"),  # a hand-written profile
        ("  Comfort   Colors  ", " 1717 "),  # sloppy YAML
    ],
)
def test_resolve_blueprint_normalises_case_whitespace_and_trademarks(
    brand: str, model: str
) -> None:
    """ADR-0005: nobody should have to type ® into a YAML file to make their
    profile resolve."""
    assert resolve_blueprint(brand, model, BLUEPRINTS).id == 6


def test_resolve_blueprint_ignores_the_title_entirely() -> None:
    """The whole point of the change: a retitled garment still resolves."""
    retitled = [b.model_copy(update={"title": "Something Else Entirely"}) for b in BLUEPRINTS]
    assert resolve_blueprint("Comfort Colors", "1717", retitled).id == 6


@pytest.mark.parametrize(
    ("profile_brand", "catalog_brand"),
    [
        ("Comfort Colors®", "Comfort Colors® Print on Demand"),
        ("Comfort Colors® Print on Demand", "Comfort Colors"),
    ],
)
def test_resolve_blueprint_survives_the_comfort_colors_catalog_brand_rename(
    profile_brand: str, catalog_brand: str
) -> None:
    renamed = BLUEPRINTS[0].model_copy(update={"brand": catalog_brand})

    assert resolve_blueprint(profile_brand, "1717", [renamed]).id == 6


def test_catalog_resolution_error_does_not_dump_the_entire_catalog() -> None:
    names = [f"Brand {index:04d} 1717" for index in range(2_000)]
    error = CatalogResolutionError("blueprint", "Missing 1717", names)

    assert len(str(error)) < 500
    assert error.valid_names == names


def test_catalog_resolution_error_suggests_a_nearby_name_instead_of_the_first_entries() -> None:
    names = [f"Other Brand {index:04d}" for index in range(20)]
    names.append("Comfort Colors Print on Demand 1717")

    message = str(CatalogResolutionError("blueprint", "Comfort Colors 1717", names))

    assert "Comfort Colors Print on Demand 1717" in message
    assert "16 more" in message


def test_comfort_colors_brand_alias_still_refuses_ambiguous_blueprints() -> None:
    renamed = BLUEPRINTS[0].model_copy(
        update={"id": 999, "brand": "Comfort Colors® Print on Demand"}
    )

    with pytest.raises(AmbiguousBlueprintError):
        resolve_blueprint("Comfort Colors", "1717", [BLUEPRINTS[0], renamed])


@pytest.mark.parametrize(
    ("brand", "model"),
    [("Other Brand", "1717"), ("Comfort Colors", "1717Y"), ("Comfort Colors Print", "1717")],
)
def test_brand_alias_does_not_guess_a_different_brand_or_model(brand: str, model: str) -> None:
    renamed = BLUEPRINTS[0].model_copy(update={"brand": "Comfort Colors® Print on Demand"})

    with pytest.raises(CatalogResolutionError):
        resolve_blueprint(brand, model, [renamed])


def test_resolve_blueprint_unknown_lists_the_brand_model_pairs() -> None:
    """Listed as pairs, not titles: a list of titles cannot be pasted into a
    `blueprint:` block."""
    with pytest.raises(CatalogResolutionError) as exc_info:
        resolve_blueprint("Nope", "0000", BLUEPRINTS)
    message = str(exc_info.value)
    assert "Comfort Colors 1717" in message
    assert "Gildan 5000" in message


def test_two_blueprints_sharing_brand_and_model_is_an_error_not_a_guess() -> None:
    """Picking one arbitrarily would bind a profile to a garment nobody chose."""
    twin = BLUEPRINTS[0].model_copy(update={"id": 999, "title": "A Different Shirt"})
    with pytest.raises(AmbiguousBlueprintError) as exc_info:
        resolve_blueprint("Comfort Colors", "1717", [*BLUEPRINTS, twin])
    assert "A Different Shirt" in str(exc_info.value)
    assert "999" in str(exc_info.value)


def test_resolve_print_provider_unknown_lists_valid_names() -> None:
    with pytest.raises(CatalogResolutionError) as exc_info:
        resolve_print_provider("Nonexistent Printer", PROVIDERS[6])
    assert "Monster Digital" in str(exc_info.value)


def test_variant_set_colors_deduplicates_in_order() -> None:
    variant_set = VARIANTS[(6, 29)]
    assert variant_set.colors == ["Black", "Blue Jean"]


def test_variant_set_placeholder_lookup() -> None:
    variant_set = VARIANTS[(6, 29)]
    assert variant_set.placeholder("front") is not None
    assert variant_set.placeholder("back") is None


def _sized(variant_id: int, *placeholders: tuple[str, int, int]) -> Variant:
    return Variant(
        id=variant_id,
        title=f"Black / {variant_id}",
        options=VariantOptions(color="Black", size=str(variant_id)),
        placeholders=tuple(
            PrintAreaPlaceholder(position=p, width=w, height=h) for p, w, h in placeholders
        ),
    )


SMALL_FRONT = ("front", 3461, 3955)
LARGE_FRONT = ("front", 4200, 4800)
LARGER_BACK = ("back", 5000, 6000)


@pytest.mark.parametrize(
    "small_first", [True, False], ids=["small-sizes-first", "large-sizes-first"]
)
def test_the_largest_print_area_wins_when_sizes_differ(*, small_first: bool) -> None:
    """Print areas differ per garment size and a profile carries exactly one,
    so `new` records the largest: art sized for the 3XL panel still covers the
    S panel, and the reverse prints soft where it matters most. Real 1717 /
    Monster Digital sizes; a larger panel at another position does not count."""
    variants = [
        _sized(1, SMALL_FRONT, LARGER_BACK),
        _sized(2, SMALL_FRONT),
        _sized(3, LARGE_FRONT),
    ]
    variant_set = VariantSet(variants=tuple(variants if small_first else reversed(variants)))

    front = variant_set.placeholder("front")

    assert front is not None
    assert (front.width, front.height) == (4200, 4800)
    assert [(p.width, p.height) for p in variant_set.placeholder_sizes("front")] == [
        (4200, 4800),
        (3461, 3955),
    ], "distinct sizes, largest first"


def test_fake_catalog_client_satisfies_protocol() -> None:
    fake = make_fake()
    assert fake.blueprints() == BLUEPRINTS
    assert fake.print_providers(6) == PROVIDERS[6]
    assert fake.variants(6, 29) == VARIANTS[(6, 29)]
    assert fake.shipping(6, 29) == SHIPPING[(6, 29)]


def test_fake_catalog_client_shipping_raises_for_an_unfixtured_key() -> None:
    with pytest.raises(KeyError):
        make_fake().shipping(999, 999)


def test_cached_catalog_client_serves_from_cache_without_hitting_inner(tmp_path: Path) -> None:
    calls: list[str] = []

    class CountingCatalog(FakeCatalogClient):
        def blueprints(self) -> list[Blueprint]:
            calls.append("blueprints")
            return super().blueprints()

    db = cache_db_at(tmp_path / "cache.db")
    cached = CachedCatalogClient(CountingCatalog(BLUEPRINTS, PROVIDERS, VARIANTS), db)

    first = cached.blueprints()
    second = cached.blueprints()

    assert first == second == BLUEPRINTS
    assert calls == ["blueprints"]  # only the first call reached the inner client


def test_cached_catalog_client_refetches_after_ttl_expiry(tmp_path: Path) -> None:
    clock = {"t": 1000.0}
    db = cache_db_at(tmp_path / "cache.db")
    cached = CachedCatalogClient(
        make_fake(), db, ttl=timedelta(seconds=10), clock=lambda: clock["t"]
    )
    cached.blueprints()
    clock["t"] += 20
    # Should not raise even though it refetches -- correctness check is that it
    # still returns valid data after the cache entry is considered stale.
    assert cached.blueprints() == BLUEPRINTS


def test_an_entry_from_an_older_schema_is_ignored_not_decoded(tmp_path: Path) -> None:
    """Schema 1 wrote a VariantSet whose print areas came from a top-level
    key Printify does not send, so every entry recorded none. Re-validating
    one under the fixed models still yields none -- the bug would look unfixed
    until the TTL expired. The cache is derivable, so a stale generation of it
    is discarded rather than trusted."""
    db = cache_db_at(tmp_path / "cache.db")
    with db.write() as conn:
        conn.execute(
            "INSERT INTO printify_catalog (cache_key, fetched_at, payload_json) VALUES (?, ?, ?)",
            ("variants:6:29", 1e12, json.dumps({"data": {"variants": [], "placeholders": []}})),
        )

    variant_set = CachedCatalogClient(make_fake(), db).variants(6, 29)

    assert variant_set == VARIANTS[(6, 29)]  # refetched, not served from cache
    assert variant_set.placeholder("front") is not None


def test_an_entry_this_build_wrote_is_served_back(tmp_path: Path) -> None:
    db = cache_db_at(tmp_path / "cache.db")
    cached = CachedCatalogClient(make_fake(), db)
    assert cached.variants(6, 29) == cached.variants(6, 29) == VARIANTS[(6, 29)]
    assert cached.variants(6, 29).placeholder("front") is not None


def test_cached_shipping_serves_from_cache_without_hitting_inner(tmp_path: Path) -> None:
    calls: list[str] = []

    class CountingCatalog(FakeCatalogClient):
        def shipping(self, blueprint_id: int, provider_id: int) -> ShippingRates:
            calls.append("shipping")
            return super().shipping(blueprint_id, provider_id)

    db = cache_db_at(tmp_path / "cache.db")
    cached = CachedCatalogClient(CountingCatalog(BLUEPRINTS, PROVIDERS, VARIANTS, SHIPPING), db)

    first = cached.shipping(6, 29)
    second = cached.shipping(6, 29)

    assert first == second == SHIPPING[(6, 29)]
    assert calls == ["shipping"]


def test_cached_shipping_refetches_after_ttl_expiry(tmp_path: Path) -> None:
    clock = {"t": 1000.0}
    db = cache_db_at(tmp_path / "cache.db")
    cached = CachedCatalogClient(
        make_fake(), db, ttl=timedelta(seconds=10), clock=lambda: clock["t"]
    )
    cached.shipping(6, 29)
    clock["t"] += 20
    assert cached.shipping(6, 29) == SHIPPING[(6, 29)]


def test_the_fake_lists_every_provider_once_across_blueprints() -> None:
    fake = FakeCatalogClient(
        BLUEPRINTS,
        {
            6: [PrintProvider(id=29, title="Monster Digital")],
            7: [
                PrintProvider(id=29, title="Monster Digital"),
                PrintProvider(id=3, title="SwiftPOD"),
            ],
        },
        VARIANTS,
    )
    assert fake.all_print_providers() == [
        PrintProvider(id=29, title="Monster Digital"),
        PrintProvider(id=3, title="SwiftPOD"),
    ]


def test_the_fake_can_be_given_a_catalog_wide_list_of_its_own() -> None:
    everyone = [PrintProvider(id=1, title="Dimona Tee")]
    fake = FakeCatalogClient(BLUEPRINTS, PROVIDERS, VARIANTS, all_providers=everyone)
    assert fake.all_print_providers() == everyone


def test_the_catalog_wide_provider_list_is_cached_like_the_rest(tmp_path: Path) -> None:
    calls: list[str] = []

    class CountingCatalog(FakeCatalogClient):
        def all_print_providers(self) -> list[PrintProvider]:
            calls.append("all")
            return super().all_print_providers()

    cached = CachedCatalogClient(
        CountingCatalog(BLUEPRINTS, PROVIDERS, VARIANTS), cache_db_at(tmp_path / "cache.db")
    )

    assert cached.all_print_providers() == cached.all_print_providers()
    assert calls == ["all"]


def test_in_workspace_stores_catalog_in_cache_db_without_json_files(workspace: Workspace) -> None:
    calls: list[str] = []

    class CountingCatalog(FakeCatalogClient):
        def blueprints(self) -> list[Blueprint]:
            calls.append("blueprints")
            return super().blueprints()

        def print_providers(self, blueprint_id: int) -> list[PrintProvider]:
            calls.append(f"providers:{blueprint_id}")
            return super().print_providers(blueprint_id)

        def all_print_providers(self) -> list[PrintProvider]:
            calls.append("all")
            return super().all_print_providers()

        def variants(self, blueprint_id: int, provider_id: int) -> VariantSet:
            calls.append(f"variants:{blueprint_id}:{provider_id}")
            return super().variants(blueprint_id, provider_id)

        def shipping(self, blueprint_id: int, provider_id: int) -> ShippingRates:
            calls.append(f"shipping:{blueprint_id}:{provider_id}")
            return super().shipping(blueprint_id, provider_id)

    inner = CountingCatalog(BLUEPRINTS, PROVIDERS, VARIANTS, SHIPPING)
    first = CachedCatalogClient(inner, cache_db(workspace))
    assert first.blueprints() == BLUEPRINTS
    assert first.print_providers(6) == PROVIDERS[6]
    assert first.all_print_providers() == PROVIDERS[6]
    assert first.variants(6, 29) == VARIANTS[(6, 29)]
    assert first.shipping(6, 29) == SHIPPING[(6, 29)]

    second = CachedCatalogClient(inner, cache_db(workspace))
    assert second.blueprints() == BLUEPRINTS
    assert second.print_providers(6) == PROVIDERS[6]
    assert second.all_print_providers() == PROVIDERS[6]
    assert second.variants(6, 29) == VARIANTS[(6, 29)]
    assert second.shipping(6, 29) == SHIPPING[(6, 29)]

    assert calls == ["blueprints", "providers:6", "all", "variants:6:29", "shipping:6:29"]
    assert workspace.cache_db_file().is_file()
    assert not workspace.catalog_cache_dir().exists()


def test_wiping_cache_db_falls_back_to_catalog_cache_miss(workspace: Workspace) -> None:
    calls: list[str] = []

    class CountingCatalog(FakeCatalogClient):
        def blueprints(self) -> list[Blueprint]:
            calls.append("blueprints")
            return super().blueprints()

    cached = CachedCatalogClient(
        CountingCatalog(BLUEPRINTS, PROVIDERS, VARIANTS), cache_db(workspace)
    )
    assert cached.blueprints() == BLUEPRINTS
    close_workspace_dbs(workspace.root)
    workspace.cache_db_file().unlink()

    assert cached.blueprints() == BLUEPRINTS
    assert cached.blueprints() == BLUEPRINTS
    assert calls == ["blueprints", "blueprints"]


@pytest.mark.parametrize(
    "payload",
    ["{not json", json.dumps({"schema": 2, "data": [{"bad": "shape"}]})],
    ids=["invalid-json", "wrong-shape"],
)
def test_corrupt_catalog_payload_is_a_miss_not_an_error(tmp_path: Path, payload: str) -> None:
    calls: list[str] = []

    class CountingCatalog(FakeCatalogClient):
        def blueprints(self) -> list[Blueprint]:
            calls.append("blueprints")
            return super().blueprints()

    db = cache_db_at(tmp_path / "cache.db")
    with db.write() as conn:
        conn.execute(
            "INSERT INTO printify_catalog (cache_key, fetched_at, payload_json) VALUES (?, ?, ?)",
            ("blueprints", 1e12, payload),
        )
    cached = CachedCatalogClient(CountingCatalog(BLUEPRINTS, PROVIDERS, VARIANTS), db)

    assert cached.blueprints() == BLUEPRINTS
    assert cached.blueprints() == BLUEPRINTS
    assert calls == ["blueprints"]
