"""Layer files, ``listings/<name>/layers/<entry id>.yaml``: the one way to read and save them, and
to find those using a graphic component or a picture (technical design, *Layer files*)."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

import yaml
from pydantic import ValidationError

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.config.errors import safe_load_yaml
from etsy_listings.core.config.layers import (
    ComponentCopy,
    LayerFile,
    layer_file_document,
    layer_ref,
    layer_ref_entry,
    parse_layer_file,
    raw_layer_refs,
)
from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.layers.versioned import StaleVersionError, Versioned, unchanged_bytes
from etsy_listings.core.workspace.atomic import read_bytes_retrying, retrying, write_bytes_atomic
from etsy_listings.core.workspace.file_version import file_version
from etsy_listings.core.workspace.listing_documents import ListingDocuments, ListingMissingError
from etsy_listings.core.workspace.revisions import (
    ABSENT_REVISION,
    content_revision,
    read_revisioned,
)
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.core.workspace.yaml_source import names_value, yaml_bytes


class EntryMissingError(MissingError):
    def __init__(self, listing: str, entry_id: str) -> None:
        super().__init__(f"{listing} has no gallery image {entry_id!r}")


class UnreadableLayersError(RefusedError):
    def __init__(self, path: Path, reason: str) -> None:
        super().__init__(f"{path.name} can't be read: {reason}")
        self.reason = reason


@dataclass(frozen=True, order=True)
class GalleryImage:
    listing: str
    entry: str
    """The gallery entry's id."""


@dataclass(frozen=True)
class LayerSave:
    image: GalleryImage
    layers: LayerFile
    """No layers deletes the file."""
    version: str
    """The version these layers were made from."""


@dataclass(frozen=True)
class ComponentUsers:
    images: list[GalleryImage]
    unreadable: dict[GalleryImage, str]
    """Images that may use it, whose layers can't be read -> why."""


@dataclass(frozen=True)
class _NamedFile:
    image: GalleryImage
    path: Path
    source: bytes
    problem: str | None = None
    """Why ``image``'s layers can't be read or saved, whatever the file holds."""

    def components(self) -> set[str]:
        if self.problem is not None:
            raise UnreadableLayersError(self.path, self.problem)
        return components_in(_parse(self.path, self.source))


_NamedPath = tuple[GalleryImage, Path, str | None]
"""An image, the file its entry names and its :attr:`_NamedFile.problem`."""


_MAX_CACHED_BYTES = 64 * 1024
_LAYER_FILE_CACHE: BoundedCache[bytes, LayerFile] = BoundedCache(512)
_ComponentCounts = tuple[tuple[str, int], ...]
"""Frozen, so no caller can change what the cache holds."""
_LISTING_COUNTS: BoundedCache[
    tuple[str, tuple[int | str, ...], tuple[tuple[str, tuple[int | str, ...]], ...]],
    _ComponentCounts,
] = BoundedCache(1024)


def _parse_bytes(path: Path, data: bytes) -> LayerFile:
    try:
        return parse_layer_file(safe_load_yaml(data) if data else None)
    except (yaml.YAMLError, ValidationError) as exc:
        raise UnreadableLayersError(path, str(exc).splitlines()[0]) from exc


def _parse(path: Path, data: bytes) -> LayerFile:
    if len(data) > _MAX_CACHED_BYTES:
        return _parse_bytes(path, data)
    return _LAYER_FILE_CACHE.get_or_compute(data, lambda: _parse_bytes(path, data)).model_copy(
        deep=True
    )


def components_in(layers: LayerFile) -> set[str]:
    return {layer.component for layer in layers.layers if isinstance(layer, ComponentCopy)}


def _may_use(path: Path, components: set[str]) -> bool:
    try:
        source = read_bytes_retrying(path)
    except FileNotFoundError:
        return False
    try:
        return not components.isdisjoint(components_in(_parse(path, source)))
    except UnreadableLayersError:
        return any(names_value(source, component) for component in components)


