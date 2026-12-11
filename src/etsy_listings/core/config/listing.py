from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any, Final, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    ValidationInfo,
    field_validator,
    model_validator,
)

from etsy_listings.core.config.artwork import BASE_KEYS, DEFAULT, TONE_KEYS, is_light_dark
from etsy_listings.core.config.custom_listing import CustomListing, ListingKind
from etsy_listings.core.config.description import DescriptionConfig
from etsy_listings.core.config.errors import (
    load_model,
)
from etsy_listings.core.config.media import (
    MAX_IMAGES,
    MAX_VIDEOS,
    ListingTemplateMedia,
    MediaKind,
    MockupChoice,
    UnknownMediaTypeError,
    entry_ref,
    media_kind,
)
from etsy_listings.core.config.media import MediaEntry as MediaEntry
from etsy_listings.core.config.media import TemplateMediaEntry as TemplateMediaEntry
from etsy_listings.core.config.money import Money, require_currency
from etsy_listings.core.config.pricing_plan import PricingPlan
from etsy_listings.core.config.printify_placement import PrintifyPlacement
from etsy_listings.core.config.template_positions import TemplatePositions

EMPTY_DRAFT: Final[dict[str, Any]] = {
    "garment_profile": "",
    "design": {},
    "colors": [],
    "brief": "",
    "prices": {},
    "pricing_plan": None,
    "price_overrides": {},
    "etsy": {},
    "media": [],
}
"""A new listing before anything has been chosen: nothing set, nothing invented.

Deliberately *not* ``listing_creation.ListingStub``, which fills in a design,
a garment profile and a pricing plan. The CLI's ``new`` picker can, because it
asked the questions first; the editor opens before any of them have been asked,
and inventing an answer there would show the user a value they never picked.
"""

MAX_TAGS = 13
MAX_TAG_LENGTH = 20
MAX_TITLE_LENGTH = 140


DesignField = dict[str, str | None]
"""The listing's complete artwork map (ADR-0053, docs/features/multi-artwork-20260928/spec.md).

Reserved base keys -- ``default``, or ``on-light``/``on-dark`` -- and colour
keys, each a workspace-rooted ref. Only a tone key may be ``None``: a slot
the seller has not filled yet. *Which* file a colour prints is
`config/artwork.py`'s question, never a reader's (ADR-0053)."""


def _check_design_entry(key: str, ref: str | None, colors: list[str] | None) -> None:
    if key in TONE_KEYS.values():
        if ref is not None and not ref.strip():
            raise ValueError(f"design.{key} has no file; leave it null until one is chosen")
        return
    if ref is None or not ref.strip():
        raise ValueError(
            f"design.{key} has no file; only on-light and on-dark may be left unchosen"
        )
    if key != DEFAULT and colors is not None and key not in colors:
        raise ValueError(
            f"design.{key} is not a colour this listing sells -- a key other than "
            f"default, on-light and on-dark must name one of colors"
        )


def _refuse_malformed_design(design: Mapping[str, str | None], colors: list[str] | None) -> None:
    if DEFAULT in design and is_light_dark(design):
        raise ValueError(
            "design: default cannot be combined with on-light or on-dark -- a listing "
            "prints one design on every shirt, or one for light shirts and one for dark"
        )
    for key, ref in design.items():
        _check_design_entry(key, ref, colors)
    has_colour_keys = any(key not in BASE_KEYS for key in design)
    if has_colour_keys and not any(key in design for key in BASE_KEYS):
        raise ValueError(
            "design has colour-specific designs but no base design -- set default, or "
            "on-light and on-dark, for the colours without their own"
        )


