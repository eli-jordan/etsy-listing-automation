"""The listings UI's local-only health check (phase 5): does a listing's own
configuration make sense, without asking Etsy or Printify anything.

Table-driven, and pure -- no workspace, no fake client. Each row is a listing (or
template, or video) and the whole list of issues it raises. Everything that needs
a real file on disk (design resolution) uses `tmp_path` the same way
`test_product_gates.py` does; everything else is built from in-memory
`Listing`/`GarmentProfile` objects.
"""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from etsy_listings.core.config.custom_listing import CustomListing
from etsy_listings.core.config.description import DescriptionConfig
from etsy_listings.core.config.garment_profile import BlueprintRef, GarmentProfile, PrintArea
from etsy_listings.core.config.listing import EtsyListingConfig, Listing, TemplateMediaEntry
from etsy_listings.core.config.listing_template import ListingTemplate
from etsy_listings.core.config.listing_validation import (
    CUSTOM_T_SHIRTS_ONLY,
    DELETED_ON_PUBLISHED,
    MISSING_LISTING_YAML,
    RETIRED_ON_NEVER_LIVE,
    CheckInputs,
    Issue,
    SampleFacts,
    TemplateInfo,
    check_lifecycle_verb,
    check_listing,
    check_listing_template,
    check_listing_yaml_present,
    check_videos,
)
from etsy_listings.core.config.media import ProbeFailure, SampleChoice, VideoFacts

PROFILE = GarmentProfile(
    blueprint=BlueprintRef(
        brand="Comfort Colors", model="1717", title="Unisex Garment-Dyed T-shirt"
    ),
    print_provider="Monster Digital",
    placeholder="front",
    print_area=PrintArea(width=100, height=100),
    sizes=["S", "M", "L"],
    colors={"black": "dark", "white": "light"},
)

FLAT_LAY = TemplateInfo(kind="colour-matrix", colours=frozenset({"black", "white"}))
CHART = TemplateInfo(kind="multiple", colours=frozenset())
SIZING = TemplateInfo(kind="single", colours=frozenset())

LIGHT_INK = "designs/light-ink.png"
DARK_INK = "designs/dark-ink.png"
PAIR = {"on-light": DARK_INK, "on-dark": LIGHT_INK}
SIZE_GUIDE = "common-media/size-guide.png"
CLIP = "common-media/size-guide.mp4"
BLACK = TemplateMediaEntry(id="flat-lay-01-black", template="flat-lay-01", colour="black")
WHITE = TemplateMediaEntry(id="flat-lay-01-white", template="flat-lay-01", colour="white")
SAMPLES = {"s1": SampleFacts("Frenchie", frozenset({"v1", "v2"}))}

TITLE = Issue(
    "block",
    "details",
    "Listing Details › Title",
    "etsy.title is empty, and Printify requires it to create a product "
    "(it is also how a re-run recognises the product as this listing's).",
)
LEAD = Issue(
    "block",
    "details",
    "Listing Details › Description",
    "etsy.description.lead is empty. The lead is the opening paragraph a shopper reads, "
    "and deployment is blocked until it is set.",
)
NO_MEDIA = Issue(
    "block",
    "images",
    "Listing Images",
    "No listing images -- Etsy will not publish a listing without one.",
)
NO_COLOURS = Issue(
    "block",
    "variants",
    "Variants › Colours",
    "No colours enabled -- the product would have no variants to sell.",
)
NO_TAGS = Issue(
    "warn",
    "details",
    "Listing Details › Tags",
    "No tags -- Etsy search has nothing to match this listing on.",
)
NO_PRICE = Issue(
    "block",
    "pricing",
    "Pricing",
    "No pricing plan and no prices -- pick a plan, or set a price for every size. "
    "Deployment is blocked until one of them is set.",
)
UNCHOSEN_PROFILE = Issue(
    "block",
    "variants",
    "Variants › Garment profile",
    "no garment_profile set, and every stage needs one to know what is being printed.\n"
    "Pick one in the listings editor's Variants tab, or write it in listing.yaml.",
)
NO_DESIGN = Issue("block", "variants", "Artwork", "No design is chosen for this listing yet")
LINK_WHERE = "Artwork · Link the two designs if one is all this listing needs"
ONLY_DARK_IN_USE = Issue(
    "warn",
    "variants",
    LINK_WHERE,
    "Only the design for dark shirts is in use — no light shirt you sell needs "
    "the design for light shirts",
)
NO_SAMPLES_YET = Issue(
    "block",
    "images",
    "Listing Images",
    "Mockup photos print a sample's proof, and this listing has none yet. Add a sample on the "
    "Customisation tab and generate its proofs, or use your own photos.",
)


