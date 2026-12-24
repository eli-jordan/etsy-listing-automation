from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Literal

import yaml

from etsy_listings.core.application.batch_workflow import deployable, read_batch, reviewable_row
from etsy_listings.core.application.dependencies import EtsyStates
from etsy_listings.core.application.listing_reads import (
    ListingView,
    PricedSize,
    image_versions,
    pricing_summary,
    read_listing,
)
from etsy_listings.core.application.picture_versions import PictureVersions
from etsy_listings.core.batches import (
    Batch,
    BatchRow,
    BatchStore,
    SetupPart,
    drafting,
    has_listing,
    reviewable,
)
from etsy_listings.core.batches.reviewing import (
    SETUP_PARTS,
    FlaggedImage,
    ImageKind,
    description_name,
    flagged_images,
    image_kinds,
    price_range,
    pricing_name,
    setup_values,
    words,
)
from etsy_listings.core.config.listing import MAX_TITLE_LENGTH, Listing
from etsy_listings.core.config.listing_template import ListingTemplate
from etsy_listings.core.config.listing_validation import Issue, check_copy_is_concrete
from etsy_listings.core.config.media import CanvasMediaEntry, MediaEntry, TemplateMediaEntry
from etsy_listings.core.config.template_positions import TemplatePositions, layer_boxes
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.layers.context import scene_size
from etsy_listings.core.layers.images import digest
from etsy_listings.core.render.config import AnyTemplate, SingleTemplate, scene_boxes
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.workspace import Workspace


@dataclass(frozen=True)
class Choice:
    name: str
    about: str | None = None


@dataclass(frozen=True)
class SetupLine:
    """One setup part of a listing beside the batch's. A part is ``open`` while they differ."""

    part: SetupPart
    name: str
    about: str | None
    state: Literal["same", "open"]
    offer_batch: bool


@dataclass(frozen=True)
class Blocker:
    part: Literal["title", "lead", "other"]
    where: str
    message: str


@dataclass(frozen=True)
class Print:
    """Where the artwork is: the centre and width of its box, in per cent of the photo."""

    x: float
    y: float
    width: float


@dataclass(frozen=True)
class ReviewImage:
    id: str
    """The gallery entry's, or a file's ref."""
    entry: MediaEntry
    kind: ImageKind
    label: str
    editable: bool = False
    colour: str | None = None
    print: Print | None = None


@dataclass(frozen=True)
class ReviewListing:
    row: str
    name: str
    title: str
    lead: str
    tags: list[str]
    reviewed: bool
    deployable: bool
    on_etsy: bool
    blocked: list[Blocker]
    setup: list[SetupLine]
    flags: list[FlaggedImage]
    images: list[ReviewImage]
    picture_versions: dict[str, PictureVersions]

    def scenes_state(self) -> str:
        """Another one whenever a mockup's scene would be drawn differently. Its layers don't
        count: they are drawn over the scene."""
        return digest({entry: shown.scene for entry, shown in self.picture_versions.items()})


@dataclass(frozen=True)
class BatchReview:
    id: str
    label: str
    listing_template: str
    drafting: int
    setup: dict[SetupPart, Choice]
    listings: list[ReviewListing]


_MISSING_WORDS: dict[Issue, Literal["title", "lead"]] = {
    check_copy_is_concrete(title="", lead="-")[0]: "title",
    check_copy_is_concrete(title="-", lead="")[0]: "lead",
}

_UNREADABLE = (UserFacingError, ValueError, OSError, yaml.YAMLError)
"""What one listing's files raise when they are gone, malformed or refused."""


def review_batch(
    workspace: Workspace, batches: BatchStore, batch_id: str, *, etsy_states: EtsyStates
) -> BatchReview:
    batch = read_batch(workspace, batches, batch_id)
    reading = _Reading(workspace, batch, etsy_states)
    return BatchReview(
        id=batch.id,
        label=batch.label,
        listing_template=batch.listing_template,
        drafting=sum(map(drafting, batch.rows)),
        setup=reading.setup,
        listings=[reading.listing(row) for row in batch.rows if reviewable(row)],
    )


