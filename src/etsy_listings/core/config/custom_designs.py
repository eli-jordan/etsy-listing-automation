"""``settings.yaml``'s ``custom_designs:`` section (customizable designs
technical design, *Shop-wide settings*), and the buyer message kinds it names
a template for."""

from __future__ import annotations

from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final, Literal, Self, get_args

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

BuyerMessageKind = Literal[
    "proof",
    "revised-proof",
    "extra-revised-proof",
    "extra-revision-price",
    "photo-request",
    "reminder",
    "printing-notice",
]
"""design.md, *Buyer messages*: each custom listing's text per kind, over the shop's defaults.
``extra-revised-proof`` is the revised proof for the first revision past the free ones."""

BUYER_MESSAGE_KINDS: Final[tuple[BuyerMessageKind, ...]] = get_args(BuyerMessageKind)

DEFAULT_MESSAGE_REFS: Final[dict[BuyerMessageKind, str]] = {
    kind: f"common-copy/buyer-message-{kind}.md" for kind in BUYER_MESSAGE_KINDS
}
"""The shop's default templates, which `setup` seeds into ``common-copy/``."""


def _absent_is_empty(value: object) -> object:
    return {} if value is None else value


class DesignRunSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, use_attribute_docstrings=True)

    max_concurrent: int = Field(10, ge=1)
    """Design agent runs at once (plan P9: the technical design's default)."""
    timeout_minutes: int = Field(20, ge=1)
    """The wall-clock limit the app enforces on a run."""
    t3_project: str | None = None
    """The T3 project design runs start in; unset, the workspace root names it (``t3``
    takes any path inside a project)."""
    provider: str | None = None
    model: str | None = None
    options: dict[str, str] = {}
    """Passed to ``t3 thread start`` as ``--option key=value``."""


UNANSWERED_QUESTION_LIMIT: Final = timedelta(hours=4)
"""How long a design run that stopped to ask (``asking``) waits on the seller's answer in its
T3 thread before the ``design_runs`` job stops it, beside ``timeout_minutes``."""


class DesignBudgetSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    max_generations: int = Field(8, ge=1)
    max_spend: Decimal = Field(Decimal("0.60"), ge=0, decimal_places=2)
    """US dollars, as Kie and Kittl bill."""


UpscalerModel = Literal["realesrgan-x4plus", "realesrgan-x4plus-anime"]
"""The models the pinned realesrgan-ncnn-vulkan release ships (ADR-0068). Upscayl's
``digital-art-4x`` is the anime model byte for byte (upscaler-spike.md)."""


UPSCALER_MODEL: Final[UpscalerModel] = "realesrgan-x4plus"
"""The Real-ESRGAN model for print files: x4plus keeps engraving hatching and stipple that
the anime model merges (upscaler-spike.md)."""

SEMI_TRANSPARENT_LIMIT: Final = 0.025
"""The share of a print file's alpha, measured at a fifth of the print canvas, that may be
neither clear nor opaque (fulfilment's step 3). The skill script's 0.5% flags every
engraving design, which reads 1.2-1.8% from its fine hatching rather than a soft cutout
(spike 7, finding 6; upscaler-spike.md). 2.5% lets engraving styles through for every
style and still refuses a glow or a feathered edge."""

RETIRED_KEYS: Final = ("upscaler", "print_files")
"""Keys ``custom_designs:`` once held. A file that still has them loads, and they are
dropped; the Admin page can no longer write them."""


DEFAULT_EXTRA_REVISION_PRICE: Final = Decimal("5.50")
"""The seller's choice (docs/research/extra-revision-pricing-2026-12.md)."""
NO_EXTRA_REVISION_PRICE: Final = "a small fee"


def quoted_extra_revision_price(price: Decimal | None) -> str:
    """``{extra_revision_price}``: always quoted to the buyer in US dollars, "$5.50"."""
    return NO_EXTRA_REVISION_PRICE if price is None else f"${price:.2f}"


USD_REFERENCE_RATES: Final[dict[str, Decimal]] = {"USD": Decimal(1), "NOK": Decimal("9.842")}
"""Shop currency per US dollar, the ECB reference rate for 2026-12-02 (the pricing research).
Only a reminder to the seller uses it, for the custom order Etsy prices in the shop's currency;
nothing is charged at this rate."""


