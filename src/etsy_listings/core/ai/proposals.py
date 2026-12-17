from __future__ import annotations

import sqlite3
from collections import Counter
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from etsy_listings.core.ai.models import RationaleField, RationaleIntent, SeoProposal, WarningKind
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.workspace import Workspace

SCHEMA = 1


class SeoRationaleEntry(BaseModel):
    """One of the proposal's seven priority-phrase rationales."""

    phrase: str
    intent: RationaleIntent
    reason: str
    used_in: list[RationaleField]


class SeoWarningEntry(BaseModel):
    """One disclosure attached to a proposal: a general note or a trademark warning."""

    message: str
    kind: WarningKind = "general"


class SeoProposalSnapshot(BaseModel):
    """The generation inputs, frozen before the provider starts: the
    request's fields but the image, plus the design's name and content hash."""

    brief: str
    product_type: str
    etsy_category: str
    materials: list[str]
    colors: list[str]
    garment_brand: str
    garment_model: str
    garment_profile: str
    design: dict[str, str | None]
    design_content_hash: str | None


class ProposalChoices(BaseModel):
    """The validated proposal the seller chooses from."""

    titles: list[str]
    tags: list[str]
    description_leads: list[str]
    rationale: list[SeoRationaleEntry]
    warnings: list[SeoWarningEntry]
    observed_text: str

    @classmethod
    def of(cls, proposal: SeoProposal) -> ProposalChoices:
        return cls(
            titles=list(proposal.titles),
            tags=list(proposal.tags),
            description_leads=list(proposal.description_leads),
            rationale=[
                SeoRationaleEntry(
                    phrase=entry.phrase,
                    intent=entry.intent,
                    reason=entry.reason,
                    used_in=list(entry.used_in),
                )
                for entry in proposal.rationale
            ],
            warnings=[
                SeoWarningEntry(message=warning.message, kind=warning.kind)
                for warning in proposal.warnings
            ],
            observed_text=proposal.observed_text,
        )


Resolution = Literal["pending", "accepted", "dismissed"]
ProposalOrigin = Literal["manual", "batch"]


class ProposalResolution(BaseModel):
    """Each section's state: an accepted or dismissed section stays resolved after a reload."""

    title: Resolution = "pending"
    tags: Resolution = "pending"
    lead: Resolution = "pending"


