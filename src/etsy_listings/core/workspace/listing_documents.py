"""``listings/<name>/listing.yaml``: the one way to read, edit and write it.

The listing locks do not cover a second process, such as the CLI running
beside the UI server.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from pathlib import Path
from types import MappingProxyType
from typing import Any

import yaml

from etsy_listings.core.config.errors import compose_yaml, safe_load_yaml
from etsy_listings.core.config.layers import layer_ref_entry, raw_layer_refs
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.media import new_canvas_id, new_entry_id
from etsy_listings.core.errors import ConflictError, MissingError, StaleError
from etsy_listings.core.workspace import locks
from etsy_listings.core.workspace.atomic import read_bytes_retrying, retrying, write_yaml_atomic
from etsy_listings.core.workspace.revisions import content_revision
from etsy_listings.core.workspace.workspace import Workspace

Document = dict[str, Any]
"""``listing.yaml`` as written: the raw mapping, not a validated
:class:`Listing`. An edit must keep the keys it does not understand."""


def with_entry_ids(document: Mapping[str, Any]) -> Document:
    media = document.get("media")
    if not isinstance(media, list):
        return dict(document)
    taken = [entry["id"] for entry in media if isinstance(entry, dict) and "id" in entry]

    def identified(entry: object) -> object:
        if not isinstance(entry, dict) or "id" in entry:
            return entry
        made = _new_id(entry, taken)
        if made is None:
            return entry
        taken.append(made)
        return {"id": made, **entry}

    return {**document, "media": [identified(entry) for entry in media]}


def _new_id(entry: Mapping[str, Any], taken: list[str]) -> str | None:
    """A mockup's id from its template and colour, a canvas's ``canvas-N``; ``None`` for an entry
    validation will refuse anyway."""
    if isinstance(entry.get("template"), str):
        return new_entry_id(taken, entry["template"], entry.get("colour"))
    if isinstance(entry.get("canvas"), str):
        return new_canvas_id(taken)
    return None


def _with_layers(document: Document, refs: Mapping[str, str | None]) -> Document:
    """Each entry's ``layers:`` as ``refs`` has it, whatever the entry itself says."""
    media = document.get("media")
    if not isinstance(media, list):
        return document

    def settled(entry: object) -> object:
        if not isinstance(entry, dict):
            return entry
        ref = refs.get(entry.get("id", ""))
        rest = {key: value for key, value in entry.items() if key != "layers"}
        return rest if ref is None else {**rest, "layers": ref}

    return {**document, "media": [settled(entry) for entry in media]}


def _fields_node(source: bytes) -> yaml.MappingNode | None:
    try:
        root = compose_yaml(source)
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


def gallery_version(listing: Listing) -> str:
    """The gallery's version, for a save that replaces it. ``layers:`` is left out: the layer
    routes own it, so no gallery save can be stale by it."""
    media = listing.model_dump(
        mode="json", include={"media"}, exclude={"media": {"__all__": {"layers"}}}
    )
    return content_revision(json.dumps(media, sort_keys=True).encode())


def _delete(path: Path) -> None:
    retrying(lambda: path.unlink(missing_ok=True))


class StaleGalleryError(StaleError):
    def __init__(self, name: str) -> None:
        super().__init__(f"the gallery of {name} changed since it was loaded; reload it first")


class ListingMissingError(MissingError):
    def __init__(self, name: str) -> None:
        super().__init__(f"no listing {name!r}")
        self.name = name


class ListingNameTakenError(ConflictError, ValueError):
    def __init__(self, name: str) -> None:
        super().__init__(f"a listing already exists named {name!r}")
        self.name = name


class ListingDocuments:
    def __init__(self, workspace: Workspace) -> None:
        self._workspace = workspace

    @contextmanager
    def lock(self, name: str, *more: str) -> Iterator[None]:
        with locks.hold(self._workspace, "listing", name, *more):
            yield

    def exists(self, name: str) -> bool:
        return self._workspace.listing_file(name).is_file()

    def is_free(self, name: str) -> bool:
        return not self._workspace.listing_dir(name).exists()

    def read(self, name: str) -> Document:
        return self.read_source(name)[0]

    def read_source(self, name: str) -> tuple[Document, bytes]:
        """The document and the bytes it was parsed from."""
        path = self._workspace.listing_file(name)
        try:
            source = read_bytes_retrying(path)
        except FileNotFoundError:
            raise ListingMissingError(name) from None
        raw = safe_load_yaml(source.decode("utf-8"))
        return (raw if isinstance(raw, dict) else {}), source

    def edit(
        self,
        name: str,
        change: Callable[[Document], Document | None],
        *,
        validate: bool = False,
        layers: Mapping[str, str | None] = MappingProxyType({}),
    ) -> Document | None:
        """``validate``: refuse a change that will not validate, with its ids filled in.
        ``layers``, by entry id, is the one way to set or (``None``) clear an entry's
        ``layers:`` (spec, *Lifecycle*); what ``change`` does to the key is undone."""
        with self.lock(name):
            current = self.read(name)
            # A copy, so a callback that mutates in place still compares unequal.
            changed = change(copy.deepcopy(current))
            if changed is not None:
                refs = {**raw_layer_refs(current), **layers}
                changed = _with_layers(with_entry_ids(changed), refs)
                if validate:
                    self.validated(changed)
                if changed != current:
                    self._write(name, changed)
            return changed

    def create(self, name: str, document: Mapping[str, Any]) -> Path:
        with self.lock(name):
            if not self.is_free(name):
                raise ListingNameTakenError(name)
            return self.write(name, document)

    def write(self, name: str, document: Mapping[str, Any]) -> Path:
        """Overwrites: only for a writer that already owns ``name``."""
        document = with_entry_ids(document)
        with self.lock(name):
            document = _with_layers(document, self._stored_layers(name))
            self.validated(document)
            return self._write(name, document)

    def validated(self, document: Mapping[str, Any]) -> Listing:
        return Listing.model_validate(
            with_entry_ids(document), context={"currency": self._workspace.defaults.etsy.currency}
        )

    def _write(self, name: str, document: Mapping[str, Any]) -> Path:
        """Spec, *Lifecycle*: a layer file the document no longer names is deleted once the
        document is written, so removing an image from the gallery removes its layers."""
        path = self._workspace.listing_file(name)
        before = set(self._stored_layers(name).values())
        write_yaml_atomic(
            path,
            document,
            new=lambda: yaml.safe_dump(dict(document), sort_keys=False, allow_unicode=True),
        )
        for ref in before - set(raw_layer_refs(document).values()):
            entry_id = layer_ref_entry(ref)
            if entry_id is not None:  # a hand-edited path elsewhere is never deleted
                _delete(self._workspace.layer_file(name, entry_id))
        return path

    def _stored_layers(self, name: str) -> dict[str, str]:
        try:
            return raw_layer_refs(self.read(name))
        except (ListingMissingError, yaml.YAMLError):
            return {}