class LayerFiles:
    """A file's version is its content hash, or ``absent`` while there is none. The questions
    over every listing count the files a gallery entry names; any other is an orphan, which
    nothing draws."""

    def __init__(self, workspace: Workspace) -> None:
        self._workspace = workspace
        self._documents = ListingDocuments(workspace)

    def read(self, image: GalleryImage) -> Versioned[LayerFile]:
        with self._documents.lock(image.listing):
            self._require_entry(image)
            path = self._path(image)
            data, version = read_revisioned(path, absent_ok=True)
            return Versioned(_parse(path, data), version)

    def named(self, image: GalleryImage) -> LayerFile:
        """The layers of an image whose entry names its file, which must therefore exist."""
        path = self._path(image)
        try:
            return _parse(path, read_bytes_retrying(path))
        except FileNotFoundError:
            raise UnreadableLayersError(path, "it is missing") from None

    def save(self, saves: Sequence[LayerSave]) -> list[Versioned[LayerFile]]:
        """Writes every file, and each entry's ``layers:`` with it, or none when any is refused.
        When the disk fails part way, each image has its old layers or its new ones, whole."""
        if not saves:
            return []
        with self._documents.lock(*sorted({save.image.listing for save in saves})):
            edited: dict[GalleryImage, bytes] = {}
            for save in saves:
                if save.image in edited:
                    raise StaleVersionError(self._path(save.image))
                edited[save.image] = self._edited_locked(save)
            return [self._write_locked(image, data) for image, data in edited.items()]

    def using_component(self, component_id: str) -> ComponentUsers:
        users = ComponentUsers([], {})
        for file in self._named_files():
            try:
                if component_id in file.components():
                    users.images.append(file.image)
            except UnreadableLayersError as exc:
                if names_value(file.source, component_id):
                    users.unreadable[file.image] = exc.reason
        users.images.sort()
        return users

    def component_counts(self) -> Counter[str]:
        """How many images use each component; one that can't be read uses none. A listing's
        counts are remembered until its ``listing.yaml`` or a file in its folder changes."""
        counts: Counter[str] = Counter()
        for listing in self._workspace.listing_names():
            folder = self._workspace.layer_files(listing)
            if folder:
                counts.update(dict(self._listing_counts(listing, folder)))
        return counts

    def _listing_counts(self, listing: str, folder: list[Path]) -> _ComponentCounts:
        try:
            key = (
                str(self._workspace.listing_dir(listing)).casefold(),
                file_version(self._workspace.listing_file(listing)),
                tuple((path.name, file_version(path)) for path in folder),
            )
        except OSError:
            return self._count_listing(listing, folder)
        return _LISTING_COUNTS.get_or_compute(key, lambda: self._count_listing(listing, folder))

    def _count_listing(self, listing: str, folder: list[Path]) -> _ComponentCounts:
        counts: Counter[str] = Counter()
        for file in self._listing_files(listing, folder):
            try:
                counts.update(file.components())
            except UnreadableLayersError:
                continue
        return tuple(sorted(counts.items()))

    def using_picture(self, ref: str) -> list[GalleryImage]:
        """Images whose layers name ``ref``: a layer's picture or a copy's value."""
        return [file.image for file in self._named_files() if names_value(file.source, ref)]

    def may_use(self, listing: str, components: set[str]) -> bool:
        """Whether any file in ``listing``'s folder, orphans included, uses one of ``components``.
        Skipping orphans would mean parsing ``listing.yaml``, too slow for a question asked of
        every listing at once."""
        return any(_may_use(path, components) for path in self._workspace.layer_files(listing))

    def _path(self, image: GalleryImage) -> Path:
        return self._workspace.layer_file(image.listing, image.entry)

    def _require_entry(self, image: GalleryImage) -> None:
        media = self._documents.read(image.listing).get("media") or []
        if not any(isinstance(entry, dict) and entry.get("id") == image.entry for entry in media):
            raise EntryMissingError(image.listing, image.entry)

    def _edited_locked(self, save: LayerSave) -> bytes:
        """The file's bytes after ``save``, empty to delete it."""
        self._require_entry(save.image)
        current = unchanged_bytes(self._path(save.image), save.version)
        return yaml_bytes(current, layer_file_document(save.layers)) if save.layers.layers else b""

    def _write_locked(self, image: GalleryImage, data: bytes) -> Versioned[LayerFile]:
        """A failure between the two writes leaves an orphan, never an entry naming no file."""
        path = self._path(image)
        if data:
            write_bytes_atomic(path, data)
            self._set_ref_locked(image, layer_ref(image.entry))
            return Versioned(_parse(path, data), content_revision(data))
        self._set_ref_locked(image, None)
        retrying(lambda: path.unlink(missing_ok=True))
        return Versioned(LayerFile(), ABSENT_REVISION)

    def _set_ref_locked(self, image: GalleryImage, ref: str | None) -> None:
        self._documents.edit(image.listing, lambda raw: raw, layers={image.entry: ref})

    def _named_files(self) -> Iterator[_NamedFile]:
        for listing in self._workspace.listing_names():
            folder = self._workspace.layer_files(listing)
            if folder:
                yield from self._listing_files(listing, folder)

    def _listing_files(self, listing: str, folder: list[Path]) -> Iterator[_NamedFile]:
        for image, path, problem in self._named_paths(listing, folder):
            try:
                yield _NamedFile(image, path, read_bytes_retrying(path), problem)
            except FileNotFoundError:
                continue

    def _named_paths(self, listing: str, folder: list[Path]) -> list[_NamedPath]:
        """While ``listing.yaml`` can't be read, any file in ``folder`` may be named."""
        try:
            refs = raw_layer_refs(self._documents.read(listing))
        except ListingMissingError:
            return []
        except (yaml.YAMLError, UnicodeDecodeError) as exc:
            problem = f"listing.yaml can't be read: {str(exc).splitlines()[0]}"
            return [(GalleryImage(listing, path.stem), path, problem) for path in folder]
        return list(self._ref_paths(listing, refs))

    def _ref_paths(self, listing: str, refs: Mapping[str, str]) -> Iterator[_NamedPath]:
        for entry, ref in refs.items():
            named = layer_ref_entry(ref)
            if named is None or (named != entry and refs.get(named) == ref):
                continue
            problem = None if named == entry else f"they must be in {layer_ref(entry)}, not {ref}"
            yield GalleryImage(listing, entry), self._workspace.layer_file(listing, named), problem
