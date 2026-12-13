from __future__ import annotations

from pathlib import Path

import pytest
import yaml
from pydantic import ValidationError

from etsy_listings.core.config.description import DescriptionConfig
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.listing import (
    EMPTY_DRAFT,
    EtsyListingConfig,
    Listing,
    TemplateMediaEntry,
)
from etsy_listings.core.config.money import Money
from etsy_listings.core.config.pricing_plan import PricingPlan

BASE: dict[str, object] = {
    "garment_profile": "comfort-colors-1717",
    "design": {"default": "designs/take-a-hike.png"},
    "colors": ["black"],
    "brief": "test brief",
    "prices": {"S": "349 NOK"},
    "media": [{"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"}],
}


def _load(**fields: object) -> Listing:
    """``BASE`` with ``fields`` over it, validated in NOK."""
    return Listing.model_validate({**BASE, **fields}, context={"currency": "NOK"})


def _without(*keys: str, **fields: object) -> Listing:
    """``BASE`` without ``keys``, with ``fields`` over it."""
    kept = {key: value for key, value in BASE.items() if key not in keys}
    return Listing.model_validate({**kept, **fields}, context={"currency": "NOK"})


def test_loads_valid_listing(workspace_root: Path) -> None:
    path = workspace_root / "listings" / "take-a-hike" / "listing.yaml"
    listing = Listing.load(path, currency="NOK")
    assert listing.garment_profile == "comfort-colors-1717"
    assert listing.resolved_price("black", "XL") == Money.parse("359 NOK")


# -------------------------------------------------- per-listing Etsy overrides


def test_etsy_overrides_default_to_unset() -> None:
    """No shop section, no shipping-profile override, no variation-images
    template -- a listing that never mentions `etsy:` inherits everything
    from `shop.yaml`'s `listing_defaults` (decision 2)."""
    config = EtsyListingConfig()
    assert (config.section, config.shipping_profile, config.variation_images) == (None, None, None)


def test_a_listing_can_override_section_shipping_profile_and_variation_images() -> None:
    listing = _load(
        etsy={
            "section": "Retro Tees",
            "shipping_profile": "NOK heavy tee",
            "variation_images": "flat-lay-01",
        }
    )

    assert listing.etsy.section == "Retro Tees"
    assert listing.etsy.shipping_profile == "NOK heavy tee"
    assert listing.etsy.variation_images == "flat-lay-01"


def test_design_map_is_kept_as_is() -> None:
    listing = _load(
        design={
            "on-light": "designs/take-a-hike-dark-ink.png",
            "on-dark": "designs/take-a-hike-light-ink.png",
        }
    )
    assert listing.design == {
        "on-light": "designs/take-a-hike-dark-ink.png",
        "on-dark": "designs/take-a-hike-light-ink.png",
    }


def test_an_absent_design_loads_as_an_empty_map() -> None:
    assert _without("design").design == {}


def test_a_light_dark_pair_may_have_empty_slots() -> None:
    """The editor saves each choice as it is made, so even a pair with
    nothing chosen yet survives a reload (spec: *A partial light/dark pair*)."""
    listing = _load(design={"on-light": None, "on-dark": None})
    assert listing.design == {"on-light": None, "on-dark": None}


def test_a_colour_may_have_its_own_design() -> None:
    listing = _load(design={"default": "designs/a.png", "black": "designs/b.png"})
    assert listing.design == {"default": "designs/a.png", "black": "designs/b.png"}


@pytest.mark.parametrize(
    ("design", "message"),
    [
        (
            {"default": "designs/a.png", "on-dark": "designs/b.png"},
            "default cannot be combined with on-light or on-dark",
        ),
        ({"default": None}, "design.default has no file"),
        ({"on-dark": "designs/b.png", "black": None}, "design.black has no file"),
        ({"on-dark": ""}, "design.on-dark has no file"),
        ({"default": "designs/a.png", "ivory": "designs/b.png"}, "not a colour this listing sells"),
        ({"black": "designs/b.png"}, "no base design"),
    ],
)
def test_a_malformed_design_map_is_a_field_error(design: object, message: str) -> None:
    """Malformed rather than incomplete (spec: *Saving, blockers and
    warnings*): each refuses the write, against the ``design`` field, so the
    editor can show it inline."""
    with pytest.raises(ValidationError) as exc:
        _load(design=design)
    [error] = exc.value.errors()
    assert error["loc"] == ("design",)
    assert message in error["msg"]