def review_row(
    workspace: Workspace,
    batches: BatchStore,
    batch_id: str,
    row_id: str,
    *,
    etsy_states: EtsyStates,
) -> ReviewListing:
    batch = read_batch(workspace, batches, batch_id)
    return _Reading(workspace, batch, etsy_states).listing(reviewable_row(batch, row_id))


def is_flagged(workspace: Workspace, facts: WorkspaceFacts, row: BatchRow) -> bool:
    """Whether a flag holds the row's listing back."""
    if not row.flags or not has_listing(row):
        return False
    try:
        listing = workspace.load_listing(row.name)
        flags = _flags(workspace, facts, row, listing)
    except _UNREADABLE:
        return False
    return any(not flag.changed for flag in flags)


def _flags(
    workspace: Workspace, facts: WorkspaceFacts, row: BatchRow, listing: Listing
) -> list[FlaggedImage]:
    if not row.flags:
        return []
    images = {flag.image for flag in row.flags}
    return flagged_images(row.flags, image_versions(workspace, facts, listing, row.name, images))


class _Reading:
    """One batch being read: what its listings share is read once."""

    def __init__(self, workspace: Workspace, batch: Batch, etsy_states: EtsyStates) -> None:
        self._workspace = workspace
        self._batch = batch
        self._etsy_states = etsy_states
        self._facts = WorkspaceFacts.gather(workspace)
        self._template = ListingTemplate.model_validate(batch.template)
        self._shared = {entry for entry in self._template.media if isinstance(entry, str)}
        self._matrices = {n for n, t in self._facts.templates.items() if t.kind == "colour-matrix"}
        self._photo_sizes: dict[tuple[str, str | None], tuple[int, int] | None] = {}
        self.setup = self._choices(
            self._template,
            pricing_summary(workspace, self._facts, self._template, resolve=self._frozen_file)[1],
        )

    def _frozen_file(self, ref: str) -> Path:
        frozen = self._workspace.batch_template_dir(self._batch.id)
        return self._workspace.resolve_frozen_template_ref(ref, frozen_dir=frozen)

    def _choices(
        self, source: Listing | ListingTemplate, prices: list[PricedSize]
    ) -> dict[SetupPart, Choice]:
        profile = self._facts.garment_profile(source.garment_profile)
        return {
            "garment": Choice(
                source.garment_profile if profile is None else str(profile.blueprint)
            ),
            "description": Choice(description_name(source.etsy.description)),
            "pricing": Choice(
                pricing_name(source), price_range(source, [priced.amount for priced in prices])
            ),
        }

    def _setup(self, view: ListingView) -> list[SetupLine]:
        listing = view.listing
        choices = self._choices(listing, view.resolved_prices)
        changed = {
            part: setup_values(listing, part) != setup_values(self._template, part)
            for part in SETUP_PARTS
        }
        if changed["garment"] and choices["garment"] == self.setup["garment"]:
            choices["garment"] = Choice(listing.garment_profile)
        # A price plan is for one garment, so the batch's says nothing about another's sizes.
        offered = {"garment": False, "description": True, "pricing": not changed["garment"]}
        return [
            SetupLine(
                part=part,
                name=choices[part].name,
                about=choices[part].about,
                state="open" if changed[part] else "same",
                offer_batch=offered[part],
            )
            for part in SETUP_PARTS
        ]

    def listing(self, row: BatchRow) -> ReviewListing:
        try:
            view = read_listing(
                self._workspace, row.name, etsy_states=self._etsy_states, facts=self._facts
            )
            return self._readable(row, view)
        except _UNREADABLE as exc:
            return self._unreadable(row, str(exc))

    def _readable(self, row: BatchRow, view: ListingView) -> ReviewListing:
        etsy = view.listing.etsy
        return ReviewListing(
            row=row.id,
            name=row.name,
            title=etsy.title,
            lead=etsy.description.lead,
            tags=etsy.tags,
            reviewed=row.reviewed,
            deployable=deployable(self._workspace, row),
            on_etsy=view.etsy_listing_id is not None,
            blocked=[
                Blocker(_MISSING_WORDS.get(issue, "other"), issue.where, issue.message)
                for issue in view.issues
                if issue.severity == "block"
            ],
            setup=self._setup(view),
            flags=_flags(self._workspace, self._facts, row, view.listing),
            images=self._images(view.listing),
            picture_versions=view.pictures,
        )

    def _unreadable(self, row: BatchRow, message: str) -> ReviewListing:
        """With the words as the file has them, so a title over Etsy's limit can still be mended."""
        try:
            etsy = ListingDocuments(self._workspace).read(row.name).get("etsy")
        except _UNREADABLE:
            etsy = None
        etsy = etsy if isinstance(etsy, dict) else {}
        description, tags = etsy.get("description"), etsy.get("tags")
        title = str(etsy.get("title") or "")
        lead = description.get("lead") if isinstance(description, dict) else None
        part: Literal["title", "other"] = "title" if len(title) > MAX_TITLE_LENGTH else "other"
        return ReviewListing(
            row=row.id,
            name=row.name,
            title=title,
            lead=str(lead or ""),
            tags=[str(tag) for tag in tags] if isinstance(tags, list) else [],
            reviewed=row.reviewed,
            deployable=False,
            on_etsy=False,
            blocked=[Blocker(part, layout.LISTING_FILE, message)],
            setup=[],
            flags=[],
            images=[],
            picture_versions={},
        )

    def _images(self, listing: Listing) -> list[ReviewImage]:
        kinds = image_kinds(listing, shared=self._shared, matrices=self._matrices)
        return [
            self._image(entry, kind, listing.template_positions)
            for entry, kind in zip(listing.media, kinds, strict=True)
        ]

    def _image(
        self, entry: MediaEntry, kind: ImageKind, positions: TemplatePositions | None
    ) -> ReviewImage:
        if isinstance(entry, str):
            return ReviewImage(entry, entry, kind, words(PurePosixPath(entry).stem))
        if isinstance(entry, CanvasMediaEntry):
            return ReviewImage(entry.id, entry, kind, words(entry.id), editable=True)
        info = self._facts.templates.get(entry.template)
        config = None if info is None else info.config
        colour = config.colour if isinstance(config, SingleTemplate) else entry.colour
        return ReviewImage(
            id=entry.id,
            entry=entry,
            kind=kind,
            label=words(entry.template),
            editable=True,
            colour=None if colour is None else words(colour),
            print=None if config is None else self._print(entry, config, positions),
        )

    def _print(
        self, entry: TemplateMediaEntry, config: AnyTemplate, positions: TemplatePositions | None
    ) -> Print | None:
        boxes = scene_boxes(config, layer_boxes(positions, entry.template))
        photo = self._photo_size(entry) if len(boxes) == 1 else None
        if photo is None:
            return None
        across, down = photo
        (box,) = boxes
        left, right = (pick(corner.x for corner in box) for pick in (min, max))
        top, bottom = (pick(corner.y for corner in box) for pick in (min, max))
        return Print(
            x=round((left + right) / 2 / across * 100, 2),
            y=round((top + bottom) / 2 / down * 100, 2),
            width=round((right - left) / across * 100, 2),
        )

    def _photo_size(self, entry: TemplateMediaEntry) -> tuple[int, int] | None:
        photo = entry.template, entry.colour
        if photo not in self._photo_sizes:
            self._photo_sizes[photo] = scene_size(self._workspace, entry)
        return self._photo_sizes[photo]