def _unknown_profile(name: str) -> Issue:
    return Issue(
        "block",
        "variants",
        "Variants › Garment profile",
        f"Garment profile {name!r} does not exist in this workspace.",
    )


def _unclassified(names: str, verb: str = "isn't", severity: Any = "block") -> Issue:
    return Issue(
        severity,
        "variants",
        "Fix it in garment-profiles/comfort-colors-1717.yaml",
        f"{names} {verb} marked light or dark in the comfort-colors-1717 garment profile",
    )


def _empty_slot(tone: str, names: str, noun: str) -> Issue:
    return Issue(
        "block",
        "variants",
        f"Artwork · For {tone} shirts",
        f"{names} {noun}, but no design for {tone} shirts is chosen",
    )


def _images(where: str, message: str, severity: Any = "block") -> Issue:
    return Issue(severity, "images", where, message)


def _scene(template: str, message: str) -> Issue:
    return _images(f"Listing Images › {template}", message)


def _too_small(width: int, height: int) -> Issue:
    return Issue(
        "block",
        "variants",
        "Design",
        f"design.png is {width}x{height}, too small for this garment's 100x100 print area.\n"
        "It needs at least 90x90 (90% of the print area on each axis).\n"
        "Re-export the design at that size or larger -- it is never upscaled for you, "
        "because a blurry print is only ever discovered by a customer.",
    )


def _custom_garment(said: str) -> Issue:
    return Issue(
        "block",
        "variants",
        "Variants › Garment profile",
        f"{CUSTOM_T_SHIRTS_ONLY}: garment profile 'comfort-colors-1717' {said}, and a custom "
        "listing goes on Etsy in the T-shirts category with T-shirt sizes. Choose a T-shirt "
        "garment profile.",
    )


def _design(tmp_path: Path, size: tuple[int, int] = (100, 100)) -> Path:
    path = tmp_path / "design.png"
    Image.new("RGBA", size, (0, 0, 0, 0)).save(path)
    return path


def _listing(
    *,
    garment_profile: str = "comfort-colors-1717",
    colors: list[str] | None = None,
    media: list[TemplateMediaEntry | str] | None = None,
    title: str = "Take A Hike Tee",
    description: str | DescriptionConfig = "A retro sunset scene.",
    tags: list[str] | None = None,
    variation_images: str | None = None,
    **fields: Any,
) -> Listing:
    """The fixture listing, clean; ``fields`` replace its other fields. A custom listing
    gets the default ``custom:`` block, which raises nothing of its own."""
    lead = description if isinstance(description, DescriptionConfig) else None
    listing = Listing(
        garment_profile=garment_profile,
        design={"default": "designs/take-a-hike.png"},
        colors=colors if colors is not None else ["black", "white"],
        brief="A retro sunset mountain scene.",
        prices={"S": "349 NOK"},
        media=media if media is not None else [BLACK],
        etsy=EtsyListingConfig(
            title=title,
            description=lead or DescriptionConfig(lead=str(description)),
            tags=tags if tags is not None else ["hiking"],
            variation_images=variation_images,
        ),
    )
    if fields.get("kind") == "custom":
        fields.setdefault("custom", CustomListing())
    return listing.model_copy(update=fields)


def _sampled(entry: TemplateMediaEntry, sample: str, proof: str) -> TemplateMediaEntry:
    return entry.model_copy(update={"sample": SampleChoice(id=sample, proof=proof)})


def _profile(**update: object) -> GarmentProfile:
    """Validated, so a bare tone in ``colors`` becomes a colour as it does in a file."""
    return GarmentProfile.model_validate({**PROFILE.model_dump(), **update})


def _hoodie(title: str) -> GarmentProfile:
    return _profile(blueprint=BlueprintRef(brand="Gildan", model="18500", title=title))


def _colours(count: int) -> list[str]:
    return ["black", *(f"colour-{number}" for number in range(2, count + 1))]


def _all_dark(count: int, sizes: list[str]) -> GarmentProfile:
    return _profile(sizes=sizes, colors=dict.fromkeys(_colours(count), "dark"))


