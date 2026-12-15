"""The shop's graphic components, ``graphic-components/<id>.yaml``, and where images use them
(spec, *Graphic components*; technical design, *API*).

Deleting a component in use takes the layer files the client rewrote with
``ops.deleteComponent`` (copies detached into grouped plain elements, which needs each image's
layer context, so the core does it). The server only checks and writes: every image using the
component must be among them, at the version the client read, and none may still use it. Then
it saves them all under the listings' locks, and only then deletes the component, so a refusal
anywhere leaves every file as it was.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterator, Sequence
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass

import yaml
from pydantic import ValidationError

from etsy_listings.core.config.layers import (
    ComponentCopy,
    GraphicComponent,
    LayerFile,
    component_document,
    new_component_id,
    parse_component,
    raw_layer_refs,
)
from etsy_listings.core.errors import ConflictError, MissingError, RefusedError
from etsy_listings.core.layers.files import (
    StaleVersionError,
    Versioned,
    check_version,
    read_layer_file,
    read_versioned,
    require_entry,
    save_layers,
    yaml_bytes,
)
from etsy_listings.core.workspace.atomic import write_bytes_atomic
from etsy_listings.core.workspace.listing_documents import ListingDocuments, ListingMissingError
from etsy_listings.core.workspace.locks import keyed_lock
from etsy_listings.core.workspace.workspace import Workspace

NEW_SIZE = (800, 600)
_NEW_NAME = re.compile(r"^New component (\d+)$")


class ComponentMissingError(MissingError):
    def __init__(self, component_id: str) -> None:
        super().__init__(f"no graphic component {component_id!r}")


class UnreadableComponentError(RefusedError):
    def __init__(self, component_id: str, reason: str) -> None:
        super().__init__(f"graphic component {component_id} can't be read: {reason}")


class UsagesChangedError(ConflictError):
    def __init__(self, missing: Sequence[Usage]) -> None:
        names = ", ".join(f"{u.listing} image {u.entry}" for u in missing)
        super().__init__(f"the component is now also used by {names}; reload and try again")


class StillUsedError(RefusedError):
    def __init__(self, usage: Usage) -> None:
        super().__init__(f"{usage.listing} image {usage.entry} still uses the component")


@dataclass(frozen=True, order=True)
class Usage:
    listing: str
    entry: str


@dataclass(frozen=True)
class ComponentSummary:
    component: GraphicComponent
    version: str
    usage_count: int
    """Images with a copy of it, each counted once."""


@dataclass(frozen=True)
class RewrittenFile:
    listing: str
    entry: str
    layers: LayerFile
    version: str
    """The version of the file the client rewrote."""


def used_components(layers: LayerFile) -> set[str]:
    return {layer.component for layer in layers.layers if isinstance(layer, ComponentCopy)}


def _all_uses(workspace: Workspace) -> dict[Usage, set[str]]:
    """Every layered image and the components it uses; an unreadable file uses none."""
    found: dict[Usage, set[str]] = {}
    for listing in workspace.listing_names():
        try:
            refs = raw_layer_refs(ListingDocuments(workspace).read(listing))
        except (ListingMissingError, yaml.YAMLError):
            continue
        for entry in refs:
            layers = read_layer_file(workspace.layer_file(listing, entry))
            if isinstance(layers, LayerFile):
                found[Usage(listing, entry)] = used_components(layers)
    return found


def usages(workspace: Workspace, component_id: str) -> list[Usage]:
    return sorted(usage for usage, uses in _all_uses(workspace).items() if component_id in uses)


@contextmanager
def _component_lock(workspace: Workspace, component_id: str) -> Iterator[None]:
    with keyed_lock(str(workspace.graphic_component_file(component_id).resolve()) + "|component"):
        yield


def _parse(component_id: str, data: bytes) -> GraphicComponent:
    try:
        return parse_component(component_id, yaml.safe_load(data))
    except (yaml.YAMLError, ValidationError) as exc:
        raise UnreadableComponentError(component_id, str(exc).splitlines()[0]) from exc


def read_component(workspace: Workspace, component_id: str) -> Versioned[GraphicComponent]:
    data, version = read_versioned(workspace.graphic_component_file(component_id))
    if not data:
        raise ComponentMissingError(component_id)
    return Versioned(_parse(component_id, data), version)


def list_components(workspace: Workspace) -> list[ComponentSummary]:
    """Each readable component, by name; one that won't parse is left out of the library."""
    counts = Counter(use for uses in _all_uses(workspace).values() for use in uses)
    summaries: list[ComponentSummary] = []
    for component_id in workspace.graphic_component_ids():
        try:
            read = read_component(workspace, component_id)
        except (UnreadableComponentError, ComponentMissingError):
            continue
        summaries.append(ComponentSummary(read.value, read.version, counts[component_id]))
    return sorted(summaries, key=lambda summary: summary.component.name.casefold())


