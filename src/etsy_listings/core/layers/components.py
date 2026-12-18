"""The shop's graphic components, ``graphic-components/<id>.yaml``, and where images use them
(spec, *Graphic components*; technical design, *API*).

Deleting a component in use takes the layer files the client rewrote with
``ops.deleteComponent`` (copies detached into grouped plain elements, which needs each image's
layer context, so the core does it). The server only checks and writes: every image using the
component must be among them, at the version the client read, and none may still use it. Then
it saves them all under the listings' locks, and only then deletes the component, so a refusal
anywhere leaves every file as it was, and a failure part way leaves the component its copies need.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterator, Sequence
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass

import yaml
from pydantic import ValidationError

from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.config.errors import safe_load_yaml
from etsy_listings.core.config.layers import (
    GraphicComponent,
    component_document,
    new_component_id,
    parse_component,
)
from etsy_listings.core.errors import ConflictError, MissingError, RefusedError
from etsy_listings.core.layers.files import (
    ComponentUsers,
    GalleryImage,
    LayerFiles,
    LayerSave,
    components_in,
)
from etsy_listings.core.layers.versioned import Versioned, unchanged_bytes
from etsy_listings.core.workspace.atomic import retrying, write_bytes_atomic
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.locks import keyed_lock
from etsy_listings.core.workspace.revisions import content_revision, read_revisioned
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.core.workspace.yaml_source import yaml_bytes

NEW_SIZE = (800, 600)
_NEW_NAME = re.compile(r"^New component (\d+)$")


class ComponentMissingError(MissingError):
    def __init__(self, component_id: str) -> None:
        super().__init__(f"no graphic component {component_id!r}")


class UnreadableComponentError(RefusedError):
    def __init__(self, component_id: str, reason: str) -> None:
        super().__init__(f"graphic component {component_id} can't be read: {reason}")


class UsagesChangedError(ConflictError):
    def __init__(self, missing: Sequence[GalleryImage]) -> None:
        names = ", ".join(f"{u.listing} image {u.entry}" for u in missing)
        super().__init__(f"the component is now also used by {names}; reload and try again")


class StillUsedError(RefusedError):
    def __init__(self, image: GalleryImage) -> None:
        super().__init__(f"{image.listing} image {image.entry} still uses the component")


class UnreadableUserError(RefusedError):
    def __init__(self, image: GalleryImage, reason: str) -> None:
        super().__init__(
            f"{image.listing} image {image.entry} may use the component, "
            f"but its layers can't be read: {reason}"
        )


@dataclass(frozen=True)
class ComponentSummary:
    component: GraphicComponent
    version: str
    usage_count: int
    """Images with a copy of it, each counted once."""


def usages(workspace: Workspace, component_id: str) -> list[GalleryImage]:
    return LayerFiles(workspace).using_component(component_id).images


@contextmanager
def _component_lock(workspace: Workspace, component_id: str) -> Iterator[None]:
    with keyed_lock(str(workspace.graphic_component_file(component_id).resolve()) + "|component"):
        yield


_MAX_CACHED_BYTES = 64 * 1024
_COMPONENT_CACHE: BoundedCache[tuple[str, bytes], GraphicComponent] = BoundedCache(256)


def _parse_bytes(component_id: str, data: bytes) -> GraphicComponent:
    try:
        return parse_component(component_id, safe_load_yaml(data))
    except (yaml.YAMLError, ValidationError) as exc:
        raise UnreadableComponentError(component_id, str(exc).splitlines()[0]) from exc


def _parse(component_id: str, data: bytes) -> GraphicComponent:
    if len(data) > _MAX_CACHED_BYTES:
        return _parse_bytes(component_id, data)
    return _COMPONENT_CACHE.get_or_compute(
        (component_id, data), lambda: _parse_bytes(component_id, data)
    ).model_copy(deep=True)


def read_component(workspace: Workspace, component_id: str) -> Versioned[GraphicComponent]:
    path = workspace.graphic_component_file(component_id)
    data, version = read_revisioned(path, absent_ok=True)
    if not data:
        raise ComponentMissingError(component_id)
    return Versioned(_parse(component_id, data), version)


def list_components(workspace: Workspace, *, include_usage: bool = True) -> list[ComponentSummary]:
    """Each readable component, by name; one that won't parse is left out of the library.
    Without ``include_usage`` every usage count is 0 and no layer file is read."""
    counts = LayerFiles(workspace).component_counts() if include_usage else Counter[str]()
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
    if list(safe_load_yaml(data).get("variables") or {}) == [v.name for v in component.variables]:
        return data
    # An in-place edit never moves a key, so reordered variables are taken out and written anew.
    unordered = {key: value for key, value in document.items() if key != "variables"}
    return yaml_bytes(yaml_bytes(data, unordered), document)


def _write(workspace: Workspace, component: GraphicComponent, current: bytes) -> str:
    path = workspace.graphic_component_file(component.id)
    data = _component_bytes(current, component)
    write_bytes_atomic(path, data)
    return content_revision(data)


def create_component(workspace: Workspace) -> Versioned[GraphicComponent]:
    """An empty 800 x 600 ``New component N``, numbered after the highest one there."""
    with _component_lock(workspace, "new"):
        taken = workspace.graphic_component_ids()
        names = [
            summary.component.name for summary in list_components(workspace, include_usage=False)
        ]
        numbers = [int(match[1]) for name in names if (match := _NEW_NAME.match(name))]
        name = f"New component {max(numbers, default=0) + 1}"
        component = GraphicComponent(id=new_component_id(taken, name), name=name, size=NEW_SIZE)
        return Versioned(component, _write(workspace, component, b""))


def save_component(
    workspace: Workspace, component: GraphicComponent, *, version: str
) -> Versioned[GraphicComponent]:
    with _component_lock(workspace, component.id):
        path = workspace.graphic_component_file(component.id)
        current = unchanged_bytes(path, version)
        if not current:
            raise ComponentMissingError(component.id)
        return Versioned(component, _write(workspace, component, current))


def delete_component(
    workspace: Workspace, component_id: str, rewritten: Sequence[LayerSave]
) -> None:
    path = workspace.graphic_component_file(component_id)
    if not path.is_file():
        raise ComponentMissingError(component_id)
    files = LayerFiles(workspace)
    listings = {image.listing for image in files.using_component(component_id).images}
    listings |= {save.image.listing for save in rewritten}
    with ExitStack() as stack:
        if listings:
            stack.enter_context(ListingDocuments(workspace).lock(*sorted(listings)))
        stack.enter_context(_component_lock(workspace, component_id))
        _refuse_losing_copies(files.using_component(component_id), component_id, rewritten)
        files.save(rewritten)
        retrying(path.unlink)


def _refuse_losing_copies(
    users: ComponentUsers, component_id: str, rewritten: Sequence[LayerSave]
) -> None:
    if users.unreadable:
        raise UnreadableUserError(*next(iter(users.unreadable.items())))
    missing = sorted(set(users.images) - {save.image for save in rewritten})
    if missing:
        raise UsagesChangedError(missing)
    for save in rewritten:
        if component_id in components_in(save.layers):
            raise StillUsedError(save.image)
