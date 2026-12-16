"""An image's layer file, a graphic component and a listing field, as the workspace stores them
(technical design, *File formats*).

The element attributes, their kinds and defaults are read from the shared core's
``layers-schema.json`` rather than restated, so Python checks the shape a value has and leaves
evaluating references to the core. Attributes equal to their default are left out when written.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Iterable, Mapping
from functools import cache
from importlib.resources import files
from typing import Annotated, Any, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from etsy_listings.core.config.slug import allocate, slugify

Kind = Literal["text", "number", "colour", "image", "font", "visible"]
ElementType = Literal["text", "image", "art", "shape"]
LayerValue = bool | int | float | str | None
"""A literal of the attribute's kind, or a string holding references (``{listing.name}``)."""

NAME_PATTERN: Final = r"^[A-Za-z0-9_-]+$"
"""A variable's or field's name: one segment of a reference path, so never a dot."""
_ID_PATTERN: Final = r"^[A-Za-z0-9_-]+$"
COMPONENT_ID_PATTERN: Final = r"^[a-z0-9][a-z0-9-]*$"
MIN_SIZE: Final = 50
MAX_SIZE: Final = 2048
"""A component's canvas, either side (spec, *Graphic components*)."""

_LAYER_REF = re.compile(r"^\./layers/([a-z0-9][a-z0-9-]*)\.yaml$")


def layer_ref(entry_id: str) -> str:
    """The one path an entry's ``layers:`` may hold (technical design, *File formats*)."""
    return f"./layers/{entry_id}.yaml"


def layer_ref_entry(ref: str) -> str | None:
    """The entry id ``ref`` names when it is a layer file's path, else ``None``."""
    match = _LAYER_REF.match(ref)
    return match[1] if match else None


def raw_layer_refs(document: Mapping[str, Any]) -> dict[str, str]:
    """Entry id -> ``layers:``, from a ``listing.yaml`` as written, in gallery order."""
    media = document.get("media")
    return {
        entry["id"]: entry["layers"]
        for entry in (media if isinstance(media, list) else [])
        if isinstance(entry, Mapping) and "id" in entry and isinstance(entry.get("layers"), str)
    }


_REFERENCE = re.compile(r"\{\{|\{\s*([A-Za-z0-9_.-]+)\s*\}")
_SINGLE_REFERENCE = re.compile(r"^\{\s*([A-Za-z0-9_.-]+)\s*\}$")
"""The core's ``refs.ts`` syntax: ``{{`` writes a literal brace."""


@cache
def layer_schema() -> dict[str, Any]:
    """``layers-schema.json``, generated from the core's ``ATTRS`` by ``npm run build``."""
    data = files("etsy_listings.core.layers").joinpath("layers-schema.json").read_bytes()
    schema: dict[str, Any] = json.loads(data)
    return schema


def references(value: object) -> list[str]:
    """The reference paths in ``value``, in order."""
    if not isinstance(value, str):
        return []
    return [match[1] for match in _REFERENCE.finditer(value) if match[1]]


def _is_number(value: LayerValue) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _is_literal(value: LayerValue) -> bool:
    return isinstance(value, str) and not references(value)


_LITERALS: Final[Mapping[str, Callable[[LayerValue], bool]]] = {
    "text": lambda value: isinstance(value, str) or _is_number(value),
    "number": _is_number,
    "visible": lambda value: isinstance(value, bool),
    "colour": _is_literal,
    "font": _is_literal,
    "image": lambda value: value is None or _is_literal(value),
}
"""What a literal of each kind may be; every setting may instead hold exactly one reference,
and a text any number inline (spec, *References*)."""


def _kind_problem(kind: str, value: LayerValue) -> str | None:
    if isinstance(value, str) and _SINGLE_REFERENCE.match(value):
        return None
    return None if _LITERALS[kind](value) else f"is {value!r}, not a {kind} or one reference"


def _attribute_problems(element_type: str, attributes: Mapping[str, LayerValue]) -> list[str]:
    known: dict[str, dict[str, Any]] = layer_schema()["elements"][element_type]
    problems: list[str] = []
    for key, value in attributes.items():
        attribute = known.get(key)
        if attribute is None:
            problems.append(f"a {element_type} has no attribute {key!r}")
            continue
        problem = _kind_problem(attribute["kind"], value)
        options = attribute.get("options")
        if problem is None and options and not references(value) and value not in options:
            problem = f"is {value!r}, not one of {', '.join(map(str, options))}"
        if problem is not None:
            problems.append(f"{key} {problem}")
    return problems


def _group() -> Any:
    """A layer's group, left out of what is written and sent while it has none."""
    return Field(default=None, exclude_if=lambda group: group is None)


def _lock() -> Any:
    """Whether the editor's canvas holds a layer in place; left out while it doesn't. It draws
    nothing, so the core resolves layers without it."""
    return Field(default=False, exclude_if=lambda locked: not locked)


