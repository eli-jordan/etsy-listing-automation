"""An overlay as ``listing.yaml`` holds it (spec, *Overlays*): something drawn on top of a
mockup, never naming a template. One type so far; more join :data:`Overlay`'s union. Drawn by
:mod:`etsy_listings.core.overlays`, which re-exports it."""

from __future__ import annotations

from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from etsy_listings.core.config.sample_choice import SAMPLE_PART, SampleChoice

Corner = Literal["bottom-right", "top-right", "bottom-left", "top-left"]
Fit = Literal["fill", "whole"]
"""Fill crops the image to the window, centred; Whole fits it inside, on the card colour."""


def _unset(value: object) -> bool:
    return value is None


class OverlayImage(BaseModel):
    """Where an overlay's picture comes from: a sample's photo (followed when the photo is
    replaced), a sample's proof, or a workspace or listing file. Exactly one is set."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    sample_photo: str | None = Field(default=None, pattern=SAMPLE_PART, exclude_if=_unset)
    sample_proof: SampleChoice | None = Field(default=None, exclude_if=_unset)
    ref: str | None = Field(default=None, exclude_if=_unset)

    @model_validator(mode="after")
    def _one_source(self) -> Self:
        if (
            sum(source is not None for source in (self.sample_photo, self.sample_proof, self.ref))
            != 1
        ):
            raise ValueError(
                "an overlay image names exactly one of sample_photo, sample_proof or ref"
            )
        return self

    @property
    def from_sample(self) -> bool:
        return self.ref is None


class Polaroid(BaseModel):
    """One image in a square window on an off-white card, a handwritten caption below it, a
    soft shadow and a fixed tilt per corner."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    type: Literal["polaroid"]
    image: OverlayImage
    corner: Corner = "bottom-right"
    caption: str = ""
    fit: Fit | None = Field(default=None, exclude_if=_unset)
    """``None`` is the source's default: Whole for a proof, Fill for anything else."""

    @property
    def resolved_fit(self) -> Fit:
        if self.fit is not None:
            return self.fit
        return "whole" if self.image.sample_proof is not None else "fill"


Overlay = Annotated[Polaroid, Field(discriminator="type")]
