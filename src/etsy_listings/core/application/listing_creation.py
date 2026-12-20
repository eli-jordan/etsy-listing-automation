from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from etsy_listings.core.application.mockup_templates import TemplateKind
from etsy_listings.core.application.refusals import InvalidListing
from etsy_listings.core.config.errors import format_validation_error
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.template_state import template_state
from etsy_listings.core.workspace.workspace import Workspace


def create_listing(
    workspace: Workspace, name: str, document: Mapping[str, Any]
) -> InvalidListing | None:
    try:
        ListingDocuments(workspace).create(name, document)
    except ValidationError as exc:
        return InvalidListing.of(exc)
    return None


def load_template_kind(workspace: Workspace, template: str) -> TemplateKind:
    return template_state(workspace, template).require().kind


def build_media_entries(*, template: str, kind: TemplateKind) -> list[dict[str, str]]:
    """A new listing sells no colour yet, so a ``colour-matrix`` template has no photo to
    give it: the seller switches colours on in Variants, and colour swatches add theirs."""
    if kind == "colour-matrix":
        return []
    return [{"template": template}]


@dataclass(frozen=True)
class ListingStub:
    """A new listing starts with every colour off: which to sell is the seller's choice."""

    garment_profile_slug: str
    design_ref: str
    pricing_plan_ref: str
    brief: str
    media: list[dict[str, str]]

    def document(self) -> dict[str, Any]:
        return {
            "garment_profile": self.garment_profile_slug,
            "design": {"default": self.design_ref},
            "colors": [],
            "brief": self.brief,
            "pricing_plan": self.pricing_plan_ref,
            "prices": {},
            "etsy": {"title": "", "description": {}, "tags": []},
            "media": self.media,
        }


def create_listing_stub(workspace: Workspace, name: str, data: dict[str, Any]) -> Path:
    try:
        return ListingDocuments(workspace).create(name, data)
    except ValidationError as exc:
        raise format_validation_error(Path("<new listing stub>"), exc) from exc
