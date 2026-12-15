from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from pydantic import ValidationError

from etsy_listings.core.application.refusals import InvalidListing
from etsy_listings.core.batches import BatchStore
from etsy_listings.core.workspace.listing_documents import (
    Document,
    ListingDocuments,
    StaleGalleryError,
    gallery_version,
)
from etsy_listings.core.workspace.workspace import Workspace


def edit_listing(
    workspace: Workspace,
    name: str,
    patch: Mapping[str, Any],
    *,
    batches: BatchStore,
    media_from: str | None = None,
) -> InvalidListing | None:
    """``media_from``: the gallery's version that ``patch``'s ``media`` was edited from. A newer
    gallery refuses the whole patch, or it would delete the images added to it since."""
    before: Document = {}

    def merge(raw: Document) -> Document:
        if "media" in patch and media_from not in (None, _gallery_version(workspace, name)):
            raise StaleGalleryError(name)
        before.update(raw)
        return _merge(raw, patch)

    try:
        merged = ListingDocuments(workspace).edit(name, merge, validate=True)
    except ValidationError as exc:
        return InvalidListing.of(exc)
    assert merged is not None
    _restore_rows_if_undeleted(batches, name, before, merged)
    return None


def _gallery_version(workspace: Workspace, name: str) -> str:
    return gallery_version(workspace.load_listing(name))


def _restore_rows_if_undeleted(
    batches: BatchStore, name: str, before: Document, merged: Document
) -> None:
    """A cancelled pending delete brings back the batch rows it marked
    (ADR-0036)."""
    if before.get("lifecycle") == "deleted" and merged.get("lifecycle") != "deleted":
        design = merged.get("design")
        default = design.get("default") if isinstance(design, dict) else None
        batches.restore_listing(name, default)


_KEYS_A_NULL_REMOVES = frozenset({"lifecycle", "template_positions"})
_KEYS_MERGED_ONE_LEVEL = frozenset({"etsy", "printify_placement"})


def _merge(base: Document, patch: Mapping[str, Any]) -> Document:
    merged = dict(base)
    for key, value in patch.items():
        if (
            key in _KEYS_MERGED_ONE_LEVEL
            and isinstance(value, dict)
            and isinstance(merged.get(key), dict)
        ):
            merged[key] = {**merged[key], **value}
        elif key in _KEYS_A_NULL_REMOVES and value is None:
            merged.pop(key, None)
        else:
            merged[key] = value
    return merged
