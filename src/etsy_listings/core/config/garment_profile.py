from __future__ import annotations

from pathlib import Path
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, ValidationError, field_validator, model_validator

from etsy_listings.core.config.errors import ConfigLoadError, format_validation_error, parse_yaml


class PrintArea(BaseModel):
    model_config = ConfigDict(extra="forbid")

    width: int
    height: int


class BlueprintRef(BaseModel):
    """``brand`` and ``model`` identify the blank. Printify's titles are
    generic and rewritten over time, so ``title`` takes no part in matching."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    brand: str
    model: str
    title: str = ""
    """Refreshed by ``new``; a drifted title is stale prose, not a broken profile."""

    def __str__(self) -> str:
        return f"{self.brand} {self.model}".strip()

    @property
    def display_title(self) -> str:
        return self.title or str(self)


class EtsyAttribute(BaseModel):
    """One of Etsy's listing attributes on the T-shirts category, written with
    ``updateListingProperty``: the taxonomy's value ids beside their names."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    property_id: int
    name: str
    value_ids: tuple[int, ...]
    values: tuple[str, ...]

    @model_validator(mode="after")
    def _a_name_per_value(self) -> Self:
        if not self.value_ids or len(self.value_ids) != len(self.values):
            raise ValueError(f"{self.name}: give one value per value id, and at least one")
        return self


class GarmentProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    blueprint: BlueprintRef
    print_provider: str
    placeholder: str
    print_area: PrintArea
    sizes: list[str]
    materials: list[str] = []
    """The fibre materials Etsy displays, the same for every listing on this garment."""
    colors: dict[str, Literal["light", "dark"]] = {}
    """Classified by hand in ``new``: Printify's catalog gives no hex colour. Picks the light or
    dark ink design for a listing with more than one design file."""

    etsy_attributes: list[EtsyAttribute] | None = None
    """Set on a custom listing, which no Printify sync fills. ``None`` (absent) means the
    garment's known ones; ``[]`` sets none."""

    preview_template: str | None = None
    """A ``colour-matrix`` template the editor uses to judge colours; not a ``media:`` default.
    Hand-edited, like ``colors:``."""

    @field_validator("preview_template", mode="before")
    @classmethod
    def _blank_preview_template_is_unset(cls, value: object) -> object:
        if value == "":
            return None
        return value

    @classmethod
    def load(cls, path: Path) -> GarmentProfile:
        if not path.is_file():
            raise ConfigLoadError(path, "garment profile file not found")
        raw = parse_yaml(path, path.read_text(encoding="utf-8")) or {}
        try:
            return cls.model_validate(raw)
        except ValidationError as exc:
            raise format_validation_error(path, exc) from exc
