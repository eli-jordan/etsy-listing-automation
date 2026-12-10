"""The one editor for the workspace YAML files the Admin page saves, ``shop.yaml`` and
``settings.yaml``: read with a revision, edit against that revision, and refuse with
field errors keyed by dotted path. Each file stays where it is (``shop.yaml`` is how the
workspace root is found, ADR-0013); only the editing is shared."""

from __future__ import annotations

import copy
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ValidationError

from etsy_listings.core.application.refusals import (
    DocumentRevisionConflictError,
    InvalidDocumentEditError,
    field_errors_of,
)
from etsy_listings.core.config.errors import ConfigLoadError, format_validation_error, parse_yaml
from etsy_listings.core.workspace.revisions import (
    RevisionConflictError,
    read_revisioned,
    replace_if_unchanged,
)
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.core.workspace.yaml_source import UneditableYamlError, edit_yaml_bytes

type Candidate[M] = Callable[[dict[str, Any]], tuple[dict[str, Any], M]]
"""From the document the file holds (never mutated), the document to write and its model."""


@dataclass(frozen=True)
class YamlDocument[M: BaseModel]:
    model: type[M]
    path: Callable[[Workspace], Path]
    absent_ok: bool = False
    """No file reads as an empty document, and the first edit creates it."""
    sequence_keys: Mapping[tuple[str, ...], str] = field(default_factory=dict)
    """How ``edit_yaml_bytes`` matches each list's rows, so a row keeps its comments."""
    adopt: Callable[[Workspace, M], None] | None = None
    """Publishes a saved model to the running workspace. It runs under the file's lock once
    the write succeeded: published after the lock is released, an older save could
    overwrite what a newer save published."""

    def validated(self, document: dict[str, Any]) -> M:
        try:
            return self.model.model_validate(document)
        except ValidationError as exc:
            raise InvalidDocumentEditError(field_errors_of(exc)) from exc


@dataclass(frozen=True)
class DocumentView[M]:
    revision: str
    """sha256 of the file's exact bytes, or ``ABSENT_REVISION`` while there is no
    file; the next edit must name it."""
    model: M


def read_document[M: BaseModel](workspace: Workspace, document: YamlDocument[M]) -> DocumentView[M]:
    path = document.path(workspace)
    data, revision = read_revisioned(path, absent_ok=document.absent_ok)
    raw = parse_yaml(path, data.decode("utf-8-sig")) or {}
    try:
        return DocumentView(revision, document.model.model_validate(raw))
    except ValidationError as exc:
        raise format_validation_error(path, exc) from exc


def edit_document[M: BaseModel](
    workspace: Workspace,
    document: YamlDocument[M],
    *,
    expected_revision: str,
    candidate: Candidate[M],
    dry_run: bool = False,
) -> DocumentView[M]:
    """``dry_run`` refuses as the save would, and writes and adopts nothing."""
    path = document.path(workspace)
    if dry_run:
        source, revision = read_revisioned(path, absent_ok=document.absent_ok)
        if revision != expected_revision:
            raise DocumentRevisionConflictError(path.name)
        return DocumentView(revision, _edited(document, path, source, candidate)[1])
    adopted: list[M] = []

    def change(source: bytes) -> bytes:
        edited, model = _edited(document, path, source, candidate)
        adopted.append(model)
        return edited

    def publish() -> None:
        if document.adopt is not None:
            document.adopt(workspace, adopted[0])

    try:
        revised = replace_if_unchanged(
            path, expected_revision, change, absent_ok=document.absent_ok, adopt=publish
        )
    except RevisionConflictError as exc:
        raise DocumentRevisionConflictError(path.name) from exc
    (model,) = adopted
    return DocumentView(revised.revision, model)


def with_leaves(
    document: dict[str, Any], leaves: Mapping[str, object], *, none_removes: bool = False
) -> dict[str, Any]:
    """A copy of ``document`` with each dotted key set, creating or replacing any parent on
    the way that is not a mapping."""
    result = copy.deepcopy(document)
    for key, value in leaves.items():
        node, leaf = _parent_of(result, key)
        if value is None and none_removes:
            node.pop(leaf, None)
        else:
            node[leaf] = copy.deepcopy(dict(value) if isinstance(value, Mapping) else value)
    return result


def _parent_of(document: dict[str, Any], key: str) -> tuple[dict[str, Any], str]:
    *parents, leaf = key.split(".")
    node = document
    for part in parents:
        child = node.get(part)
        if not isinstance(child, dict):
            child = node[part] = {}
        node = child
    return node, leaf


def _edited[M: BaseModel](
    document: YamlDocument[M], path: Path, source: bytes, candidate: Candidate[M]
) -> tuple[bytes, M]:
    try:
        raw = parse_yaml(path, source.decode("utf-8-sig"))
    except ConfigLoadError as exc:
        raise InvalidDocumentEditError({"__root__": str(exc)}) from exc
    if raw is not None and not isinstance(raw, dict):
        raise InvalidDocumentEditError({"__root__": f"{path.name} is not a mapping"})
    written, model = candidate(raw or {})
    try:
        edited = edit_yaml_bytes(source, written, sequence_keys=document.sequence_keys)
    except UneditableYamlError as exc:
        raise InvalidDocumentEditError(
            {"__root__": f"{path}: {exc}. Edit this value in the file, then reload Settings."}
        ) from exc
    return edited, model


def refuse(refused: Mapping[str, str]) -> None:
    if refused:
        raise InvalidDocumentEditError(dict(refused))
