from __future__ import annotations

from typing import Any

import pytest

from etsy_listings.core.batches import SetupPart
from etsy_listings.core.batches.reviewing import (
    description_name,
    image_kinds,
    price_range,
    pricing_name,
    setup_values,
)
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_template import ListingTemplate
from etsy_listings.core.config.money import Money


def _listing(**fields: Any) -> Listing:
    return Listing.model_validate(
        {
            "garment_profile": "tee",
            "design": {},
            "colors": ["ivory", "moss", "navy"],
            "brief": "",
            "media": [],
            **fields,
        }
    )


@pytest.mark.parametrize(
    ("fields", "different"),
    [
        ({"etsy": {"title": "A title", "description": {"lead": "A lead", "ref": "copy.md"}}}, None),
        ({"garment_profile": "hoodie", "etsy": {"description": {"ref": "copy.md"}}}, "garment"),
        ({"etsy": {"description": {"text": "Its own"}}}, "description"),
        ({"etsy": {"description": {"ref": "copy.md"}}, "pricing_plan": "sale.yaml"}, "pricing"),
        (
            {
                "etsy": {"description": {"ref": "copy.md"}},
                "price_overrides": {"moss": {"S": "30 USD"}},
            },
            "pricing",
        ),
    ],
)
def test_a_listing_differs_from_its_batch_in_the_part_that_was_changed(
    fields: dict[str, Any], different: SetupPart | None
) -> None:
    template = ListingTemplate.model_validate(
        {
            "garment_profile": "tee",
            "colors": ["ivory"],
            "media": [],
            "etsy": {"description": {"ref": "copy.md"}},
        }
    )
    listing = _listing(**fields)

    parts: tuple[SetupPart, ...] = ("garment", "description", "pricing")
    differing = [p for p in parts if setup_values(listing, p) != setup_values(template, p)]
    assert differing == ([] if different is None else [different])


def _tile(template: str, colour: str | None = None) -> dict[str, Any]:
    name = template if colour is None else f"{template}-{colour}"
    return {"id": name, "template": template, "colour": colour}


IVORY_TILE = _tile("fence", "ivory")
THREE_TILES = [_tile("folded", colour) for colour in ("ivory", "moss", "navy")]
SCENE = _tile("woman-in-elevator")
MATRICES = {"folded", "fence"}


@pytest.mark.parametrize(
    ("media", "variation", "kinds"),
    [
        ([SCENE, IVORY_TILE, *THREE_TILES], "fence", ["photo", "colour", *["photo"] * 3]),
        ([SCENE, IVORY_TILE, *THREE_TILES], None, ["photo", "photo", *["colour"] * 3]),
        ([SCENE, *THREE_TILES[:2]], None, ["photo"] * 3),
        (
            ["common/size-guide.png", "common/shared.mp4", "./clip.mp4", "./own.png"],
            None,
            ["shared", "shared", "video", "photo"],
        ),
        ([{"id": "canvas", "canvas": "square"}], None, ["photo"]),
    ],
    ids=["variation template", "most tiles", "too few tiles", "files", "canvas"],
)
def test_what_each_image_is(media: list[Any], variation: str | None, kinds: list[str]) -> None:
    shared = {"common/size-guide.png", "common/shared.mp4"}
    listing = _listing(media=media, etsy={"variation_images": variation})

    assert image_kinds(listing, shared=shared, matrices=MATRICES) == kinds


@pytest.mark.parametrize(
    ("prices", "overrides", "range_"),
    [
        (["24.99 USD", "30.99 USD"], {}, "$24.99 to $30.99"),
        (["24.99 USD"], {"moss": {"XL": "33 USD"}}, "$24.99 to $33"),
        (["349 NOK", "349 NOK"], {}, "349 NOK"),
        (["349 NOK", "402 NOK"], {}, "349 to 402 NOK"),
        ([], {}, None),
    ],
)
def test_prices_read_as_their_lowest_and_highest(
    prices: list[str], overrides: dict[str, Any], range_: str | None
) -> None:
    listing = _listing(price_overrides=overrides)

    assert price_range(listing, [Money.parse(price) for price in prices]) == range_


def test_a_choice_is_named_as_the_seller_named_its_file() -> None:
    listing = _listing(
        garment_profile="tee-1717",
        pricing_plan="pricing-plans/launch-sale-tee-1717.yaml",
        etsy={"description": {"ref": "common-copy/everyday_tee.md"}},
    )

    assert pricing_name(listing) == "Launch sale"
    assert description_name(listing.etsy.description) == "Everyday tee"
    assert description_name(_listing().etsy.description) == "Lead only"