def test_a_design_map_always_serialises_as_a_map() -> None:
    listing = _load()
    assert listing.model_dump(mode="json")["design"] == {"default": "designs/take-a-hike.png"}


def test_rejects_bare_number_price_naming_the_field() -> None:
    with pytest.raises(ValidationError) as exc_info:
        _load(prices={"S": 349})
    message = str(exc_info.value)
    assert "prices" in message
    assert "S" in message


def test_rejects_currency_mismatch_naming_field_and_expected_currency() -> None:
    with pytest.raises(ValidationError) as exc_info:
        _load(prices={"S": "349 USD"})
    message = str(exc_info.value)
    assert "prices.S" in message
    assert "USD" in message
    assert "NOK" in message


def test_rejects_price_override_currency_mismatch() -> None:
    with pytest.raises(ValidationError) as exc_info:
        _load(colors=["black", "ice-blue"], price_overrides={"ice-blue": {"XXL": "379 USD"}})
    assert "price_overrides.ice-blue.XXL" in str(exc_info.value)


def test_rejects_media_referencing_unlisted_colour() -> None:
    with pytest.raises(ValidationError, match="not-a-listed-colour"):
        _load(
            media=[
                {
                    "id": "flat-lay-01-not-a-listed-colour",
                    "template": "flat-lay-01",
                    "colour": "not-a-listed-colour",
                }
            ]
        )


def test_media_entry_without_colour_is_valid_for_non_colour_matrix_templates() -> None:
    listing = _load(media=[{"id": "colour-chart-01", "template": "colour-chart-01"}])
    entry = listing.media[0]
    assert isinstance(entry, TemplateMediaEntry)
    assert entry.colour is None


def test_media_shared_asset_path_still_works() -> None:
    listing = _load(media=[*BASE["media"], "common-media/sizing-chart.png"])
    assert listing.media[1] == "common-media/sizing-chart.png"


def test_rejects_more_than_twenty_images() -> None:
    with pytest.raises(ValidationError, match="21 images, over Etsy's 20-image limit"):
        _load(media=[f"common-media/asset-{i}.png" for i in range(21)])


# ------------------------------------------------ the gallery's rules

