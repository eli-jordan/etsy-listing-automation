from __future__ import annotations

from collections.abc import Callable, Mapping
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

    def merge(raw: Document) -> Document:
        edited = "media" in patch and media_from is not None
        if edited and media_from != gallery_version(workspace.load_listing(name)):
            raise StaleGalleryError(name)
        return _merge(raw, patch)

    return change_listing(workspace, name, merge, batches=batches)


def change_listing(
    workspace: Workspace,
    name: str,
    change: Callable[[Document], Document],
    *,
    batches: BatchStore,
) -> InvalidListing | None:
    """``change`` answers the new document from the one it is given, which nobody else can write
    meanwhile. The listing's batch rows follow what changed."""
    before: Document = {}

    def changed(raw: Document) -> Document:
        before.update(raw)
        return change(raw)

    try:
        after = ListingDocuments(workspace).edit(name, changed, validate=True)
    except ValidationError as exc:
        return InvalidListing.of(exc)
    assert after is not None
    _restore_rows_if_undeleted(batches, name, before, after)
    gone = _images(before) - _images(after)
    if gone:
        batches.drop_flags(name, gone)
    return None


def _images(document: Document) -> set[str]:
    media = document.get("media")
    entries = media if isinstance(media, list) else []
    ids = [entry.get("id") if isinstance(entry, dict) else entry for entry in entries]
    return {image for image in ids if isinstance(image, str)}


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
