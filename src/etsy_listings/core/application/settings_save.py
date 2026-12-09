from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from etsy_listings.core.application import workspace_settings
from etsy_listings.core.application.backup_repository import check_backup_paths
from etsy_listings.core.application.position_coverage import widens
from etsy_listings.core.application.refusals import InvalidDocumentEditError
from etsy_listings.core.application.workspace_settings import (
    BACKUP,
    BACKUP_DESTINATIONS,
    CONCURRENCY,
    EDITABLE_KEYS,
    TEMPLATE_POSITIONS,
)
from etsy_listings.core.application.yaml_documents import DocumentView
from etsy_listings.core.backup.destinations import create_destination
from etsy_listings.core.config.settings import Settings
from etsy_listings.core.errors import RefusedError
from etsy_listings.core.render.positions import PositionLimits
from etsy_listings.core.workspace.userpath import to_native_path
from etsy_listings.core.workspace.workspace import Workspace


class Wakes(Protocol):
    def wake(self) -> None: ...


class CoversPositions(Protocol):
    def cover_widened(self, saved: PositionLimits, limits: PositionLimits) -> None: ...


@dataclass(frozen=True)
class SettingsCoordinators:
    ai_queue: Wakes | None = None
    backups: Wakes | None = None
    coverage: CoversPositions | None = None


def save_settings(
    workspace: Workspace,
    *,
    expected_revision: str,
    changes: Mapping[str, object],
    editable: tuple[str, ...] = EDITABLE_KEYS,
    coordinators: SettingsCoordinators | None = None,
) -> DocumentView[Settings]:
    told = coordinators or SettingsCoordinators()
    before = _saved_limits(workspace, changes) if told.coverage is not None else None
    added = _added_destinations(workspace, changes)
    view = workspace_settings.edit_settings(
        workspace,
        expected_revision=expected_revision,
        changes=changes,
        editable=editable,
    )
    _create_folders(added)
    _tell(told, changes, before, view)
    return view


def check_settings_save(
    workspace: Workspace,
    *,
    expected_revision: str,
    changes: Mapping[str, object],
    editable: tuple[str, ...] = EDITABLE_KEYS,
) -> None:
    _added_destinations(workspace, changes)
    workspace_settings.edit_settings(
        workspace,
        expected_revision=expected_revision,
        changes=changes,
        editable=editable,
        dry_run=True,
    )


def _tell(
    told: SettingsCoordinators,
    changes: Mapping[str, object],
    before: PositionLimits | None,
    view: DocumentView[Settings],
) -> None:
    if told.ai_queue is not None and CONCURRENCY in changes:
        told.ai_queue.wake()
    if told.backups is not None and any(_is_backup(key) for key in changes):
        told.backups.wake()
    after = view.model.template_positions
    if told.coverage is not None and before is not None and widens(after, before):
        told.coverage.cover_widened(before, after)


def _is_backup(key: str) -> bool:
    return key == BACKUP or key.startswith(f"{BACKUP}.")


def _saved_limits(workspace: Workspace, changes: Mapping[str, object]) -> PositionLimits | None:
    if TEMPLATE_POSITIONS not in changes:
        return None
    saved = workspace.settings_if_readable(skipping="comparing saved position limits")
    return saved.template_positions if saved is not None else None


def _added_destinations(workspace: Workspace, changes: Mapping[str, object]) -> tuple[Path, ...]:
    edited = _edited_destinations(changes)
    if edited is None:
        return ()
    backup = workspace_settings.read_settings(workspace).model.backup
    known = set(backup.destinations) if backup is not None else set()
    offered = tuple(to_native_path(str(path)) for path in edited)
    storage = None if backup is None else backup.repository
    _refuse_overlapping(workspace, storage, offered)
    added = tuple(path for path in offered if path not in known)
    _refuse_unreachable(added)
    return added


def _edited_destinations(changes: Mapping[str, object]) -> Sequence[object] | None:
    edited = changes.get(BACKUP_DESTINATIONS)
    block = changes.get(BACKUP)
    if edited is None and isinstance(block, Mapping):
        edited = block.get("destinations")
    if not isinstance(edited, Sequence) or isinstance(edited, str):
        return None
    return edited


def _refuse_overlapping(
    workspace: Workspace, storage: Path | None, paths: tuple[Path, ...]
) -> None:
    if storage is not None and not storage.is_absolute():
        storage = None  # A repository path carried over from another operating system.
    try:
        check_backup_paths(workspace, storage, paths)
    except RefusedError as exc:
        raise InvalidDocumentEditError({BACKUP_DESTINATIONS: str(exc)}) from exc


def _refuse_unreachable(destinations: Sequence[Path]) -> None:
    for path in destinations:
        _refuse_invalid_folder(path)
    missing = [path for path in destinations if not path.is_dir() and not path.parent.is_dir()]
    if missing:
        listed = "; ".join(
            f"{path.parent} does not exist, so {path} cannot be created" for path in missing
        )
        raise InvalidDocumentEditError(
            {
                BACKUP_DESTINATIONS: f"{listed}. Connect the drive or sync folder, or choose "
                "another folder."
            }
        )


def _refuse_invalid_folder(path: Path) -> None:
    if not path.is_absolute():
        raise InvalidDocumentEditError({BACKUP_DESTINATIONS: f"{path} is not a full folder path."})
    if path.exists() and not path.is_dir():
        raise InvalidDocumentEditError({BACKUP_DESTINATIONS: f"{path} is a file. Choose a folder."})


def _create_folders(destinations: Sequence[Path]) -> None:
    for path in destinations:
        create_destination(path)