def _check_gallery(media: Sequence[MediaEntry | ListingTemplateMedia]) -> None:
    try:
        kinds: list[MediaKind] = [media_kind(entry) for entry in media]
    except UnknownMediaTypeError as exc:
        raise ValueError(str(exc)) from exc

    images = kinds.count("image")
    if images > MAX_IMAGES:
        raise ValueError(f"media has {images} images, over Etsy's {MAX_IMAGES}-image limit")
    videos = [entry_ref(entry) for entry, kind in zip(media, kinds, strict=True) if kind == "video"]
    if len(videos) > MAX_VIDEOS:
        raise ValueError(
            f"media has {len(videos)} videos, over Etsy's {MAX_VIDEOS}-video limit: "
            f"{', '.join(map(str, videos))}"
        )
    if not videos:
        return
    if kinds[0] == "video":
        raise ValueError(
            f"media position 1 is the thumbnail and must be an image, not the video "
            f"{videos[0]}; put an image first and the video at position 2"
        )
    if kinds[1] != "video":
        raise ValueError(
            f"media has a video ({videos[0]}) but position 2 is not one; Etsy shows the "
            f"featured video at position 2, so move a video there"
        )


def _check_unique_ids(media: Sequence[MediaEntry]) -> None:
    """Two entries with one id would share one Etsy image ref."""
    seen: dict[str, int] = {}
    for position, entry in enumerate(media, start=1):
        if isinstance(entry, str):
            continue
        if entry.id in seen:
            raise ValueError(
                f"media id {entry.id!r} is at gallery positions {seen[entry.id]} and {position}; "
                f"each entry needs its own id"
            )
        seen[entry.id] = position


def _check_currencies(
    prices: Mapping[str, Money], price_overrides: Mapping[str, Mapping[str, Money]], currency: str
) -> None:
    for size, price in prices.items():
        require_currency(price, currency, f"prices.{size}")
    for color, overrides in price_overrides.items():
        for size, price in overrides.items():
            require_currency(price, currency, f"price_overrides.{color}.{size}")


def check_production_fields(
    *,
    colors: list[str],
    prices: Mapping[str, Money],
    price_overrides: Mapping[str, Mapping[str, Money]],
    media: Sequence[MediaEntry | ListingTemplateMedia],
    currency: str | None,
) -> None:
    if currency:
        _check_currencies(prices, price_overrides, currency)

    _check_gallery(media)

    for color in price_overrides:
        if color not in colors:
            raise ValueError(f"price_overrides has an entry for {color!r}, which is not in colors")

    for entry in media:
        if (
            isinstance(entry, MockupChoice)
            and entry.colour is not None
            and entry.colour not in colors
        ):
            raise ValueError(f"media references colour {entry.colour!r}, which is not in colors")


class EtsyListingConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", use_attribute_docstrings=True)

    title: str = ""
    description: DescriptionConfig = DescriptionConfig()
    tags: list[str] = []
    renewal: Literal["manual", "auto"] | None = None
    section: str | None = None
    """Which shop section this listing files under, by name. There is no
    shop-wide default."""
    shipping_profile: str | None = None
    """Overrides ``shop.yaml``'s ``etsy.listing_defaults.shipping_profile``,
    by name."""
    variation_images: str | None = None
    """The ``colour-matrix`` template whose renders become this listing's
    per-colour swatches; absent means none."""

    @model_validator(mode="after")
    def _validate_concrete_values(self) -> EtsyListingConfig:
        if len(self.title) > MAX_TITLE_LENGTH:
            raise ValueError(
                f"etsy.title is {len(self.title)} characters, over Etsy's "
                f"{MAX_TITLE_LENGTH}-character limit"
            )
        if len(self.tags) > MAX_TAGS:
            raise ValueError(
                f"etsy.tags has {len(self.tags)} tags, over Etsy's {MAX_TAGS}-tag limit"
            )
        for tag in self.tags:
            if len(tag) > MAX_TAG_LENGTH:
                raise ValueError(
                    f"etsy.tags: {tag!r} is {len(tag)} characters, over Etsy's "
                    f"{MAX_TAG_LENGTH}-character-per-tag limit"
                )
        return self


def _refuse_sample_overlays(media: Sequence[MediaEntry]) -> None:
    """A stock listing has no samples, so its overlays show files only (spec, *Overlays*)."""
    for position, entry in enumerate(media, start=1):
        if isinstance(entry, TemplateMediaEntry) and any(
            overlay.image.ref is None for overlay in entry.overlays
        ):
            raise ValueError(
                f"media: image {position} has an overlay showing a sample's photo or proof, "
                "which only a custom listing has"
            )


