"""Two Etsy listings read raw through the API, every field the listing, inventory, properties,
personalization and shop policies carry, compared field by field and written as JSON and
Markdown for the e2e workflow to upload. Reads only."""

from __future__ import annotations

import json
from collections.abc import Callable, Iterable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import httpx

from etsy_listings.core.clients.etsy.transport import EtsyApiError

Get = Callable[[str], httpx.Response]
"""A GET through the Etsy transport, by path."""
LIST_KEYS = ("images", "videos")
"""Listing keys compared by their own rows, not as one value."""
MARKDOWN_WIDTH = 90


@dataclass(frozen=True)
class ListingBundle:
    """One listing as Etsy holds it, raw, with the shop policies it names."""

    listing: dict[str, Any]
    inventory: dict[str, Any]
    properties: list[dict[str, Any]]
    personalization: dict[str, Any] | None
    shipping_profile: dict[str, Any] | None
    readiness_state: dict[str, Any] | None
    return_policy: dict[str, Any] | None


def read_bundle(get: Get, shop_id: int, listing_id: int) -> ListingBundle:
    listing = get(f"/v3/application/listings/{listing_id}?includes=Images,Videos").json()
    inventory = get(f"/v3/application/listings/{listing_id}/inventory").json()
    properties = get(f"/v3/application/shops/{shop_id}/listings/{listing_id}/properties").json()
    shop = f"/v3/application/shops/{shop_id}"
    readiness = listing.get("readiness_state_id") or _first_readiness(inventory)
    return ListingBundle(
        listing=listing,
        inventory=inventory,
        properties=list(properties.get("results", [])),
        personalization=_maybe(get, f"/v3/application/listings/{listing_id}/personalization"),
        shipping_profile=_maybe(
            get, f"{shop}/shipping-profiles/{listing.get('shipping_profile_id')}"
        ),
        readiness_state=_maybe(get, f"{shop}/readiness-state-definitions/{readiness}"),
        return_policy=_maybe(get, f"{shop}/policies/return/{listing.get('return_policy_id')}"),
    )


def _maybe(get: Get, path: str) -> dict[str, Any] | None:
    """A read Etsy may refuse (no such id, or a scope the token lacks): ``None``, not a failure,
    since the comparison shows what is missing."""
    try:
        return dict(get(path).json())
    except EtsyApiError:
        return None


def _first_readiness(inventory: dict[str, Any]) -> int | None:
    for product in inventory.get("products", []):
        for offering in product.get("offerings", []):
            if offering.get("readiness_state_id"):
                return int(offering["readiness_state_id"])
    return None


@dataclass(frozen=True)
class Row:
    section: str
    field: str
    custom: Any
    reference: Any

    @property
    def same(self) -> bool:
        return bool(self.custom == self.reference)


def compare(custom: ListingBundle, reference: ListingBundle) -> list[Row]:
    rows: list[Row] = []
    for section, summarise in SECTIONS:
        mine, theirs = summarise(custom), summarise(reference)
        rows += [Row(section, key, mine.get(key), theirs.get(key)) for key in _keys(mine, theirs)]
    return rows


def _keys(*documents: dict[str, Any]) -> list[str]:
    return sorted({key for document in documents for key in document})


def _normal(value: Any) -> Any:
    """Lists of scalars compare as sets: Etsy's order of tags or materials is its own."""
    if isinstance(value, list) and all(not isinstance(v, (dict, list)) for v in value):
        return sorted(value, key=str)
    return value


def _listing(bundle: ListingBundle) -> dict[str, Any]:
    return {k: _normal(v) for k, v in bundle.listing.items() if k not in LIST_KEYS}


def _media(bundle: ListingBundle) -> dict[str, Any]:
    images = bundle.listing.get("images") or []
    videos = bundle.listing.get("videos") or []
    return {
        "image count": len(images),
        "image sizes": sorted(f"{i.get('full_width')}x{i.get('full_height')}" for i in images),
        "image alt texts": sum(1 for i in images if i.get("alt_text")),
        "video count": len(videos),
    }


ON_PROPERTY = (
    "price_on_property",
    "quantity_on_property",
    "sku_on_property",
    "readiness_state_on_property",
)


def _live_products(bundle: ListingBundle) -> list[dict[str, Any]]:
    return [p for p in bundle.inventory.get("products", []) if not p.get("is_deleted")]