def approximate_in_shop_currency(price: Decimal, currency: str) -> Decimal | None:
    """``price`` in ``currency`` to the nearest 5, or ``None`` without a reference rate."""
    rate = USD_REFERENCE_RATES.get(currency)
    if rate is None:
        return None
    return (price * rate / 5).quantize(Decimal(1), rounding=ROUND_HALF_UP) * 5


DesignProvider = Literal["kie", "kittl"]
"""Where the design agent generates: Kie.ai, or Kittl for the same model (P7)."""

DEFAULT_PROVIDERS: Final[tuple[DesignProvider, ...]] = ("kittl", "kie")
"""Kittl first: the seller pays a fixed price for its credits (design.md, *Generation providers*,
the seller's decision of 2026-12-03)."""


class CustomDesignsSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, use_attribute_docstrings=True)

    reply_within_hours: int = Field(24, ge=1)
    """Stated to the buyer in each proof; the reminder is drafted after it (P5)."""
    print_anyway_after_hours: int = Field(48, ge=1)
    """The latest proof counts as approved after it. Never shown to the buyer (P5)."""
    free_revisions: int = Field(2, ge=0)
    """Revised proofs included. The first change request past them is still made; later ones
    wait on the seller as extra revision requests."""
    extra_revision_price: Decimal | None = Field(
        DEFAULT_EXTRA_REVISION_PRICE, gt=0, decimal_places=2
    )
    """US dollars, whatever the shop's currency: what the buyer is quoted for a revision past the
    free extra one. ``None`` quotes "a small fee"."""
    processing_profile_id: int | None = None
    """The 3 to 7 day processing profile, created once by the app."""
    design_runs: DesignRunSettings = Field(default_factory=DesignRunSettings)
    budget: DesignBudgetSettings = Field(default_factory=DesignBudgetSettings)
    providers: list[DesignProvider] = Field(
        default_factory=lambda: list(DEFAULT_PROVIDERS), min_length=1
    )
    """The order the design agent tries providers in: the next when one is out of credits
    (interactions, *Open questions*: it left the listing for shop settings)."""
    kittl_reserve_per_day: int = Field(10, ge=0)
    """Kittl credits a day the seller keeps for using Kittl by hand. When Kittl comes before Kie
    and its monthly credits left, shared over the days until they renew, fall below this, the
    skill tries Kie first. 0 turns the check off."""
    messages: dict[BuyerMessageKind, str] = Field(
        default_factory=lambda: dict(DEFAULT_MESSAGE_REFS)
    )
    """The shop's default ``common-copy/`` file for each buyer message: what a custom listing
    that names none of its own uses."""

    _design_runs_absent = field_validator("design_runs", mode="before")(_absent_is_empty)
    _budget_absent = field_validator("budget", mode="before")(_absent_is_empty)

    @model_validator(mode="before")
    @classmethod
    def _without_retired_keys(cls, value: object) -> object:
        if isinstance(value, dict) and any(key in value for key in RETIRED_KEYS):
            return {key: item for key, item in value.items() if key not in RETIRED_KEYS}
        return value

    @field_validator("messages", mode="before")
    @classmethod
    def _over_the_defaults(cls, value: object) -> object:
        """A written ``messages:`` names only the templates it changes."""
        if value is None:
            return dict(DEFAULT_MESSAGE_REFS)
        if isinstance(value, dict):
            return {**DEFAULT_MESSAGE_REFS, **value}
        return value

    @field_validator("messages")
    @classmethod
    def _common_copy_refs(
        cls, messages: dict[BuyerMessageKind, str]
    ) -> dict[BuyerMessageKind, str]:
        for kind, ref in messages.items():
            if not ref.startswith("common-copy/"):
                raise ValueError(f"{kind}: {ref!r} must be a file under common-copy/")
        return messages

    @field_validator("providers")
    @classmethod
    def _each_once(cls, providers: list[DesignProvider]) -> list[DesignProvider]:
        if len(set(providers)) != len(providers):
            raise ValueError("name each provider once")
        return providers

    @model_validator(mode="after")
    def _print_anyway_after_the_stated_time(self) -> Self:
        if self.print_anyway_after_hours < self.reply_within_hours:
            raise ValueError(
                f"print_anyway_after_hours ({self.print_anyway_after_hours}) is shorter than "
                f"reply_within_hours ({self.reply_within_hours}); a design must not print "
                f"before the time the buyer was told they have to reply"
            )
        return self
