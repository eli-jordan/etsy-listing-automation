from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from etsy_listings.core.application.yaml_documents import (
    Candidate,
    DocumentView,
    YamlDocument,
    edit_document,
    read_document,
    refuse,
    with_leaves,
)
from etsy_listings.core.clients.t3 import forget_found_projects
from etsy_listings.core.config.custom_designs import RETIRED_KEYS
from etsy_listings.core.config.market_weights import METRICS, MarketWeights
from etsy_listings.core.config.settings import Settings, provider_cli_shaped
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.core.workspace.yaml_source import ITSELF

CONCURRENCY = "batch_ai.concurrency"
WEIGHTS = "market_seo.weights"
PROVIDERS = "ai.providers"
STEP_LIMIT = "ai.step_limit_minutes"
RUN_LIMIT = "ai.run_limit_minutes"
TEMPLATE_POSITIONS = "template_positions"
CUSTOM_DESIGNS = "custom_designs"
"""The Custom designs panel's section; like :data:`TEMPLATE_POSITIONS`, a save names part of
it and only the leaves it changes are written."""
FOLLOW_UPS = "follow_ups"
"""The Follow-ups page's Messages tab: a save names part of the section, like
:data:`CUSTOM_DESIGNS`."""
NOTIFICATIONS = "notifications"
"""Admin → Notifications: a save names part of the section, like :data:`FOLLOW_UPS`."""
BACKUP = "backup"
BACKUP_REPOSITORY = "backup.repository"
"""Not editable from Setup; written by the missing-repository actions."""
BACKUP_DESTINATIONS = "backup.destinations"
BACKUP_INTERVAL = "backup.interval_hours"
BACKUP_RETENTION = "backup.retention"
BACKUP_WORKSPACE_ID = "backup.workspace_id"
"""Not editable from Setup; written once, by ``backup_provisioning`` or
``backup_repository.ensure_workspace_id``."""
_WHOLE = 100
"""Percent: what the page's six shares total."""

EDITABLE_KEYS: tuple[str, ...] = (
    CONCURRENCY,
    WEIGHTS,
    PROVIDERS,
    STEP_LIMIT,
    RUN_LIMIT,
    TEMPLATE_POSITIONS,
    CUSTOM_DESIGNS,
    FOLLOW_UPS,
    NOTIFICATIONS,
    BACKUP_DESTINATIONS,
    BACKUP_INTERVAL,
    BACKUP_RETENTION,
)
"""One save may carry several keys. The page couples a provider enable or a
larger step limit with the run-limit increase it needs, so no written file
breaks ADR-0057's floor; nothing here raises the run limit on its own.

Backup's Setup page edits destinations, the interval and the retention; the
repository and the password are read-only there (interactions, *Set up and
Setup*), so only set-up writes the whole ``backup`` block, through
``backup_setup``. A destination is known by its path (``ITSELF``), so
removing one takes its comment with it and a kept one keeps its own."""


SETTINGS: YamlDocument[Settings] = YamlDocument(
    Settings,
    lambda workspace: workspace.settings_file(),
    absent_ok=True,
    sequence_keys={("ai", "providers"): "name", ("backup", "destinations"): ITSELF},
)


def default_weights() -> dict[str, int]:
    defaults = MarketWeights()
    return {metric: int(defaults.of(metric)) for metric in METRICS}


def read_settings(workspace: Workspace) -> DocumentView[Settings]:
    return read_document(workspace, SETTINGS)


def edit_settings(
    workspace: Workspace,
    *,
    expected_revision: str,
    changes: Mapping[str, object],
    editable: tuple[str, ...] = EDITABLE_KEYS,
    dry_run: bool = False,
) -> DocumentView[Settings]:
    """``editable`` widens what may change, for an owner other than the Admin page."""
    refuse(_refusals(changes, editable))
    view = edit_document(
        workspace,
        SETTINGS,
        expected_revision=expected_revision,
        candidate=_candidate(changes),
        dry_run=dry_run,
    )
    if not dry_run:
        forget_found_projects()
    return view