def _live_offerings(products: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [o for p in products for o in p.get("offerings", []) if not o.get("is_deleted")]


def _distinct(offerings: list[dict[str, Any]], key: str) -> list[Any]:
    return sorted({o.get(key) for o in offerings}, key=str)


def _inventory(bundle: ListingBundle) -> dict[str, Any]:
    products = _live_products(bundle)
    offerings = _live_offerings(products)
    skus = sorted(str(p.get("sku")) for p in products)
    on_property = {key: sorted(bundle.inventory.get(key) or []) for key in ON_PROPERTY}
    return on_property | {
        "products": len(products),
        "offerings per product": sorted({len(p.get("offerings", [])) for p in products}),
        "enabled offerings": sum(1 for o in offerings if o.get("is_enabled")),
        "quantities": _distinct(offerings, "quantity"),
        "readiness_state_ids": _distinct(offerings, "readiness_state_id"),
        "sku sample": skus[:3],
        "skus empty": sum(1 for p in products if not p.get("sku")),
    }


def _properties_used(bundle: ListingBundle) -> dict[str, Any]:
    """Each variation property the inventory uses: its name and scale (what buyers see beside
    each value) apart from its values, which are the test's."""
    seen: dict[int, dict[str, Any]] = {}
    for product in bundle.inventory.get("products", []):
        for value in product.get("property_values", []):
            entry = seen.setdefault(
                int(value["property_id"]),
                {
                    "property_name": value.get("property_name"),
                    "scale_id": value.get("scale_id"),
                    "scale_name": value.get("scale_name"),
                    "values": set(),
                    "value_ids given": False,
                },
            )
            entry["values"].update(value.get("values") or [])
            entry["value_ids given"] |= bool(value.get("value_ids"))
    rows: dict[str, Any] = {}
    for pid, entry in seen.items():
        rows[f"property {pid} name"] = entry["property_name"]
        rows[f"property {pid} scale"] = [entry["scale_id"], entry["scale_name"]]
        rows[f"property {pid} values"] = sorted(entry["values"])
        rows[f"property {pid} value_ids given"] = entry["value_ids given"]
    return rows


def _prices(bundle: ListingBundle) -> dict[str, Any]:
    """Each cell's price, keyed by its values in sorted order (``Black / S``)."""
    prices: dict[str, Any] = {}
    for product in bundle.inventory.get("products", []):
        if product.get("is_deleted"):
            continue
        cell = " / ".join(
            sorted(v for pv in product.get("property_values", []) for v in pv["values"])
        )
        for offering in product.get("offerings", []):
            price = offering.get("price") or {}
            prices[cell] = (
                f"{price.get('amount')}/{price.get('divisor')} {price.get('currency_code')}"
            )
    return prices


def _listing_properties(bundle: ListingBundle) -> dict[str, Any]:
    """``getListingProperties``: the attributes Etsy shows in the listing's details."""
    return {
        f"{p.get('property_id')} {p.get('property_name')}": {
            "values": p.get("values"),
            "value_ids": p.get("value_ids"),
            "scale_id": p.get("scale_id"),
        }
        for p in bundle.properties
    }


def _personalization(bundle: ListingBundle) -> dict[str, Any]:
    return dict(bundle.personalization or {"(none)": None})


def _policy(name: str) -> Callable[[ListingBundle], dict[str, Any]]:
    def read(bundle: ListingBundle) -> dict[str, Any]:
        found = getattr(bundle, name)
        return {k: _normal(v) for k, v in (found or {"(unreadable)": None}).items()}

    return read


SECTIONS: tuple[tuple[str, Callable[[ListingBundle], dict[str, Any]]], ...] = (
    ("listing", _listing),
    ("media", _media),
    ("inventory", _inventory),
    ("variation properties", _properties_used),
    ("prices", _prices),
    ("listing properties", _listing_properties),
    ("personalization", _personalization),
    ("shipping profile", _policy("shipping_profile")),
    ("processing profile", _policy("readiness_state")),
    ("return policy", _policy("return_policy")),
)


def write_comparison(
    folder: Path,
    rows: Iterable[Row],
    bundles: dict[str, ListingBundle],
    ids: dict[str, int],
) -> Path:
    """``listing-comparison.json`` (every row and both raw bundles) and
    ``listing-comparison.md`` (the table) in ``folder``. Answers the Markdown file."""
    folder.mkdir(parents=True, exist_ok=True)
    listed = list(rows)
    document = {
        "listings": ids,
        "rows": [{**asdict(row), "same": row.same} for row in listed],
        "raw": {name: asdict(bundle) for name, bundle in bundles.items()},
    }
    (folder / "listing-comparison.json").write_bytes(
        json.dumps(document, indent=1, sort_keys=True, default=str).encode()
    )
    markdown = folder / "listing-comparison.md"
    markdown.write_bytes(_markdown(listed, ids).encode())
    return markdown


def _markdown(rows: list[Row], ids: dict[str, int]) -> str:
    header = ", ".join(f"{name} = listing {listing_id}" for name, listing_id in ids.items())
    lines = [
        "# Custom draft against a Printify-created listing",
        "",
        header,
        "",
        "| Section | Field | Custom | Reference | Same |",
        "|---|---|---|---|---|",
    ]
    lines += [
        f"| {r.section} | {r.field} | {_cell(r.custom)} | {_cell(r.reference)} | "
        f"{'yes' if r.same else '**no**'} |"
        for r in rows
    ]
    return "\n".join(lines) + "\n"


def _cell(value: Any) -> str:
    text = json.dumps(value, default=str, sort_keys=True)
    if len(text) > MARKDOWN_WIDTH:
        text = text[: MARKDOWN_WIDTH - 1] + "…"
    return text.replace("|", "\\|").replace("\n", " ")