def _check(
    listing: Listing,
    *,
    garment_profile: GarmentProfile | None = PROFILE,
    garment_profile_names: list[str] | None = None,
    design_paths: dict[str, Path] | None = None,
    templates: dict[str, TemplateInfo] | None = None,
    published: bool | None = None,
    description_ref_error: str | None = None,
    videos: dict[str, VideoFacts | ProbeFailure] | None = None,
    samples: dict[str, SampleFacts] | None = None,
) -> list[Issue]:
    return check_listing(
        listing,
        CheckInputs(
            garment_profile=garment_profile,
            garment_profile_names=(
                garment_profile_names
                if garment_profile_names is not None
                else ["comfort-colors-1717"]
            ),
            templates=templates if templates is not None else {"flat-lay-01": FLAT_LAY},
            description_ref_error=description_ref_error,
            videos=videos if videos is not None else {},
            samples=samples if samples is not None else {},
        ),
        design_paths=design_paths if design_paths is not None else {},
        published=published,
    )


def case(name: str, listing: Listing | None, *issues: Issue, **inputs: Any) -> Any:
    """One row: ``listing`` (the clean fixture when ``None``) checked with ``inputs`` raises
    exactly ``issues``. ``design=(w, h)`` writes a design of that size as its default file."""
    return pytest.param(listing or _listing(), inputs, list(issues), id=name)