def _refusals(changes: Mapping[str, object], editable: tuple[str, ...]) -> dict[str, str]:
    refused = {key: "not editable from the Admin page" for key in changes if key not in editable}
    if WEIGHTS in changes and (problem := _percentage_problem(changes[WEIGHTS])):
        refused[WEIGHTS] = problem
    if TEMPLATE_POSITIONS in changes and not isinstance(changes[TEMPLATE_POSITIONS], Mapping):
        refused[TEMPLATE_POSITIONS] = "give the limits as scale, offset and rotation"
    if CUSTOM_DESIGNS in changes:
        refused.update(_custom_designs_shape(changes[CUSTOM_DESIGNS]))
    refused.update(_partial_sections_shape(changes))
    return refused


def _partial_sections_shape(changes: Mapping[str, object]) -> dict[str, str]:
    return {
        name: f"give the {name} values to change"
        for name in (FOLLOW_UPS, NOTIFICATIONS)
        if name in changes and not isinstance(changes[name], Mapping)
    }


def _custom_designs_shape(custom: object) -> dict[str, str]:
    if not isinstance(custom, Mapping):
        return {CUSTOM_DESIGNS: "give the custom_designs values to change"}
    return {
        f"{CUSTOM_DESIGNS}.{key}": "no longer a setting" for key in RETIRED_KEYS if key in custom
    }


def _candidate(changes: Mapping[str, object]) -> Candidate[Settings]:
    def candidate(raw: dict[str, Any]) -> tuple[dict[str, Any], Settings]:
        original = SETTINGS.validated(raw)
        written = with_leaves(raw, _leaf_changes(changes, original))
        validated = SETTINGS.validated(written)
        if PROVIDERS in changes:
            _retain_provider_source(raw, written, original, validated)
        return written, validated

    return candidate


_SECTIONS = (TEMPLATE_POSITIONS, CUSTOM_DESIGNS, FOLLOW_UPS, NOTIFICATIONS)


def _leaf_changes(changes: Mapping[str, object], original: Settings) -> dict[str, object]:
    """A section leaf the file does not hold yet is written, so validation can name it."""
    result = {key: value for key, value in changes.items() if key not in _SECTIONS}
    for name in _SECTIONS:
        section = changes.get(name)
        if isinstance(section, Mapping):
            current = getattr(original, name).model_dump()
            result.update(
                (f"{name}.{path}", value)
                for path, value in _leaves(section)
                if _at(current, path) != value
            )
    return result


def _leaves(mapping: Mapping[str, object], prefix: str = "") -> list[tuple[str, object]]:
    leaves: list[tuple[str, object]] = []
    for key, value in mapping.items():
        path = f"{prefix}{key}"
        if isinstance(value, Mapping) and value:
            leaves += _leaves(value, f"{path}.")
        else:
            leaves.append((path, value))
    return leaves


_MISSING = object()


def _at(document: object, path: str) -> object:
    for part in path.split("."):
        if not isinstance(document, Mapping) or part not in document:
            return _MISSING
        document = document[part]
    return document


def _retain_provider_source(
    raw: dict[str, Any], candidate: dict[str, Any], original: Settings, validated: Settings
) -> None:
    """The API materializes defaults for display, so unchanged preferences
    keep their original spelling and presence, matched by provider name, not
    position (ADR-0055/0056). A row still in the provider-CLI shape is written as
    its T3 entry."""
    old_ai = raw.get("ai")
    if not isinstance(old_ai, dict) or not isinstance(old_ai.get("providers"), list):
        return
    rows = old_ai["providers"]
    source = {row["name"]: row for row in rows if not provider_cli_shaped(row)}
    models = {row.name: row for row in original.ai.providers}
    for row, model in zip(candidate["ai"]["providers"], validated.ai.providers, strict=True):
        if model.name in source:
            _retain_row(row, source[model.name], before=models[model.name], after=model)


def _retain_row(
    row: dict[str, Any], source: dict[str, Any], *, before: object, after: object
) -> None:
    for key in ("enabled", "model", "options"):
        if getattr(before, key) != getattr(after, key):
            continue
        if key in source:
            row[key] = source[key]
        else:
            row.pop(key, None)


def _percentage_problem(weights: object) -> str | None:
    """Negatives and an all-zero total are left to ``MarketWeights``, which names the metric."""
    if not isinstance(weights, Mapping) or set(weights) != set(METRICS):
        return f"give a percentage for each of {', '.join(METRICS)}, and nothing else"
    values = list(weights.values())
    if not all(isinstance(v, int) and not isinstance(v, bool) for v in values):
        return "each share is a whole percentage"
    if sum(values) != _WHOLE:
        return f"the shares total {sum(values)}%, not 100%"
    return None
