"""A custom listing's ``custom:`` block (customizable designs technical design,
*Custom listings › Model*).

The field names are the technical design's (plan P6): ``questions`` and
``proofs``, not design.md's older ``personalization`` and ``candidates``.
This module holds the shape; the rules that need the whole listing or the
workspace (how many questions, which placeholders the brief uses, whether the
files exist) are issues on the editor's ``customisation`` tab, in
``listing_validation.py``.
"""

from __future__ import annotations

import re
from decimal import Decimal
from typing import Final, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.config.template_positions import BoxPosition, PlacementPositions

ListingKind = Literal["stock", "custom"]

QuestionType = Literal["photo", "text", "choice"]

VARIABLE: Final = re.compile(r"[a-z][a-z0-9_]*")
"""What a question's ``fills`` may be called, and so what a ``{placeholder}``
in the brief may name."""

PROOF_MODELS: Final[tuple[str, ...]] = ("nano-banana-2.1", "gpt-image-2")
"""The model ids a proof row may name: the two the spike ran on both Kie and
Kittl (design.md, *Generation providers*). The design skill owns the calls; a
model joins here when the skill can run it."""

PROOF_MODEL_COSTS: Final[dict[str, Decimal]] = {
    "nano-banana-2.1": Decimal("0.03"),
    "gpt-image-2": Decimal("0.05"),
}
"""US dollars per generation on Kie: the design editor's most-a-run-can-cost line, and what
the design skill's helper charges, since each run's ``budget.json`` carries them."""

DEFAULT_PROOFS: Final[tuple[str, ...]] = ("nano-banana-2.1", "gpt-image-2")
"""design.md, *Custom listing*: one Nano Banana 2.1 and one GPT Image 2."""


TEXT_LIMIT: Final = 256
"""A text question's limit when it sets none; Etsy requires one."""


class CustomQuestion(BaseModel):
    """One Etsy personalization question and the brief variable it fills."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(min_length=1)
    type: QuestionType
    label: str
    required: bool = False
    max_length: int | None = Field(default=None, ge=1)
    """Text questions only: Etsy's character limit for the answer."""
    options: list[str] = []
    """Choice questions only, and at least one."""
    fills: str

    @property
    def text_limit(self) -> int | None:
        """The characters a text answer may have: its ``max_length``, else the limit deploy
        sends Etsy, which requires one."""
        if self.type != "text":
            return None
        return self.max_length or TEXT_LIMIT

    @field_validator("fills")
    @classmethod
    def _a_variable(cls, fills: str) -> str:
        if not VARIABLE.fullmatch(fills):
            raise ValueError(
                f"fills {fills!r} is not a variable name -- use lower-case letters, digits "
                f"and underscores, starting with a letter, as in {{subject}}"
            )
        return fills

    @model_validator(mode="after")
    def _limits_match_the_type(self) -> Self:
        if self.max_length is not None and self.type != "text":
            raise ValueError(f"question {self.id!r}: max_length is for text questions only")
        if self.options and self.type != "choice":
            raise ValueError(f"question {self.id!r}: options are for choice questions only")
        if self.type == "choice" and not self.options:
            raise ValueError(f"question {self.id!r}: a choice question needs its options")
        return self


class ProofSlot(BaseModel):
    """One proof each order gets, made by ``model``. The same model may
    appear twice."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    model: str


class ProofMockup(BaseModel):
    """The mockup template, and the position on it, every proof starts from.
    ``position`` has the shape of ``template_positions`` entries; absent means
    the template's own geometry."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    template: str = Field(min_length=1)
    position: BoxPosition | PlacementPositions | None = None


class MessageSource(BaseModel):
    """Where one buyer message's text comes from: a ``common-copy/`` file, or text written for
    this listing alone."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    ref: str | None = None
    text: str | None = None

    @model_validator(mode="after")
    def _one_source(self) -> Self:
        if (self.ref is None) == (self.text is None):
            raise ValueError("a buyer message names either a common-copy ref or its own text")
        if self.ref is not None and not self.ref.startswith("common-copy/"):
            raise ValueError(f"{self.ref!r} must be a file under common-copy/")
        return self


class CustomListing(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, use_attribute_docstrings=True)

    brief: str = ""
    """How the style looks, with ``{placeholders}`` the questions fill. Rules
    every design needs live in the design skill, not here."""
    style_reference: str | None = None
    """Workspace-rooted path to the reference image. It must hold no lettering."""
    questions: list[CustomQuestion] = []
    proofs: list[ProofSlot] = Field(
        default_factory=lambda: [ProofSlot(model=model) for model in DEFAULT_PROOFS]
    )
    proof_mockup: ProofMockup | None = None
    messages: dict[BuyerMessageKind, MessageSource] = {}
    """The buyer messages this listing words its own way; a kind it doesn't name uses the
    shop's default (``common-copy/buyer_messages/default-<kind>.md``)."""

    @field_validator("questions")
    @classmethod
    def _unique(cls, questions: list[CustomQuestion]) -> list[CustomQuestion]:
        for attribute in ("id", "fills"):
            seen: set[str] = set()
            for question in questions:
                value = getattr(question, attribute)
                if value in seen:
                    raise ValueError(f"two questions have the {attribute} {value!r}")
                seen.add(value)
        return questions