CHECK_LISTING = [
    # Copy is concrete.
    case("test_an_empty_title_blocks_and_names_the_title", _listing(title=""), TITLE),
    # A real regression: the description's own failure used to be reported under the
    # Title field, so fixing the title never cleared an issue about the description.
    case(
        "test_an_empty_lead_blocks_and_names_the_description_not_the_title",
        _listing(description=""),
        LEAD,
    ),
    case(
        "test_both_empty_blocks_on_both_independently",
        _listing(title="", description=""),
        TITLE,
        LEAD,
    ),
    case("test_real_copy_raises_no_issue", None),
    # The lead is required regardless of the body: a listing-specific `text` filled in
    # must not quiet the lead's own block.
    case(
        "test_a_non_empty_body_does_not_excuse_an_empty_lead",
        _listing(description=DescriptionConfig(lead="", text="Printed to order.")),
        LEAD,
    ),
    # Description refs.
    case(
        "test_a_ref_error_blocks_and_names_the_description",
        _listing(description=DescriptionConfig(lead="Lead.", ref="common-copy/missing.md")),
        Issue(
            "block",
            "details",
            "Listing Details › Description",
            "'common-copy/missing.md': file not found",
        ),
        description_ref_error="'common-copy/missing.md': file not found",
    ),
    case(
        "test_no_ref_error_raises_no_issue",
        _listing(description=DescriptionConfig(lead="Lead.", ref="common-copy/comfort-colors.md")),
    ),
    # The caller only attempts the load when a ref is set; this guards the shape even
    # if it ever passed one anyway.
    case(
        "test_a_ref_error_is_ignored_when_the_listing_has_no_ref",
        None,
        description_ref_error="should never be used",
    ),
    # Design resolution.
    case(
        "test_a_design_too_small_blocks_and_names_the_key",
        None,
        _too_small(10, 10),
        design=(10, 10),
    ),
    # Each custom order prints its own file; the listing's design only shows the style.
    case(
        "test_a_custom_listing_s_design_is_never_printed_so_its_size_doesn_t_block",
        _listing(kind="custom"),
        NO_SAMPLES_YET,
        design=(10, 10),
    ),
    case(
        "test_a_custom_listing_on_a_t_shirt_has_no_garment_issue",
        _listing(kind="custom"),
        NO_SAMPLES_YET,
    ),
    # Custom listings deploy into Etsy's T-shirts category with its size scale.
    *(
        case(
            f"test_a_custom_listing_on_anything_but_a_t_shirt_blocks_deploy[{title or 'untitled'}]",
            _listing(kind="custom"),
            NO_SAMPLES_YET,
            _custom_garment(said),
            garment_profile=_hoodie(title),
        )
        for title, said in [
            ("Unisex Heavy Blend Hooded Sweatshirt", "is a Unisex Heavy Blend Hooded Sweatshirt"),
            ("Ceramic Mug 11oz", "is a Ceramic Mug 11oz"),
            ("", "(Gildan 18500) has no blueprint title saying"),
        ]
    ),
    case(
        "test_a_stock_listing_on_anything_but_a_t_shirt_has_no_garment_issue",
        None,
        garment_profile=_hoodie("Ceramic Mug 11oz"),
    ),
    case("test_a_resolvable_design_raises_no_issue", None, design=(100, 100)),
    # Design resolution needs a print area to check against.
    case(
        "test_no_garment_profile_skips_the_design_check_entirely",
        None,
        garment_profile=None,
        design=(1, 1),
    ),
    # Gallery, colours and garment profile present.
    case("test_no_media_blocks", _listing(media=[]), NO_MEDIA),
    case("test_no_colours_blocks", _listing(colors=[], media=[SIZE_GUIDE]), NO_COLOURS),
    case(
        "test_an_unknown_garment_profile_blocks",
        _listing(garment_profile="does-not-exist"),
        _unknown_profile("does-not-exist"),
        garment_profile_names=[],
    ),
    # Template kind against colour.
    case(
        "test_a_colour_matrix_entry_with_no_colour_blocks",
        _listing(media=[TemplateMediaEntry(id="flat-lay-01", template="flat-lay-01", colour=None)]),
        _scene("flat-lay-01", "'flat-lay-01' is a colour-matrix template and needs a colour."),
    ),
    case(
        "test_a_multiple_entry_naming_a_colour_blocks",
        _listing(
            media=[
                TemplateMediaEntry(
                    id="colour-chart-01-black", template="colour-chart-01", colour="black"
                )
            ]
        ),
        _scene(
            "colour-chart-01",
            "'colour-chart-01' is a multiple template and must not name a colour.",
        ),
        templates={"colour-chart-01": CHART},
    ),
    case(
        "test_a_single_entry_naming_a_colour_blocks",
        _listing(
            media=[
                TemplateMediaEntry(id="sizing-chart-black", template="sizing-chart", colour="black")
            ]
        ),
        _scene("sizing-chart", "'sizing-chart' is a single template and must not name a colour."),
        templates={"sizing-chart": SIZING},
    ),
    case(
        "test_a_correctly_shaped_entry_raises_no_issue",
        _listing(media=[TemplateMediaEntry(id="sizing-chart", template="sizing-chart")]),
        templates={"sizing-chart": SIZING},
    ),
    case(
        "test_a_bare_image_path_entry_is_never_a_kind_mismatch",
        _listing(media=[SIZE_GUIDE]),
        templates={},
    ),
    # Variation images.
    case(
        "test_a_template_not_in_media_blocks",
        _listing(variation_images="flat-lay-01", media=[SIZE_GUIDE]),
        _images(
            "Listing Images",
            "'flat-lay-01' is set as the colour-swatch template, but nothing in media: "
            "references it.",
        ),
    ),
    case(
        "test_full_colour_coverage_raises_no_warning",
        _listing(media=[BLACK, WHITE], variation_images="flat-lay-01"),
    ),
    case(
        "test_a_colour_missing_from_the_swatch_template_warns_with_its_name",
        _listing(variation_images="flat-lay-01"),
        _images(
            "Listing Images",
            "'flat-lay-01' has no image for: white -- those colours will have no Etsy swatch.",
            "warn",
        ),
    ),
    case("test_no_tags_warns", _listing(tags=[]), NO_TAGS),
    # Tone classification is mandatory shared garment data (spec: *Artwork resolution*):
    # an enabled colour the profile does not classify blocks deploying, in either base
    # mode, and names the file to fix.
    case(
        "test_an_unclassified_colour_blocks_naming_the_profile_file",
        _listing(colors=["black", "forest"]),
        _unclassified("Forest"),
    ),
    case(
        "test_several_unclassified_colours_are_one_issue",
        _listing(colors=["forest", "black", "heather"]),
        _unclassified("Forest and Heather", "aren't"),
    ),
    case(
        "test_no_garment_profile_skips_the_tone_check",
        _listing(colors=["not-a-real-colour"], media=[SIZE_GUIDE]),
        garment_profile=None,
    ),
    # The blockers and the warning of docs/features/multi-artwork-20260928/interactions.md
    # Part 1 §10, with Part 2 §9's `where` text.
    case("test_no_design_blocks", _listing(design={}), NO_DESIGN),
    # Both slots empty says one thing, not one blocker per tone.
    case(
        "test_an_empty_pair_is_no_design_and_nothing_else",
        _listing(design={"on-light": None, "on-dark": None}),
        NO_DESIGN,
    ),
    case(
        "test_a_custom_listing_with_no_design_and_its_own_photos_has_no_artwork_issue",
        _listing(media=["./front.jpg"], design={}, kind="custom"),
    ),
    case(
        "test_a_needed_slot_left_empty_blocks_naming_its_colours",
        _listing(design={"on-dark": LIGHT_INK}),
        _empty_slot("light", "White", "is a light shirt"),
    ),
    case(
        "test_one_colour_needing_a_slot_is_named",
        _listing(colors=["white", "black", "ivory"], design={"on-light": DARK_INK}),
        _empty_slot("dark", "Black", "is a dark shirt"),
        garment_profile=_profile(colors={"black": "dark", "white": "light", "ivory": "light"}),
    ),
    case(
        "test_several_colours_needing_a_slot_are_named_together",
        _listing(colors=["white", "black", "ivory"], design={"on-dark": LIGHT_INK}),
        _empty_slot("light", "White and Ivory", "are light shirts"),
        garment_profile=_profile(colors={"black": "dark", "white": "light", "ivory": "light"}),
    ),
    # Spec acceptance 7: a partial pair whose automatic colours are all dark deploys,
    # with a warning pointing at the unneeded configuration.
    case(
        "test_one_slot_in_use_warns_and_deploys",
        _listing(colors=["black"], design={"on-light": None, "on-dark": LIGHT_INK}),
        ONLY_DARK_IN_USE,
    ),
    # A direct exception is considered before deciding which base slots are needed.
    case(
        "test_a_colour_exception_leaves_the_slot_calculation",
        _listing(design={"on-dark": LIGHT_INK, "white": "designs/white-special.png"}),
        ONLY_DARK_IN_USE,
    ),
    case("test_both_slots_in_use_is_quiet", _listing(design=PAIR)),
    # A `multiple` scene shows colours the listing may not sell, and each layer prints
    # what its colour resolves to (spec: *Artwork resolution*).
    case(
        "test_a_depicted_colour_needs_its_slot_too",
        _listing(
            colors=["black"],
            media=[TemplateMediaEntry(id="chart", template="chart")],
            design={"on-dark": LIGHT_INK},
        ),
        _empty_slot("light", "White", "is a light shirt"),
        ONLY_DARK_IN_USE,
        templates={"chart": TemplateInfo(kind="multiple", colours=frozenset({"black", "white"}))},
    ),
    case(
        "test_an_unclassified_depicted_colour_blocks_in_light_dark_mode",
        _listing(
            colors=["black"], media=[TemplateMediaEntry(id="chart", template="chart")], design=PAIR
        ),
        _unclassified("Heather"),
        ONLY_DARK_IN_USE,
        templates={"chart": TemplateInfo(kind="multiple", colours=frozenset({"black", "heather"}))},
    ),
    # One design for every shirt needs no tone for a colour it only depicts.
    case(
        "test_an_unclassified_depicted_colour_is_fine_with_one_design",
        _listing(colors=["black"], media=[TemplateMediaEntry(id="chart", template="chart")]),
        templates={"chart": TemplateInfo(kind="multiple", colours=frozenset({"black", "heather"}))},
    ),
    # The tool does not guess which base file a photograph shows.
    case(
        "test_a_colourless_single_scene_blocks_in_light_dark_mode",
        _listing(media=[BLACK, TemplateMediaEntry(id="sizing", template="sizing")], design=PAIR),
        _scene(
            "sizing",
            "'sizing' doesn't say which shirt colour it shows, so it can't choose between "
            "the designs for light and dark shirts. Name its colour in the calibrator, or "
            "remove it from this listing.",
        ),
        templates={"flat-lay-01": FLAT_LAY, "sizing": SIZING},
    ),
    case(
        "test_a_colourless_single_scene_is_fine_with_one_design",
        _listing(media=[BLACK, TemplateMediaEntry(id="sizing", template="sizing")]),
        templates={"flat-lay-01": FLAT_LAY, "sizing": SIZING},
    ),
    case(
        "test_a_single_scene_that_names_its_colour_resolves",
        _listing(media=[TemplateMediaEntry(id="sizing", template="sizing")], design=PAIR),
        templates={"sizing": TemplateInfo(kind="single", colours=frozenset({"white"}))},
    ),
    case(
        "test_multiple_problems_all_surface_together",
        _listing(colors=[], media=[], tags=[], title=""),
        _unknown_profile("comfort-colors-1717"),
        NO_COLOURS,
        NO_MEDIA,
        TITLE,
        NO_TAGS,
        garment_profile_names=[],
    ),
    # The state a listing starts in, now that the editor *is* the create form: each is
    # something that has to be picked before the listing can mean anything.
    case(
        "test_no_garment_profile_says_so_rather_than_quoting_an_empty_name",
        _listing(garment_profile=""),
        UNCHOSEN_PROFILE,
    ),
    # A name of one space passed the engine's pre-flight (`.strip()`) and failed the
    # banner's (`not listing.garment_profile`), so `apply` and the editor disagreed.
    case(
        "test_a_whitespace_only_garment_profile_is_unchosen_not_missing",
        _listing(garment_profile=" "),
        UNCHOSEN_PROFILE,
    ),
    # A different mistake with a different remedy: unfinished, or wrong.
    case(
        "test_a_named_profile_that_does_not_exist_still_quotes_it",
        _listing(garment_profile="no-such"),
        _unknown_profile("no-such"),
        garment_profile_names=["other"],
    ),
    # The one rule shared with `Listing` itself, which refuses to *write* a listing in
    # this state and waives it only for an unsaved draft.
    case(
        "test_no_price_source_blocks_on_the_pricing_tab",
        _listing(prices={}, pricing_plan=None),
        NO_PRICE,
    ),
    case(
        "test_a_pricing_plan_alone_satisfies_it",
        _listing(prices={}, pricing_plan="pricing-plans/tee.yaml"),
    ),
    case(
        "test_check_listing_surfaces_the_wrong_verb_when_it_knows_published",
        _listing(lifecycle="deleted"),
        Issue("block", "details", "lifecycle", DELETED_ON_PUBLISHED),
        published=True,
    ),
    case(
        "test_more_than_100_configured_variants_warns_on_the_variants_tab",
        _listing(colors=_colours(18)),
        Issue(
            "warn",
            "variants",
            "Variants › Colours",
            "18 colours × 6 sizes configures 108 variants; Printify allows at most 100 "
            "per product. Disable at least 2 colours or reduce the garment profile's sizes.",
        ),
        garment_profile=_all_dark(18, ["S", "M", "L", "XL", "2XL", "3XL"]),
    ),
    case(
        "test_exactly_100_configured_variants_does_not_warn",
        _listing(colors=_colours(20)),
        garment_profile=_all_dark(20, ["S", "M", "L", "XL", "2XL"]),
    ),
    case(
        "test_check_listing_reports_the_videos_it_is_handed",
        _listing(media=[BLACK, CLIP]),
        _scene(CLIP, f"{CLIP} runs 2.0 s; Etsy takes videos of 3–15 seconds."),
        videos={
            CLIP: VideoFacts(
                size_bytes=8_366_289, duration_seconds=2.0, width=1440, height=1440, has_audio=False
            )
        },
    ),
    # A custom listing's mockup photos print one of its samples' proofs each.
    case(
        "test_a_mockup_naming_a_proof_that_exists_is_fine",
        _listing(kind="custom", media=[_sampled(BLACK, "s1", "v2")]),
        samples=SAMPLES,
    ),
    case(
        "test_a_mockup_naming_no_sample_blocks_naming_its_scene",
        _listing(kind="custom", media=[_sampled(BLACK, "s1", "v1"), WHITE]),
        _images("Listing Images", "Image 2: choose a sample for flat-lay-01 · white."),
        samples=SAMPLES,
    ),
    case(
        "test_a_removed_sample_blocks",
        _listing(kind="custom", media=[_sampled(BLACK, "s2", "v1")]),
        _images(
            "Listing Images",
            "Image 1: sample s2 was removed. Choose another sample for flat-lay-01 · black.",
        ),
        samples=SAMPLES,
    ),
    case(
        "test_a_proof_made_again_since_blocks",
        _listing(kind="custom", media=[_sampled(BLACK, "s1", "v3")]),
        _images(
            "Listing Images",
            "Image 1: Frenchie's proof v3 is gone, made again since. Choose a proof for "
            "flat-lay-01 · black.",
        ),
        samples=SAMPLES,
    ),
    case(
        "test_each_mockup_of_one_scene_is_checked_for_its_own_sample_by_position",
        _listing(
            kind="custom",
            media=[
                _sampled(BLACK, "s1", "v1"),
                _sampled(BLACK.model_copy(update={"id": "flat-lay-01-black-2"}), "s2", "v1"),
            ],
        ),
        _images(
            "Listing Images",
            "Image 2: sample s2 was removed. Choose another sample for flat-lay-01 · black.",
        ),
        samples=SAMPLES,
    ),
    case("test_with_no_samples_the_issue_says_to_add_one", _listing(kind="custom"), NO_SAMPLES_YET),
    case(
        "test_samples_without_proofs_say_to_generate_them",
        _listing(kind="custom"),
        _images(
            "Listing Images",
            "Mockup photos print a sample's proof, and this listing has none yet. Generate "
            "proofs for the samples on the Customisation tab, or use your own photos.",
        ),
        samples={"s1": SampleFacts("Frenchie", frozenset())},
    ),
    case(
        "test_the_listings_own_photos_need_no_sample",
        _listing(kind="custom", media=["./front.jpg"]),
    ),
    case(
        "test_a_stock_listing_ignores_a_kept_sample_choice",
        _listing(media=[_sampled(BLACK, "gone", "v9")]),
    ),
]