def _component_bytes(current: bytes, component: GraphicComponent) -> bytes:
    document = component_document(component)
    data = yaml_bytes(current, document)
    if list(yaml.safe_load(data).get("variables") or {}) == [v.name for v in component.variables]:
        return data
    # An in-place edit never moves a key, so reordered variables are taken out and written anew.
    unordered = {key: value for key, value in document.items() if key != "variables"}
    return yaml_bytes(yaml_bytes(data, unordered), document)


def _write(workspace: Workspace, component: GraphicComponent, current: bytes) -> str:
    path = workspace.graphic_component_file(component.id)
    data = _component_bytes(current, component)
    path.parent.mkdir(parents=True, exist_ok=True)
    write_bytes_atomic(path, data)
    return read_versioned(path)[1]


def create_component(workspace: Workspace) -> Versioned[GraphicComponent]:
    """An empty 800 x 600 ``New component N``, numbered after the highest one there."""
    with _component_lock(workspace, "new"):
        taken = workspace.graphic_component_ids()
        names = [summary.component.name for summary in list_components(workspace)]
        numbers = [int(match[1]) for name in names if (match := _NEW_NAME.match(name))]
        name = f"New component {max(numbers, default=0) + 1}"
        component = GraphicComponent(id=new_component_id(taken, name), name=name, size=NEW_SIZE)
        return Versioned(component, _write(workspace, component, b""))


def save_component(
    workspace: Workspace, component: GraphicComponent, *, version: str
) -> Versioned[GraphicComponent]:
    with _component_lock(workspace, component.id):
        path = workspace.graphic_component_file(component.id)
        current = check_version(path, version)
        if not current:
            raise ComponentMissingError(component.id)
        return Versioned(component, _write(workspace, component, current))


def delete_component(
    workspace: Workspace, component_id: str, rewritten: Sequence[RewrittenFile]
) -> None:
    if not workspace.graphic_component_file(component_id).is_file():
        raise ComponentMissingError(component_id)
    listings = {usage.listing for usage in usages(workspace, component_id)}
    listings |= {file.listing for file in rewritten}
    with ExitStack() as stack:
        if listings:
            stack.enter_context(ListingDocuments(workspace).lock(*sorted(listings)))
        stack.enter_context(_component_lock(workspace, component_id))
        _check_rewrites(workspace, component_id, rewritten)
        for file in rewritten:
            save_layers(workspace, file.listing, file.entry, file.layers, version=file.version)
        workspace.graphic_component_file(component_id).unlink()


def _check_rewrites(
    workspace: Workspace, component_id: str, rewritten: Sequence[RewrittenFile]
) -> None:
    """Under the locks, before anything is written: a stale version or an image left out
    refuses the whole delete."""
    given = {Usage(file.listing, file.entry) for file in rewritten}
    missing = [usage for usage in usages(workspace, component_id) if usage not in given]
    if missing:
        raise UsagesChangedError(missing)
    for file in rewritten:
        require_entry(workspace, file.listing, file.entry)
        path = workspace.layer_file(file.listing, file.entry)
        if read_versioned(path)[1] != file.version:
            raise StaleVersionError(path)
        if component_id in used_components(file.layers):
            raise StillUsedError(Usage(file.listing, file.entry))
