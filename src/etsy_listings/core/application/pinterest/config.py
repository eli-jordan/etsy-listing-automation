"""Reading and editing ``pinterest.yaml`` (technical design, *Configuration: pinterest.yaml*):
the same revisioned, comment-preserving editor as ``settings.yaml`` (ADR-0055), and the shop's
listings as the occasions match them."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any, Final

from pydantic import ValidationError

from etsy_listings.core.application.listing_reads import list_listings
from etsy_listings.core.application.refusals import InvalidDocumentEditError, field_errors_of
from etsy_listings.core.application.yaml_documents import (
    DocumentView,
    YamlDocument,
    edit_document,
    read_document,
    refuse,
    with_leaves,
)
from etsy_listings.core.config.pinterest import (
    SEEDED_OCCASIONS,
    AgentSettings,
    Occasion,
    PinterestSettings,
)
from etsy_listings.core.errors import MissingError
from etsy_listings.core.pinterest.occasions import ListingText
from etsy_listings.core.workspace.workspace import Workspace

PINTEREST: YamlDocument[PinterestSettings] = YamlDocument(
    PinterestSettings,
    lambda workspace: workspace.pinterest_file(),
    absent_ok=True,
    # An occasion is known by its id, so a row keeps its comments when others change.
    sequence_keys={("occasions",): "id"},
)

SECTIONS: Final = ("schedule", "balance", "mix", "scenes", "agent", "posting")
"""The settings a save names part of; each key it sends replaces that key's value whole, so
``balance.shares`` and ``agent.options`` arrive complete."""
LOGO: Final = "logo"


type _Change = Callable[[dict[str, Any]], dict[str, Any]]
"""From the document the file holds (the seeded one before the first save), the one to write."""


class OccasionMissingError(MissingError):
    def __init__(self, occasion_id: str) -> None:
        super().__init__(f"No occasion {occasion_id!r} in pinterest.yaml")


def read_pinterest(workspace: Workspace) -> DocumentView[PinterestSettings]:
    return read_document(workspace, PINTEREST)


def edit_pinterest_settings(
    workspace: Workspace, *, expected_revision: str, changes: Mapping[str, object]
) -> DocumentView[PinterestSettings]:
    """``changes``: each section in :data:`SECTIONS` to the keys it changes, or ``logo``."""
    refuse(_refusals(changes))
    leaves: dict[str, object] = {}
    for name, value in changes.items():
        if name == LOGO:
            leaves[LOGO] = value
        else:
            assert isinstance(value, Mapping)
            leaves.update((f"{name}.{key}", item) for key, item in value.items())
    return _edit(workspace, expected_revision, lambda raw: with_leaves(raw, leaves))


def put_occasion(
    workspace: Workspace, *, expected_revision: str, occasion: Occasion
) -> DocumentView[PinterestSettings]:
    """Replaces the occasion with ``occasion``'s id in place, or adds it at the end."""
    row = occasion.model_dump(mode="json")

    def change(raw: dict[str, Any]) -> dict[str, Any]:
        rows = _rows(raw)
        at = next((i for i, r in enumerate(rows) if _id_of(r) == occasion.id), None)
        if at is None:
            rows.append(row)
        else:
            rows[at] = row
        return {**raw, "occasions": rows}

    return _edit(workspace, expected_revision, change)


def delete_occasion(
    workspace: Workspace, *, expected_revision: str, occasion_id: str
) -> DocumentView[PinterestSettings]:
    if read_pinterest(workspace).model.occasion(occasion_id) is None:
        raise OccasionMissingError(occasion_id)

    def change(raw: dict[str, Any]) -> dict[str, Any]:
        return {**raw, "occasions": [r for r in _rows(raw) if _id_of(r) != occasion_id]}

    return _edit(workspace, expected_revision, change)


def _rows(raw: Mapping[str, Any]) -> list[Any]:
    """The file's occasions; the seeded ones when it has no ``occasions`` key, as it reads."""
    if "occasions" not in raw:
        return [occasion.model_dump(mode="json") for occasion in SEEDED_OCCASIONS]
    rows = raw["occasions"]
    return list(rows) if isinstance(rows, list) else []


def _id_of(row: object) -> object:
    return row.get("id") if isinstance(row, Mapping) else None


def _edit(
    workspace: Workspace, expected_revision: str, change: _Change
) -> DocumentView[PinterestSettings]:
    def candidate(raw: dict[str, Any]) -> tuple[dict[str, Any], PinterestSettings]:
        written = change(raw or _seeded(workspace))
        return written, PINTEREST.validated(written)

    return edit_document(
        workspace, PINTEREST, expected_revision=expected_revision, candidate=candidate
    )


def _seeded(workspace: Workspace) -> dict[str, Any]:
    """What the first save starts from: every default written out, so the seller sees each
    setting and the twelve occasions in the file, with the design agent's T3 project,
    provider, model and options (technical design, *Configuration*)."""
    settings = workspace.settings_if_readable(skipping="copying the design agent to Pinterest")
    runs = None if settings is None else settings.custom_designs.design_runs
    agent = AgentSettings(
        t3_project=None if runs is None else runs.t3_project,
        provider=None if runs is None else runs.provider,
        model=None if runs is None else runs.model,
        options={} if runs is None else dict(runs.options),
    )
    return PinterestSettings(agent=agent).model_dump(mode="json")


def _refusals(changes: Mapping[str, object]) -> dict[str, str]:
    refused: dict[str, str] = {}
    for name, value in changes.items():
        if name == LOGO:
            if not isinstance(value, str) or not value.strip():
                refused[LOGO] = "give the logo's path in the workspace"
        elif name not in SECTIONS:
            refused[name] = "not a Pinterest setting"
        elif not isinstance(value, Mapping):
            refused[name] = f"give the {name} values to change"
    return refused


def occasion_from(occasion_id: str, body: Mapping[str, Any]) -> Occasion:
    """``body`` as the occasion with ``occasion_id``, refused field by field."""
    try:
        return Occasion.model_validate({**body, "id": occasion_id})
    except ValidationError as exc:
        raise InvalidDocumentEditError(field_errors_of(exc)) from exc


def shop_listings(workspace: Workspace) -> list[ListingText]:
    """Every listing an occasion can match, from the listing index; no Etsy call, as matching
    reads only ``listing.yaml``'s title, tags and section."""
    rows = list_listings(workspace, etsy_states=lambda _ids: {})
    return [
        ListingText(
            name=row.name,
            title=row.listing.etsy.title,
            tags=tuple(row.listing.etsy.tags),
            section=row.listing.etsy.section,
        )
        for row in rows
        if row.listing is not None
    ]


def shop_sections(listings: list[ListingText]) -> list[str]:
    """The sections the shop's listings file under, for This Year's chips and Suggest."""
    return sorted({listing.section for listing in listings if listing.section})