@pytest.mark.parametrize(("listing", "inputs", "expected"), CHECK_LISTING)
def test_check_listing(
    listing: Listing, inputs: dict[str, Any], expected: list[Issue], tmp_path: Path
) -> None:
    inputs = dict(inputs)
    if (size := inputs.pop("design", None)) is not None:
        inputs["design_paths"] = {"default": _design(tmp_path, size)}
    assert _check(listing, **inputs) == expected


@pytest.mark.parametrize(
    ("verb", "published", "expected"),
    [
        ("deleted", True, [Issue("block", "details", "lifecycle", DELETED_ON_PUBLISHED)]),
        ("retired", False, [Issue("block", "details", "lifecycle", RETIRED_ON_NEVER_LIVE)]),
        ("deleted", False, []),
        ("retired", True, []),
        (None, True, []),
        (None, False, []),
    ],
)
def test_a_wrong_lifecycle_verb_blocks_and_the_right_or_no_verb_is_silent(
    verb: str | None, *, published: bool, expected: list[Issue]
) -> None:
    """Lifecycle intent: the wrong verb is blocked, never rewritten as the right one."""
    assert check_lifecycle_verb(verb, published=published) == expected


def test_the_wrong_verb_leads_with_the_consequence_and_names_the_right_one() -> None:
    for message, remedy in [(DELETED_ON_PUBLISHED, "retire"), (RETIRED_ON_NEVER_LIVE, "delete")]:
        first, *rest = message.splitlines()
        assert first.startswith("this listing has")
        assert any(remedy in line.lower() for line in rest)


