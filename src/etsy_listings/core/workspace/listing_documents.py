"""``listings/<name>/listing.yaml``: the one way to read, edit and write it.

The listing locks do not cover a second process, such as the CLI running
beside the UI server.
"""

from __future__ import annotations

import copy
from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import yaml

from etsy_listings.core.config.layers import layer_ref_entry, media_layer_refs
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.media import new_entry_id
from etsy_listings.core.errors import ConflictError, MissingError
from etsy_listings.core.workspace import locks
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_yaml_atomic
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
        if (
            not isinstance(entry, dict)
            or "id" in entry
            or not isinstance(entry.get("template"), str)
        ):
            return entry
        taken.append(new_entry_id(taken, entry["template"], entry.get("colour")))
        return {"id": taken[-1], **entry}

    return {**document, "media": [identified(entry) for entry in media]}


def _stored_layers(document: Mapping[str, Any]) -> dict[str, Any]:
    media = document.get("media")
    entries = media if isinstance(media, list) else []
    return {
        entry["id"]: entry["layers"]
        for entry in entries
        if isinstance(entry, dict) and "id" in entry and "layers" in entry
    }


def with_stored_layers(document: Document, stored: Mapping[str, Any]) -> Document:
    """Spec, *Lifecycle*: only the layer-file routes set or clear an entry's ``layers:``, so an
    entry written without the key keeps the stored value, matched by entry id."""
    media = document.get("media")
    if not stored or not isinstance(media, list):
        return document

    def kept(entry: object) -> object:
        if not isinstance(entry, dict) or "layers" in entry or entry.get("id") not in stored:
            return entry
        return {**entry, "layers": stored[entry["id"]]}

    return {**document, "media": [kept(entry) for entry in media]}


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
        path = self._workspace.listing_file(name)
        try:
            text = read_bytes_retrying(path).decode("utf-8")
        except FileNotFoundError:
            raise ListingMissingError(name) from None
        raw = yaml.safe_load(text)
        return raw if isinstance(raw, dict) else {}

    def edit(
        self,
        name: str,
        change: Callable[[Document], Document | None],
        *,
        validate: bool = False,
    ) -> Document | None:
        """``validate``: refuse a change that will not validate, with its ids filled in."""
        with self.lock(name):
            current = self.read(name)
            # A copy, so a callback that mutates in place still compares unequal.
            changed = change(copy.deepcopy(current))
            if changed is not None:
                changed = with_stored_layers(with_entry_ids(changed), _stored_layers(current))
                if validate:
                    self.validated(changed)
                if changed != current:
                    self._write(name, changed)
            return changed

    def clear_layers(self, name: str, entry_id: str) -> None:
        """The layer-file route's empty save: the one writer that drops an entry's ``layers:``
        key, and so deletes its layer file."""

        def cleared(entry: object) -> object:
            if not isinstance(entry, dict) or entry.get("id") != entry_id or "layers" not in entry:
                return entry
            return {key: value for key, value in entry.items() if key != "layers"}

        with self.lock(name):
            current = self.read(name)
            media = current.get("media")
            if not isinstance(media, list):
                return
            changed = {**current, "media": [cleared(entry) for entry in media]}
            if changed != current:
                self._write(name, changed)

    def create(self, name: str, document: Mapping[str, Any]) -> Path:
        with self.lock(name):
            if not self.is_free(name):
                raise ListingNameTakenError(name)
            return self.write(name, document)

    def write(self, name: str, document: Mapping[str, Any]) -> Path:
        """Overwrites: only for a writer that already owns ``name``."""
        document = with_entry_ids(document)
        with self.lock(name):
            document = with_stored_layers(document, self._stored_layers(name))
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
        before = {ref for ref in self._stored_layers(name).values() if isinstance(ref, str)}
        write_yaml_atomic(
            path,
            document,
            new=lambda: yaml.safe_dump(dict(document), sort_keys=False, allow_unicode=True),
        )
        for ref in before - set(media_layer_refs(document.get("media"))):
            entry_id = layer_ref_entry(ref)
            if entry_id is not None:  # a hand-edited path elsewhere is never deleted
                self._workspace.layer_file(name, entry_id).unlink(missing_ok=True)
        return path

    def _stored_layers(self, name: str) -> dict[str, Any]:
        try:
            return _stored_layers(self.read(name))
        except (ListingMissingError, yaml.YAMLError):
            return {}