class ProposalRecord(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    schema_version: int = Field(SCHEMA, alias="schema")
    listing: str
    """The listing that wrote it. On a case-insensitive filesystem another
    spelling of the name opens the same file; this is what tells them apart."""
    proposal: ProposalChoices
    snapshot: SeoProposalSnapshot
    generated_at: datetime
    origin: ProposalOrigin
    resolution: ProposalResolution = Field(default_factory=ProposalResolution)


class ProposalReplacedError(Exception): ...


def _parse_record(raw: str, listing: str) -> ProposalRecord | None:
    try:
        record = ProposalRecord.model_validate_json(raw)
    except (ValidationError, ValueError):
        return None
    if record.schema_version != SCHEMA or record.listing != listing:
        return None
    return record


def _read_proposal(conn: sqlite3.Connection, listing: str) -> ProposalRecord | None:
    row = conn.execute(
        "SELECT payload_json FROM proposals WHERE listing_name = ?",
        (listing,),
    ).fetchone()
    return None if row is None else _parse_record(str(row[0]), listing)


def _upsert_proposal(conn: sqlite3.Connection, record: ProposalRecord) -> None:
    conn.execute(
        "INSERT INTO proposals (listing_name, updated_at, payload_json) VALUES (?, ?, ?) "
        "ON CONFLICT(listing_name) DO UPDATE SET "
        "updated_at = excluded.updated_at, payload_json = excluded.payload_json",
        (
            record.listing,
            datetime.now(UTC).isoformat(),
            record.model_dump_json(by_alias=True),
        ),
    )


class ProposalStore:
    """The one reader and writer of proposal records in ``state.db`` (ADR-0076, P5). Every
    mutation runs under the process-wide listing lock and a ``BEGIN IMMEDIATE`` transaction."""

    def __init__(self, workspace: Workspace) -> None:
        self._workspace = workspace
        self._db = state_db(workspace)
        self._lock = ListingDocuments(workspace).lock

    def load(self, listing: str) -> ProposalRecord | None:
        """``listing``'s proposal, or ``None`` for none, an unreadable one, or
        one another spelling of the name wrote."""
        with self._db.read() as conn:
            return _read_proposal(conn, listing)

    def put(
        self,
        listing: str,
        choices: ProposalChoices,
        snapshot: SeoProposalSnapshot,
        *,
        generated_at: datetime,
        origin: ProposalOrigin,
    ) -> ProposalRecord:
        record = ProposalRecord(
            listing=listing,
            proposal=choices,
            snapshot=snapshot,
            generated_at=generated_at,
            origin=origin,
        )
        with self._lock(listing), self._db.write() as conn:
            _upsert_proposal(conn, record)
        return record

    def resolve(
        self,
        listing: str,
        *,
        generated_at: datetime,
        title: Resolution | None = None,
        tags: Resolution | None = None,
        lead: Resolution | None = None,
    ) -> ProposalRecord | None:
        """Record sections as resolved (or reopened) on the proposal
        generated at ``generated_at``. ``None`` when there is no proposal;
        :class:`ProposalReplacedError` when it is no longer that one."""
        with self._lock(listing), self._db.write() as conn:
            record = _read_proposal(conn, listing)
            if record is None:
                return None
            if record.generated_at != generated_at:
                raise ProposalReplacedError(listing)
            changed = {
                key: value
                for key, value in (("title", title), ("tags", tags), ("lead", lead))
                if value is not None
            }
            resolution = record.resolution.model_copy(update=changed)
            record = record.model_copy(update={"resolution": resolution})
            _upsert_proposal(conn, record)
            return record

    def move(self, old: str, new: str) -> None:
        if old == new:
            return
        with self._lock(old, new), self._db.write() as conn:
            record = _read_proposal(conn, old)
            conn.execute("DELETE FROM proposals WHERE listing_name = ?", (new,))
            if record is None:
                return
            conn.execute("DELETE FROM proposals WHERE listing_name = ?", (old,))
            _upsert_proposal(conn, record.model_copy(update={"listing": new}))

    def remove(self, listing: str) -> None:
        with self._lock(listing), self._db.write() as conn:
            conn.execute("DELETE FROM proposals WHERE listing_name = ?", (listing,))


class ProposalStaleness(BaseModel):
    model_config = ConfigDict(use_attribute_docstrings=True)

    is_stale: bool
    reasons: list[str]
    """One per input that moved, in a fixed order, each finishing the
    drawer heading's *Out of date: {reason}. Still usable*."""


class ListingProposal(BaseModel):
    """A listing's kept proposal, with ``stale`` computed on every read."""

    proposal: ProposalChoices
    snapshot: SeoProposalSnapshot
    generated_at: datetime
    origin: ProposalOrigin
    resolution: ProposalResolution
    stale: ProposalStaleness


def _same_multiset(frozen: Sequence[str], now: Sequence[str]) -> bool:
    return Counter(frozen) == Counter(now)


def proposal_staleness(frozen: SeoProposalSnapshot, now: SeoProposalSnapshot) -> ProposalStaleness:
    """Which generation inputs changed between ``frozen`` and ``now``. A new
    garment profile or design is one reason, not the fields it brings."""
    reasons: list[str] = []
    if frozen.brief != now.brief:
        reasons.append("brief edited since")
    if frozen.etsy_category != now.etsy_category:
        reasons.append("shop section changed since")
    if not _same_multiset(frozen.colors, now.colors):
        reasons.append("colours changed since")
    if frozen.garment_profile != now.garment_profile:
        reasons.append("garment profile changed since")
    else:
        reasons += _profile_edits(frozen, now)
    if frozen.design != now.design:
        reasons.append("design changed since")
    elif frozen.design_content_hash != now.design_content_hash:
        reasons.append("design file edited since")
    return ProposalStaleness(is_stale=bool(reasons), reasons=reasons)


def _profile_edits(frozen: SeoProposalSnapshot, now: SeoProposalSnapshot) -> list[str]:
    reasons: list[str] = []
    if not _same_multiset(frozen.materials, now.materials):
        reasons.append("materials changed since")
    if frozen.product_type != now.product_type:
        reasons.append("product type changed since")
    if frozen.garment_brand != now.garment_brand:
        reasons.append("garment brand changed since")
    if frozen.garment_model != now.garment_model:
        reasons.append("garment model changed since")
    return reasons