def test_a_missing_listing_yaml_is_not_consent_and_a_present_one_is_silent() -> None:
    assert check_listing_yaml_present(present=False) == [
        Issue("block", "details", "lifecycle", MISSING_LISTING_YAML)
    ]
    assert "not consent" in MISSING_LISTING_YAML
    assert check_listing_yaml_present(present=True) == []


GOOD_VIDEO = VideoFacts(
    size_bytes=8_366_289, duration_seconds=5.73, width=1440, height=1440, has_audio=False
)


def _clip(message: str, severity: Any = "block", ref: str = CLIP) -> Issue:
    return _scene(ref, f"{ref} {message}")


@pytest.mark.parametrize(
    ("facts", "expected"),
    [
        pytest.param(GOOD_VIDEO, [], id="inside-every-limit"),
        pytest.param(
            VideoFacts(
                size_bytes=100_000_000, duration_seconds=3.0, width=500, height=900, has_audio=False
            ),
            [],
            id="at-every-edge",
        ),
        # No aspect rule applies.
        pytest.param(replace(GOOD_VIDEO, width=2000, height=500), [], id="any-aspect"),
        pytest.param(
            replace(GOOD_VIDEO, size_bytes=100_000_001),
            [_clip("is 100.0 MB, over Etsy's 100 MB limit for a video.")],
            id="over-100-mb",
        ),
        pytest.param(
            replace(GOOD_VIDEO, duration_seconds=2.0),
            [_clip("runs 2.0 s; Etsy takes videos of 3–15 seconds.")],
            id="under-3-s",
        ),
        pytest.param(
            replace(GOOD_VIDEO, duration_seconds=20.0),
            [_clip("runs 20.0 s; Etsy takes videos of 3–15 seconds.")],
            id="over-15-s",
        ),
        # The shorter side, whichever it is: a banner is refused as surely as a square.
        pytest.param(
            replace(GOOD_VIDEO, width=1920, height=400),
            [_clip("is 1920x400; Etsy needs at least 500 px on the shorter side.")],
            id="short-side",
        ),
        pytest.param(
            ProbeFailure("has no video stream"),
            [_clip("has no video stream. Etsy takes an MP4 or MOV video with a picture.")],
            id="unreadable",
        ),
        pytest.param(
            replace(GOOD_VIDEO, has_audio=True),
            [
                _images(
                    f"Listing Images › {CLIP}",
                    f"{CLIP} has a sound track; Etsy strips the sound, so buyers see it silent.",
                    "info",
                )
            ],
            id="audio",
        ),
        # Every broken limit is its own block.
        pytest.param(
            VideoFacts(
                size_bytes=200_000_000, duration_seconds=1.0, width=320, height=240, has_audio=False
            ),
            [
                _clip("is 200.0 MB, over Etsy's 100 MB limit for a video."),
                _clip("runs 1.0 s; Etsy takes videos of 3–15 seconds."),
                _clip("is 320x240; Etsy needs at least 500 px on the shorter side."),
            ],
            id="every-broken-limit",
        ),
        pytest.param(
            {"./close-up.mov": ProbeFailure("was not found")},
            [
                _clip(
                    "was not found. Etsy takes an MP4 or MOV video with a picture.",
                    ref="./close-up.mov",
                )
            ],
            id="names-the-images-tab-and-the-file",
        ),
    ],
)
def test_videos_against_etsy_s_limits(
    facts: VideoFacts | ProbeFailure | dict[str, ProbeFailure], expected: list[Issue]
) -> None:
    """Etsy's help page is the gate: the API itself took a 20 s clip, so nothing past
    this point would catch one."""
    videos = facts if isinstance(facts, dict) else {CLIP: facts}
    assert check_videos(videos) == expected