class Element(BaseModel):
    """A text, image, art (sticker) or shape. Its drawing attributes are the extra keys."""

    model_config = ConfigDict(extra="allow", frozen=True)

    id: str = Field(pattern=_ID_PATTERN)
    type: ElementType
    groupId: str | None = _group()  # noqa: N815 -- the core's key, kept as written
    locked: bool = _lock()

    @model_validator(mode="after")
    def _attributes(self) -> Element:
        problems = _attribute_problems(self.type, self.model_extra or {})
        if problems:
            raise ValueError(f"layer {self.id}: " + "; ".join(problems))
        return self

    def document(self) -> dict[str, Any]:
        defaults = layer_schema()["elements"][self.type]
        attributes = {
            key: value
            for key, value in (self.model_extra or {}).items()
            if value != defaults[key]["default"]
        }
        group = {} if self.groupId is None else {"groupId": self.groupId}
        lock = {"locked": True} if self.locked else {}
        return {"id": self.id, "type": self.type, **attributes, **group, **lock}


class ComponentCopy(BaseModel):
    """A graphic component placed on an image: the prototype's ``instance``. It holds only the
    variable values that differ from the component's defaults."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=_ID_PATTERN)
    type: Literal["component"]
    component: str
    x: int | float
    y: int | float
    rotation: int | float = Field(default=0, exclude_if=lambda rotation: rotation == 0)
    scale: int | float = Field(default=1, exclude_if=lambda scale: scale == 1)
    visible: bool = Field(default=True, exclude_if=lambda visible: visible is True)
    groupId: str | None = _group()  # noqa: N815 -- the core's key, kept as written
    locked: bool = _lock()
    values: dict[str, LayerValue] = Field(default={}, exclude_if=lambda values: not values)
    """Only the values that differ from the component's defaults."""

    def document(self) -> dict[str, Any]:
        return self.model_dump()


Layer = Annotated[Element | ComponentCopy, Field(discriminator="type")]


def _unique_ids(layers: Iterable[Element | ComponentCopy]) -> None:
    seen: set[str] = set()
    for layer in layers:
        if layer.id in seen:
            raise ValueError(f"two layers have the id {layer.id}; each needs its own")
        seen.add(layer.id)


class LayerFile(BaseModel):
    """``listings/<name>/layers/<entry id>.yaml``: an image's layers, bottom first."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    layers: list[Layer] = []

    @model_validator(mode="after")
    def _ids(self) -> LayerFile:
        _unique_ids(self.layers)
        return self


def parse_layer_file(document: object) -> LayerFile:
    return LayerFile.model_validate({} if document is None else document)


def layer_file_document(layer_file: LayerFile) -> dict[str, Any]:
    return {"layers": [layer.document() for layer in layer_file.layers]}


class Variable(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(pattern=NAME_PATTERN)
    label: str
    kind: Kind
    default: LayerValue = None


class GraphicComponent(BaseModel):
    """``graphic-components/<id>.yaml``; the id is the file's stem and never changes."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=COMPONENT_ID_PATTERN)
    name: str
    size: tuple[
        Annotated[int, Field(ge=MIN_SIZE, le=MAX_SIZE)],
        Annotated[int, Field(ge=MIN_SIZE, le=MAX_SIZE)],
    ]
    variables: list[Variable] = []
    """In order; a mapping by name on disk."""
    elements: list[Element] = []

    @model_validator(mode="after")
    def _unique(self) -> GraphicComponent:
        _unique_ids(self.elements)
        names = [variable.name for variable in self.variables]
        if len(set(names)) != len(names):
            raise ValueError("two variables share a name; each needs its own")
        return self


def parse_component(component_id: str, document: object) -> GraphicComponent:
    raw = dict(document) if isinstance(document, Mapping) else {}
    variables = raw.get("variables") or {}
    if isinstance(variables, Mapping):
        raw["variables"] = [
            {"name": name, **(spec if isinstance(spec, Mapping) else {})}
            for name, spec in variables.items()
        ]
    return GraphicComponent.model_validate({**raw, "id": component_id})


def component_document(component: GraphicComponent) -> dict[str, Any]:
    document: dict[str, Any] = {"name": component.name, "size": list(component.size)}
    if component.variables:
        document["variables"] = {
            v.name: {"label": v.label, "kind": v.kind, "default": v.default}
            for v in component.variables
        }
    document["elements"] = [element.document() for element in component.elements]
    return document


def new_component_id(taken: Iterable[str], name: str) -> str:
    """The only place component ids are made: a slug of the name at creation."""
    return allocate(slugify(name) or "component", taken)


class ListingField(BaseModel):
    """One of ``listing.yaml``'s ``fields:``, keyed there by its name."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    label: str
    kind: Kind
    value: LayerValue = None