THUMB = {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"}
FEATURED = "common-media/size-guide.mp4"
SECOND = "./close-up.mov"


def _media(*entries: object) -> Listing:
    return _load(media=list(entries))


def test_a_file_ref_with_an_unknown_extension_is_malformed() -> None:
    with pytest.raises(ValidationError, match=r"common-media/size-guide.gif"):
        _media(THUMB, "common-media/size-guide.gif")


def test_a_gallery_without_a_video_is_valid() -> None:
    assert len(_media(THUMB, "common-media/size-guide.png").media) == 2


def test_one_video_at_position_two_is_valid() -> None:
    assert _media(THUMB, FEATURED, "common-media/care.png").media[1] == FEATURED


def test_two_videos_side_by_side_after_the_thumbnail_are_valid() -> None:
    assert _media(THUMB, FEATURED, SECOND).media[2] == SECOND


def test_the_second_video_may_sit_at_the_end_of_the_gallery() -> None:
    images = [f"common-media/{i}.png" for i in range(5)]
    assert _media(THUMB, FEATURED, *images, SECOND).media[-1] == SECOND


def test_twenty_images_and_two_videos_are_both_within_their_own_caps() -> None:
    images = [f"common-media/{i}.png" for i in range(19)]
    assert len(_media(THUMB, FEATURED, *images, SECOND).media) == 22


def test_position_one_may_not_be_a_video() -> None:
    with pytest.raises(ValidationError, match="position 1 is the thumbnail"):
        _media(FEATURED, THUMB)


def test_a_sole_video_is_refused_as_the_thumbnail() -> None:
    with pytest.raises(ValidationError, match="position 1 is the thumbnail"):
        _media(FEATURED)


def test_a_listing_with_a_video_needs_one_at_position_two() -> None:
    with pytest.raises(ValidationError, match="position 2") as exc_info:
        _media(THUMB, "common-media/care.png", FEATURED)
    assert FEATURED in str(exc_info.value)


def test_more_than_two_videos_are_refused() -> None:
    with pytest.raises(ValidationError, match="3 videos, over Etsy's 2-video limit"):
        _media(THUMB, FEATURED, SECOND, "./third.mp4")


def test_etsy_defaults_to_empty_ordinary_values_not_a_sentinel() -> None:
    """`<generate>` is gone: an unset listing's title, tags and description
    are ordinary empty values, not a literal the editor has to special-case."""
    config = EtsyListingConfig()
    assert config.title == ""
    assert config.tags == []
    assert config.description == DescriptionConfig()


def test_a_listing_can_set_a_structured_description() -> None:
    listing = _load(etsy={"description": {"lead": "A relaxed tee.", "text": "Printed to order."}})
    assert listing.etsy.description.lead == "A relaxed tee."
    assert listing.etsy.description.text == "Printed to order."


def test_a_listing_can_set_a_common_copy_ref() -> None:
    listing = _load(etsy={"description": {"lead": "", "ref": "common-copy/comfort-colors.md"}})
    assert listing.etsy.description.ref == "common-copy/comfort-colors.md"


def test_a_listing_rejects_text_and_ref_together() -> None:
    with pytest.raises(ValidationError, match="text and ref"):
        _load(etsy={"description": {"lead": "x", "text": "inline", "ref": "common-copy/x.md"}})


def test_rejects_more_than_thirteen_tags() -> None:
    with pytest.raises(ValidationError, match="13-tag limit"):
        _load(etsy={"tags": [f"tag{i}" for i in range(14)]})


def test_load_missing_file_raises_actionable_error(tmp_path: Path) -> None:
    with pytest.raises(ConfigLoadError, match="not found"):
        Listing.load(tmp_path / "missing.yaml", currency="NOK")


def test_load_wraps_validation_error_with_path(tmp_path: Path) -> None:
    bad_path = tmp_path / "listing.yaml"
    bad_path.write_text(yaml.safe_dump({**BASE, "prices": {"S": 349}}))
    with pytest.raises(ConfigLoadError) as exc_info:
        Listing.load(bad_path, currency="NOK")
    assert str(bad_path) in str(exc_info.value)


# --- pricing plans: prices becomes optional, resolved_price gains a fallback tier ---


def test_pricing_plan_defaults_to_none() -> None:
    listing = _load()
    assert listing.pricing_plan is None


def test_a_listing_with_neither_pricing_plan_nor_prices_still_parses() -> None:
    """ADR-0043: this model stopped owning the price-source refusal. It is a
    `listing_validation.check_price_source` block issue and a
    `gates.check_price_source` refusal -- the same two places every other
    incompleteness is reported from -- so the file is written and the deploy
    is what stops."""
    listing = _without("prices")

    assert listing.pricing_plan is None
    assert listing.prices == {}


PLAN = PricingPlan(garment_profile="comfort-colors-1717", prices={"S": Money.parse("100 NOK")})


def _planned() -> Listing:
    """A listing priced by a pricing plan alone."""
    return _without("prices", pricing_plan="pricing-plans/launch-low.yaml")


def test_a_pricing_plan_reference_alone_leaves_prices_empty() -> None:
    assert _planned().prices == {}


@pytest.mark.parametrize(
    ("listing", "plan", "expected"),
    [
        (_load(price_overrides={"black": {"S": "300 NOK"}}), PLAN, "300 NOK"),
        (_load(), PLAN, "349 NOK"),
        (_planned(), PLAN, "100 NOK"),
        (
            _planned(),
            PricingPlan(
                garment_profile="comfort-colors-1717",
                prices={"S": Money.parse("100 NOK")},
                price_overrides={"black": {"S": "120 NOK"}},
            ),
            "120 NOK",
        ),
    ],
    ids=[
        "listing-override-beats-everything",
        "listing-price-beats-the-plan",
        "plan-when-the-listing-has-none",
        "the-plans-own-colour-override",
    ],
)
def test_resolved_price_takes_the_first_tier_that_names_the_size(
    listing: Listing, plan: PricingPlan, expected: str
) -> None:
    assert listing.resolved_price("black", "S", pricing_plan=plan) == Money.parse(expected)


def test_resolved_price_raises_when_nothing_covers_the_size() -> None:
    with pytest.raises(KeyError):
        _planned().resolved_price("black", "XXXL", pricing_plan=PLAN)


def test_resolved_price_raises_without_a_plan_when_the_size_is_missing() -> None:
    listing = _load()
    with pytest.raises(KeyError):
        listing.resolved_price("black", "XXXL")


# ------------------------------------------------------- the unsaved draft


def test_lifecycle_is_omitted_on_a_working_listing() -> None:
    """Named `lifecycle`, not `status`: the table already has a Status column.
    Working listings do not carry a third value."""
    listing = _load()
    assert listing.lifecycle is None


@pytest.mark.parametrize("value", ["retired", "deleted", "renew"])
def test_lifecycle_accepts_the_three_marks(value: str) -> None:
    listing = _load(lifecycle=value)
    assert listing.lifecycle == value


def test_lifecycle_rejects_a_working_state_written_as_a_value() -> None:
    """Un-retire is deleting the key, not writing `active`."""
    with pytest.raises(ValidationError):
        _load(lifecycle="active")


def test_an_empty_draft_builds_with_nothing_chosen() -> None:
    """What `+ New listing` opens on. Every field is empty rather than
    invented, and nothing about being empty is a validation failure."""
    draft = Listing.empty_draft(currency="NOK")
    assert draft.garment_profile == ""
    assert draft.design == {}
    assert draft.colors == []
    assert draft.media == []
    assert draft.pricing_plan is None
    assert draft.prices == {}
    assert draft.etsy.title == ""
    assert draft.etsy.description == DescriptionConfig()


def test_the_empty_document_validates_as_an_ordinary_listing() -> None:
    """ADR-0043: incompleteness is not a validation failure, so there is no
    separate draft rule and nothing for one to waive. An empty document is a
    listing that has nothing chosen yet -- the banner says what is missing,
    and the stages refuse to deploy it."""
    listing = Listing.model_validate(EMPTY_DRAFT, context={"currency": "NOK"})

    assert listing.pricing_plan is None
    assert listing.prices == {}


@pytest.mark.parametrize(
    ("over", "expected_in_message"),
    [
        (
            {"media": [{"id": "flat-lay-01-ivory", "template": "flat-lay-01", "colour": "ivory"}]},
            "ivory",
        ),
        ({"price_overrides": {"ivory": {"S": "349 NOK"}}}, "ivory"),
        ({"design": {"default": "designs/x.png", "ivory": "designs/y.png"}}, "ivory"),
        ({"prices": {"S": "349 USD"}}, "NOK"),
        ({"etsy": {"title": "x" * 141}}, "140"),
    ],
)
def test_an_incomplete_listing_still_cannot_contradict_itself(
    over: dict[str, object], expected_in_message: str
) -> None:
    """The line ADR-0043 draws: *incomplete* is fine, *malformed* is not.

    Every case here is a field somebody filled in that disagrees with another
    one -- a colour that is not sold, a price in the wrong currency, a title
    over Etsy's limit. Those are what the editor shows inline against the
    field that caused them, and they still refuse the write.
    """
    with pytest.raises(ValidationError) as exc:
        _load(**over)
    assert expected_in_message in str(exc.value)


# ------------------------------------------------------ printify placement


def test_a_printify_placement_is_keyed_like_design() -> None:
    listing = _load(printify_placement={"default": {"x": 0.5, "y": 0.4, "scale": 0.85}})

    assert listing.printify_placement["default"].y == 0.4


def test_a_printify_placement_for_no_design_is_refused() -> None:
    with pytest.raises(ValidationError, match=r"printify_placement\.on-dark names no design"):
        _load(printify_placement={"on-dark": {"x": 0.5, "y": 0.4, "scale": 0.85}})


def test_a_printify_placement_needs_a_positive_scale() -> None:
    with pytest.raises(ValidationError, match="scale"):
        _load(printify_placement={"default": {"x": 0.5, "y": 0.4, "scale": 0}})


# ------------------------------------------------ layers and listing fields


def test_a_mockup_entry_may_name_its_layer_file_and_omits_none() -> None:
    entry = {**THUMB, "layers": "./layers/flat-lay-01-black.yaml"}
    listing = _load(media=[entry])

    assert isinstance(listing.media[0], TemplateMediaEntry)
    assert listing.media[0].layers == "./layers/flat-lay-01-black.yaml"
    assert "layers" not in _load().model_dump()["media"][0]


def test_listing_fields_are_kept_in_order_by_name() -> None:
    fields = {
        "tagline": {"label": "Tagline", "kind": "text", "value": "Long live {listing.name}"},
        "accent": {"label": "Accent", "kind": "colour", "value": "#7a4fd6"},
    }

    listing = _load(fields=fields)

    assert list(listing.fields) == ["tagline", "accent"]
    assert listing.fields["accent"].kind == "colour"
    assert _load().fields == {}


def test_a_field_name_with_a_dot_is_refused() -> None:
    """``{listing.field.a.b}`` could not tell the name from a path."""
    with pytest.raises(ValidationError, match="fields"):
        _load(fields={"a.b": {"label": "A", "kind": "text", "value": ""}})
