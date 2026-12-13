"""An image's layer file, read and saved with a version (technical design, *API*).

The version is the file's content hash, or ``absent`` while it has none, so a save made from an
older read is refused (412) rather than overwriting an edit made meanwhile. Saves hold the listing's
lock, which also guards ``listing.yaml``: the first save names the file on the entry, and an
empty list deletes the file and the key (spec, *Lifecycle*).
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml
from pydantic import ValidationError

from etsy_listings.core.config.layers import (
    LayerFile,
    layer_file_document,
    layer_ref,
    layer_ref_entry,
    parse_layer_file,
)
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_validation import LayerFacts
from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.errors import MissingError, RefusedError, StaleError
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_bytes_atomic
from etsy_listings.core.workspace.listing_documents import Document, ListingDocuments
from etsy_listings.core.workspace.revisions import ABSENT_REVISION, content_revision
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.core.workspace.yaml_source import edit_yaml_bytes


class EntryMissingError(MissingError):
    def __init__(self, listing: str, entry_id: str) -> None:
        super().__init__(f"{listing} has no gallery image {entry_id!r}")


class StaleVersionError(StaleError):
    """412, the app's "changed since you read it" (``api/refusal.ts``'s ``stale``): the editor
    shows its conflict state and keeps the seller's edit."""

    def __init__(self, path: Path) -> None:
        super().__init__(f"{path.name} changed since it was loaded; reload it first")


class UnreadableLayersError(RefusedError):
    def __init__(self, path: Path, reason: str) -> None:
        super().__init__(f"{path.name} can't be read: {reason}")


@dataclass(frozen=True)
class Versioned[T]:
    value: T
    version: str


def read_versioned(path: Path) -> tuple[bytes, str]:
    try:
        data = read_bytes_retrying(path)
    except FileNotFoundError:
        return b"", ABSENT_REVISION
    return data, content_revision(data)


def check_version(path: Path, expected: str) -> bytes:
    """``path``'s bytes, when ``expected`` is still its version."""
    data, version = read_versioned(path)
    if version != expected:
        raise StaleVersionError(path)
    return data


def yaml_bytes(current: bytes, document: dict[str, Any]) -> bytes:
    """ADR-0055: an existing file is edited in place, keeping its comments and layout."""
    if current:
        return edit_yaml_bytes(current, document)
    return yaml.safe_dump(document, sort_keys=False, allow_unicode=True).encode("utf-8")


def parse_layers_bytes(path: Path, data: bytes) -> LayerFile:
    try:
        return parse_layer_file(yaml.safe_load(data) if data else None)
    except (yaml.YAMLError, ValidationError) as exc:
        raise UnreadableLayersError(path, str(exc).splitlines()[0]) from exc


def _entry(document: Document, listing: str, entry_id: str) -> dict[str, Any]:
    for entry in document.get("media") or []:
        if isinstance(entry, dict) and entry.get("id") == entry_id:
            return entry
    raise EntryMissingError(listing, entry_id)


def require_entry(workspace: Workspace, listing: str, entry_id: str) -> None:
    _entry(ListingDocuments(workspace).read(listing), listing, entry_id)


def read_layers(workspace: Workspace, listing: str, entry_id: str) -> Versioned[LayerFile]:
    documents = ListingDocuments(workspace)
    with documents.lock(listing):
        _entry(documents.read(listing), listing, entry_id)
        path = workspace.layer_file(listing, entry_id)
        data, version = read_versioned(path)
        return Versioned(parse_layers_bytes(path, data), version)


def save_layers(
    workspace: Workspace, listing: str, entry_id: str, layers: LayerFile, *, version: str
) -> Versioned[LayerFile]:
    documents = ListingDocuments(workspace)
    with documents.lock(listing):
        entry = _entry(documents.read(listing), listing, entry_id)
        path = workspace.layer_file(listing, entry_id)
        current = check_version(path, version)
        if not layers.layers:
            path.unlink(missing_ok=True)
            if "layers" in entry:
                documents.edit(listing, lambda raw: _set_layers(raw, entry_id, None))
            return Versioned(LayerFile(), ABSENT_REVISION)
        data = yaml_bytes(current, layer_file_document(layers))
        path.parent.mkdir(parents=True, exist_ok=True)
        write_bytes_atomic(path, data)
        if entry.get("layers") != layer_ref(entry_id):
            documents.edit(listing, lambda raw: _set_layers(raw, entry_id, layer_ref(entry_id)))
        return Versioned(parse_layers_bytes(path, data), content_revision(data))


def _set_layers(document: Document, entry_id: str, ref: str | None) -> Document:
    for entry in document.get("media") or []:
        if isinstance(entry, dict) and entry.get("id") == entry_id:
            entry.pop("layers", None)
            if ref is not None:
                entry["layers"] = ref
    return document


def _fields_node(source: bytes) -> yaml.MappingNode | None:
    try:
        root = yaml.compose(source)
    except yaml.YAMLError:
        return None
    if not isinstance(root, yaml.MappingNode):
        return None
    value = next((value for key, value in root.value if key.value == "fields"), None)
    return value if isinstance(value, yaml.MappingNode) else None


def duplicate_field_names(source: bytes) -> tuple[str, ...]:
    """Names ``listing.yaml``'s ``fields:`` writes twice, which loading would silently merge."""
    node = _fields_node(source)
    names = [] if node is None else [name.value for name, _ in node.value]
    return tuple(dict.fromkeys(n for n in names if names.count(n) > 1))


def _layer_file_fact(path: Path) -> LayerFile | str:
    data, version = read_versioned(path)
    if version == ABSENT_REVISION:
        return "it is missing"
    try:
        return parse_layers_bytes(path, data)
    except UnreadableLayersError as exc:
        return str(exc).partition(": ")[2]


def layer_facts(workspace: Workspace, listing: str, config: Listing) -> LayerFacts:
    """What ``check_layers`` needs from disk. A listing with no layers and no fields reads
    nothing more, so validating it costs what it did before layers existed."""
    refs = [
        entry.layers
        for entry in config.media
        if isinstance(entry, TemplateMediaEntry) and entry.layers is not None
    ]
    if not refs and not config.fields:
        return LayerFacts()
    found = {
        ref: _layer_file_fact(workspace.layer_file(listing, entry_id))
        for ref in dict.fromkeys(refs)
        if (entry_id := layer_ref_entry(ref)) is not None
    }
    try:
        duplicates = duplicate_field_names(read_bytes_retrying(workspace.listing_file(listing)))
    except FileNotFoundError:
        duplicates = ()
    return LayerFacts(
        files=found,
        components=frozenset(workspace.graphic_component_ids()),
        duplicate_fields=duplicates,
    )