class Listing(BaseModel):
    model_config = ConfigDict(extra="forbid")

    garment_profile: str
    colors: list[str]
    design: DesignField = {}
    """After ``colors``, deliberately: pydantic validates in field order, and
    a colour key is checked against the colours the listing sells, so this
    field's error lands on ``design`` itself (``_design_keys``)."""
    printify_placement: dict[str, PrintifyPlacement] = {}
    """Keyed like ``design``. A design key left out keeps whatever placement its
    Printify print area has (ADR-0062)."""
    brief: str
    prices: dict[str, Money] = {}
    """Per-size overrides on top of ``pricing_plan``; without a plan they must cover every size."""
    pricing_plan: str | None = None
    """Workspace-relative path to a ``pricing-plans/*.yaml`` file, resolved like ``design`` (see
    docs/reference/listing-configuration.md); ``Listing`` never resolves or loads it."""
    price_overrides: dict[str, dict[str, Money]] = {}
    etsy: EtsyListingConfig = EtsyListingConfig()
    media: list[MediaEntry]
    template_positions: TemplatePositions | None = None
    """Absolute photo corners for mockups only (ADR-0058). Absent means template geometry."""
    lifecycle: Literal["retired", "deleted", "renew"] | None = None
    """Desired end-of-life, omitted on a working listing. ``plan`` never writes it: a wrong verb is
    ``Blocked``, not rewritten."""
    kind: ListingKind = "stock"
    """``custom`` makes a design per order from ``custom``; absent is ``stock``. Explicit rather
    than inferred from ``custom``, so a mismatch is an issue, not a silent stock listing."""
    custom: CustomListing | None = None

    @field_validator("design")
    @classmethod
    def _design_keys(
        cls, design: dict[str, str | None], info: ValidationInfo
    ) -> dict[str, str | None]:
        _refuse_malformed_design(design, info.data.get("colors"))
        return design

    @field_validator("printify_placement")
    @classmethod
    def _placement_keys(
        cls, placement: dict[str, PrintifyPlacement], info: ValidationInfo
    ) -> dict[str, PrintifyPlacement]:
        design = info.data.get("design") or {}
        strays = sorted(key for key in placement if key not in design)
        if strays:
            raise ValueError(
                f"printify_placement.{strays[0]} names no design -- each key must be a key "
                f"of design:"
            )
        return placement

    @model_validator(mode="after")
    def _validate(self, info: ValidationInfo) -> Listing:
        check_production_fields(
            colors=self.colors,
            prices=self.prices,
            price_overrides=self.price_overrides,
            media=self.media,
            currency=(info.context or {}).get("currency"),
        )
        _check_unique_ids(self.media)
        if self.kind != "custom":
            _refuse_sample_overlays(self.media)
        return self

    @classmethod
    def empty_draft(cls, *, currency: str) -> Self:
        """:data:`EMPTY_DRAFT` as a ``Listing``: what `+ New listing` opens on."""
        return cls.model_validate(dict(EMPTY_DRAFT), context={"currency": currency})

    @classmethod
    def load(
        cls, path: Path, *, currency: str, read: Callable[[Path], bytes] = Path.read_bytes
    ) -> Listing:
        return load_model(
            cls, path, context={"currency": currency}, read=read, missing="listing file not found"
        )

    def resolved_price(
        self, color: str, size: str, *, pricing_plan: PricingPlan | None = None
    ) -> Money:
        return resolve_price(
            self.prices, self.price_overrides, color, size, pricing_plan=pricing_plan
        )


def resolve_price(
    prices: Mapping[str, Money],
    price_overrides: Mapping[str, Mapping[str, Money]],
    color: str,
    size: str,
    *,
    pricing_plan: PricingPlan | None = None,
) -> Money:
    override = price_overrides.get(color, {}).get(size)
    if override is not None:
        return override
    direct = prices.get(size)
    if direct is not None:
        return direct
    if pricing_plan is not None:
        plan_price = pricing_plan.resolved_price(color, size)
        if plan_price is not None:
            return plan_price
    raise KeyError(
        f"no price for size {size!r} (colour {color!r}): not in price_overrides, "
        f"prices, or the referenced pricing plan"
    )