def _template(**overrides: object) -> ListingTemplate:
    document: dict[str, object] = {
        "garment_profile": "comfort-colors-1717",
        "colors": ["black", "white"],
        "prices": {"S": "349 NOK"},
        "media": [{"template": "flat-lay-01", "colour": "black"}],
        **overrides,
    }
    return ListingTemplate.model_validate(document)


GONE_REF = "'common-copy/gone.md': not found"
TEMPLATE_CLIP = "./assets/clip.mp4"


@pytest.mark.parametrize(
    ("template", "inputs", "expected"),
    [
        pytest.param(_template(), {}, [], id="test_a_complete_template_has_no_issues"),
        # Design, brief, title, tags and lead are absent on purpose, not missing.
        pytest.param(
            _template(colors=[], media=[]),
            {},
            [NO_COLOURS, NO_MEDIA],
            id="test_no_design_brief_title_tags_or_lead_is_ever_an_issue",
        ),
        pytest.param(
            _template(colors=["black", "forest"]),
            {},
            [_unclassified("Forest", severity="warn")],
            id="test_an_unclassified_colour_only_warns_because_any_block_refuses_the_save",
        ),
        pytest.param(
            _template(colors=[], media=["common-media/chart.png"]),
            {},
            [NO_COLOURS],
            id="test_no_colours_enabled_blocks",
        ),
        pytest.param(
            _template(),
            {"garment_profile": None, "garment_profile_names": ()},
            [_unknown_profile("comfort-colors-1717")],
            id="test_an_unknown_garment_profile_blocks",
        ),
        pytest.param(_template(prices={}), {}, [NO_PRICE], id="test_no_price_source_blocks"),
        pytest.param(_template(media=[]), {}, [NO_MEDIA], id="test_an_empty_gallery_blocks"),
        pytest.param(
            _template(media=[{"template": "flat-lay-01"}]),
            {},
            [
                _scene(
                    "flat-lay-01", "'flat-lay-01' is a colour-matrix template and needs a colour."
                )
            ],
            id="test_a_template_kind_mismatch_blocks",
        ),
        pytest.param(
            _template(etsy={"variation_images": "colour-chart-01"}),
            {},
            [
                _images(
                    "Listing Images",
                    "'colour-chart-01' is set as the colour-swatch template, but nothing in "
                    "media: references it.",
                )
            ],
            id="test_variation_images_are_checked_as_a_listing_s_are",
        ),
        pytest.param(
            _template(etsy={"description": {"ref": "common-copy/gone.md"}}),
            {"description_ref_error": GONE_REF},
            [Issue("block", "details", "Listing Details › Description", GONE_REF)],
            id="test_an_unresolvable_description_ref_blocks",
        ),
        pytest.param(
            _template(media=[{"template": "flat-lay-01", "colour": "black"}, TEMPLATE_CLIP]),
            {"videos": {TEMPLATE_CLIP: ProbeFailure("is missing")}},
            [
                _clip(
                    "is missing. Etsy takes an MP4 or MOV video with a picture.", ref=TEMPLATE_CLIP
                )
            ],
            id="test_a_video_etsy_would_refuse_blocks",
        ),
    ],
)
def test_check_listing_template(
    template: ListingTemplate, inputs: dict[str, Any], expected: list[Issue]
) -> None:
    """A listing template is checked with the listing's own production checks, and none
    about a design, a brief or copy."""
    values: dict[str, Any] = {
        "garment_profile": PROFILE,
        "garment_profile_names": ("comfort-colors-1717",),
        "templates": {"flat-lay-01": FLAT_LAY, "colour-chart-01": CHART},
        **inputs,
    }
    assert check_listing_template(template, CheckInputs(**values)) == expected
