from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from etsy_listings.core.ai.proposals import (
    ListingProposal as ListingProposal,
)
from etsy_listings.core.ai.proposals import (
    Resolution,
)
from etsy_listings.core.application.ai.events import (
    AiRunEvent,
    AiRunPhase,
)
from etsy_listings.core.application.ai.events import (
    WorkflowStep as WorkflowStep,
)
from etsy_listings.core.application.ai.readiness import (
    AiReadinessBlock as AiReadinessBlock,
)
from etsy_listings.core.application.backup_overview import BackupOverview, HistoryEntry
from etsy_listings.core.application.deploy.events import (
    ApplyRunPhase,
    PlanRunPhase,
    RunScope,
)
from etsy_listings.core.application.deploy.run_view import RunView
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.application.preparation.models import Action, Phase
from etsy_listings.core.application.preparation_views import PlacementState
from etsy_listings.core.application.receipts.panel import PanelMessage, PanelReply, PanelState
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.backup.destinations import CopyOutcome
from etsy_listings.core.batches import BatchRow
from etsy_listings.core.batches.staging import RowReview
from etsy_listings.core.config.custom_designs import (
    CustomDesignsSettings,
    DesignBudgetSettings,
)
from etsy_listings.core.config.custom_listing import ListingKind
from etsy_listings.core.config.defaults import EtsyListingDefaults, EtsyReturnPolicyDefaults
from etsy_listings.core.config.follow_ups import FollowUpsSettings
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_template import ListingTemplate
from etsy_listings.core.config.media import ListingTemplateMedia, MediaEntry, MediaKind
from etsy_listings.core.config.notifications import NotificationsSettings
from etsy_listings.core.config.settings import (
    AiProviderSettings,
    BackupIntervalHours,
    BackupSettings,
    RetentionSettings,
    TemplatePositionLimits,
)
from etsy_listings.core.engine.status import DeployChange, ListingGesture, ListingStatus
from etsy_listings.core.orders.events import Classification
from etsy_listings.core.orders.model import Status as OrderStatus
from etsy_listings.core.orders.presentation import Group
from etsy_listings.core.render.config import BoundingBox, Placement, Renderer, TemplateConfig
from etsy_listings.core.wire import WIRE
from etsy_listings.core.workspace.calibration import MaskEdit, Stroke


class ApiModel(BaseModel):
    """A wire model whose field docstrings are its OpenAPI field descriptions."""

    model_config = ConfigDict(use_attribute_docstrings=True, from_attributes=True)


def from_object[M: BaseModel](model: type[M], source: object, /, **computed: object) -> M:
    """A wire model of ``source``: each field ``source`` has an attribute for, with
    ``computed`` over them. Nested wire models are read from attributes too."""
    copied = {
        name: getattr(source, name)
        for name in model.model_fields
        if name not in computed and hasattr(source, name)
    }
    return model.model_validate(copied | computed, from_attributes=True)


TemplateKind = Literal["colour-matrix", "multiple", "single"]

DesignSource = Literal["bundled", "upload"]


class DesignSummary(ApiModel):
    """One entry in the calibrator's test-design library.

    ``bundled-grid``: the grid/ruler target, for spotting warp/displacement
    errors. ``bundled-on-light``/``bundled-on-dark``: deterministic
    ink-coloured targets, so a mis-resolved artwork is visually obvious in the
    calibrator, not just described in a diff. ``upload``: a PNG the user added,
    for judging a real ink weight on a real garment -- the question the grid
    cannot answer.
    """

    id: str
    label: str
    source: DesignSource


TemplateStatus = Literal["needs-calibration", "calibrated"]
"""Derived from the config on every read, never stored in ``template.yaml``."""


class TemplatePhoto(ApiModel):
    """One scene photo in a template's directory: which colour it is, and where
    it actually is.

    ``file`` is workspace-relative and forward-slashed, resolved through
    ``Workspace.scene_photo`` -- the same rule the renderer uses, including the
    trailing-segment fallback for a vendor pack delivered as
    ``{template}-{colour}.png``. The listings editor shows it under its preview
    so the user knows which file to go and edit.

    ``colour`` is ``None`` for a ``multiple``/``single`` template's fixed
    ``scene.png``: there is no per-colour name to derive one from.
    """

    colour: str | None
    file: str


class TemplateSummary(ApiModel):
    renderer: Literal["photo-warp", "marigold"] | None = None
    maps: MapReadinessResponse | None = None
    name: str
    kind: TemplateKind | None
    colours: list[str]
    photos: list[TemplatePhoto] = []
    has_config: bool
    status: TemplateStatus
    status_reason: str | None = None
    """Why it is not calibrated yet, in the words the rail shows ("no kind
    set", "1 box has no colour"); ``None`` when ``status`` is ``calibrated``."""
    width: int | None = None
    """The template photo's true pixel width, the space ``template.yaml``'s
    boxes are in, not the downscaled preview's; ``None`` with no photo yet."""
    height: int | None = None
    """The template photo's true pixel height, as ``width``."""
    labels: list[str] = []
    """The seller's words for finding this template; empty with no config yet."""


class AssignKindRequest(ApiModel):
    kind: TemplateKind


class SwatchResponse(ApiModel):
    """A colour-matrix colour's real garment shade, sampled off its own scene
    photo; nothing in the domain model stores one."""

    hex: str


class SceneCheckResponse(ApiModel):
    """Whether the Listing Images preview showed the wrong scene: one found
    under a pixel digest remembered from before a restart that no longer
    names the file's pixels. The digest is corrected either way."""

    changed: bool


class PositionedListingResponse(ApiModel):
    """A listing holding its own position for a template, which a
    recalibration may put outside the limits. ``placements`` lists the
    ``multiple`` placement IDs it positions; empty for one box."""

    listing: str
    placements: list[str]


class ColourMatrixPreviewRequest(ApiModel):
    """A colour-matrix template's preview body. All three preview shapes take
    ``labels``: an editor preview names the labels of its
    ``calibration_revision`` with them. None draws them."""

    model_config = ConfigDict(extra="forbid")
    kind: Literal["colour-matrix"] = "colour-matrix"
    colour: str
    bounding_box: BoundingBox
    renderer: Renderer
    labels: list[str] = []
    design: str = "bundled-grid"
    calibration_revision: str | None = None
    mask_edits: list[MaskEdit] = Field(default_factory=list, max_length=32)


class MultiplePreviewRequest(ApiModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["multiple"] = "multiple"
    colour_coverage: Literal["exact", "subset"] = "exact"
    placements: list[Placement]
    renderer: Renderer
    labels: list[str] = []
    design: str = "bundled-grid"
    calibration_revision: str | None = None
    mask_edits: list[MaskEdit] = Field(default_factory=list, max_length=32)


class SinglePreviewRequest(ApiModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["single"] = "single"
    colour: str | None = None
    bounding_box: BoundingBox
    renderer: Renderer
    labels: list[str] = []
    design: str = "bundled-grid"
    calibration_revision: str | None = None
    mask_edits: list[MaskEdit] = Field(default_factory=list, max_length=32)


PreviewRequest = ColourMatrixPreviewRequest | MultiplePreviewRequest | SinglePreviewRequest
"""The endpoint validates the body against the target template's kind, not by
its shape."""


IssueSeverity = Literal["block", "warn", "info"]
"""`listing_validation.Severity` on the wire. ``info`` is shown quietly and
counted nowhere: `IssueCounts` counts the two a seller has to act on."""
IssueTab = Literal["variants", "pricing", "images", "details", "customisation"]


class Issue(ApiModel):
    severity: IssueSeverity
    tab: IssueTab
    where: str
    message: str


class IssueCounts(ApiModel):
    block: int
    warn: int


class ListingSummary(ApiModel):
    name: str
    garment_profile: str
    design: str | None
    """The representative artwork's name, as
    `GET /api/files/designs/shop/{name}` takes it: the first non-null
    of ``default``, ``on-light``, ``on-dark``, never a colour's own design.
    ``None`` with no base file chosen."""
    colour_count: int
    status: ListingStatus
    issue_counts: IssueCounts
    etsy_listing_id: int | None = None
    printify_product_id: str | None = None
    gestures: list[ListingGesture] = []
    """Which buttons the listings table offers for this row, from the same
    facts as ``status``."""
    section: str | None = None
    """The shop section the listing files under, by name; ``None`` with none chosen."""
    kind: ListingKind = "stock"
    """``custom`` for a listing whose buyers send a photo (the Custom tag and Kind filter)."""
    deploy: DeployChange | None = None
    """What deploying every listing would do to this one on Etsy; ``None`` for nothing."""
    design_backdrop: Literal["light", "dark"] | None = None
    """The backdrop ``design`` reads against in a list: ``light`` behind a dark design;
    ``None`` with no readable design."""
    design_version: str | None = None
    """File-stat cache token for ``design``, so its thumbnail URL can be cached immutably."""


class ResolvedPrice(ApiModel):
    size: str
    amount: str
    """Formatted as `Money` prints itself, e.g. ``"249 NOK"``."""


def always_sent_list() -> Any:
    """An empty-list default the server always sends: ``default_factory`` keeps the mutable
    default off the class, and the explicit schema default stops OpenAPI, and so the generated
    client, marking the field optional."""
    return Field(default_factory=list, json_schema_extra={"default": []})


def always_sent_dict() -> Any:
    """:func:`always_sent_list` for a mapping."""
    return Field(default_factory=dict, json_schema_extra={"default": {}})


class EditorTabFields(ApiModel):
    """What the listing editor's tabs read, computed the same way for a
    listing and a listing template, whose editor mounts those tabs unchanged."""

    resolved_prices: list[ResolvedPrice] = always_sent_list()
    garment_materials: list[str] | None = None
    """Fibre materials from the selected garment profile, read-only: a
    listing never stores them."""
    garment_product_type: str | None = None
    garment_brand: str | None = None
    garment_model: str | None = None
    description_composed: str = ""


class PictureVersions(ApiModel):
    """Tokens for a gallery mockup's picture addresses; each changes with anything its picture
    shows, and with nothing else."""

    scene: str
    """The bare mockup's."""
    layered: str | None = None
    """The mockup's with its layers; ``None`` for an image without layers."""


class ListingDetail(EditorTabFields, Listing):
    """The full `Listing`, plus what the editor needs and nothing a listing
    itself would ever store: computed status, computed issues, and (only
    meaningful right after a PATCH) which fields a rejected candidate failed
    on."""

    name: str
    modified_at: datetime | None
    """UTC modification time of ``listing.yaml``; ``None`` for an unsaved
    draft."""
    status: ListingStatus
    issues: list[Issue]
    field_errors: dict[str, str] = always_sent_dict()
    """Set only when a PATCH's candidate failed validation: nothing was
    written, and every other field describes the listing as it was. Empty on
    every GET and every successful PATCH."""
    gestures: list[ListingGesture] = always_sent_list()
    """The lifecycle actions the editor's action row offers, by the listings
    table's rule; empty for the unsaved draft."""
    etsy_listing_id: int | None = None
    printify_product_id: str | None = None
    pricing_plan_name: str | None = None
    """The resolved plan's filename stem, for display."""
    description_composed: str = ""
    """The final `etsy.description` text, as `Workspace.compose_description`
    joins it: what the Details tab's preview renders. The lead alone when
    ``ref`` does not resolve; an issue says why."""
    design_content_hash: str | None = None
    """Hash of the selected design refs and bytes, for AI proposal
    staleness; an unreadable file hashes as a stable marker. ``None`` only with
    no design."""
    kind_locked: bool = False
    """The listing deployed as its ``kind``, so the editor's design switch may not
    change it (ADR-0064); always false for the unsaved draft."""
    kind_lock_reason: str | None = None
    """Why, in the seller's words, when ``kind_locked``."""
    media_version: str = ""
    """The gallery's version, which a PATCH of ``media`` names."""
    picture_versions: dict[str, PictureVersions] = always_sent_dict()
    """Each *saved* gallery mockup's, by entry id: what ``scene-preview``'s ``v`` carries."""


class GarmentProfileSummary(ApiModel):
    name: str
    sizes: list[str]
    materials: list[str] | None = None
    colors: dict[str, Literal["light", "dark"]]
    color_hex: dict[str, str] = {}
    """Each colour's dye as ``#rrggbb`` where the profile gives one; the editor samples the
    others from ``preview_template``'s photo."""
    preview_template: str | None = None
    """The ``colour-matrix`` template the Variants tab judges colours on;
    ``None`` when the garment profile names none."""


class PricingPlanSummary(ApiModel):
    name: str
    garment_profile: str
    compatible: bool
    """Whether this plan declares the exact garment profile asked for."""
    ref: str
    """Workspace-rooted, ready to PATCH into ``pricing_plan:`` unchanged."""
    prices: dict[str, str]
    """Size to price, formatted as `Money` prints itself, e.g. ``{"S": "349 NOK"}``."""


class ListingDesignSummary(ApiModel):
    name: str
    file: str
    """Workspace-relative path under ``designs/``, e.g.
    ``designs/take-a-hike.png``."""


class MediaFileSummary(ApiModel):
    """One file a listing can put in `media:` as a file ref: a
    shared one under ``common-media/``, or one of the listing's own. A bare
    file uploaded as-is, rather than a rendered mockup."""

    name: str
    """Its path under ``common-media/`` or the listing's own directory: what
    the picture endpoints take."""
    file: str
    """Workspace-relative, for display, e.g.
    ``listings/take-a-hike/close-up.mp4``."""
    ref: str
    """The ref to write into ``media:`` unchanged: a shared file's
    workspace-relative path, or ``./close-up.mp4`` for a listing's own."""
    kind: MediaKind


class CommonCopySummary(ApiModel):
    """One `common-copy/*.md` file, for the Description tab's body-source
    selector. ``ref`` is workspace-relative, exactly what `description.ref`
    stores."""

    ref: str
    title: str
    """The file's front-matter title."""
    summary: str | None = None
    """The file's front-matter summary, if it has one."""


class EtsySectionSummary(ApiModel):
    """One row for the Details tab's Section dropdown.

    Existing rows come from the unscoped `EtsyShopClient.shop_sections`;
    creating one returns the same shape through the signed-in client.
    """

    id: int
    title: str


class EtsySectionsResponse(ApiModel):
    """The section picker's rows and whether Etsy could supply them.

    ``available`` distinguishes a configured shop with no sections -- where
    the editor can create the first one -- from a workspace that must retain
    the plain-text fallback because its Etsy connection is unavailable.
    """

    available: bool
    sections: list[EtsySectionSummary]


class CreateEtsySectionRequest(ApiModel):
    """The title Etsy should give a newly created shop section."""

    title: str = Field(min_length=1)

    @field_validator("title", mode="before")
    @classmethod
    def strip_title(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class WorkspaceSummary(ApiModel):
    """Which workspace the UI is pointed at. One workspace is one shop, so the
    sidebar names it -- the difference between a test shop and the real one is
    worth seeing before an edit, not after an apply."""

    shop_name: str | None
    """``etsy.shop_name`` from ``shop.yaml``; ``None`` until ``setup`` reads
    it back from Etsy."""
    storage_id: str
    """Opaque identity of the workspace root, for browser storage keys: two
    roots never share one, even with the same shop name."""


class DraftListingRequest(ApiModel):
    """A candidate ``listing.yaml``, as the editor holds it before the listing
    exists.

    ``dict`` rather than ``Listing``, deliberately: an incomplete candidate is
    the *normal* case on this endpoint, and rejecting it at the FastAPI boundary
    would answer with a 422 the editor cannot render. The point is to describe
    it as it stands and report what is missing."""

    document: dict[str, Any] = Field(default_factory=dict)


class CreateListingRequest(ApiModel):
    """The whole document the editor built, written as edited -- not a
    handful of fields to build one from."""

    name: str
    document: dict[str, Any]


class RenameListingRequest(ApiModel):
    new_name: str


class TemplateRenameResponse(ApiModel):
    """A mockup template's rename. ``updated`` and ``unresolved`` are
    workspace-relative files: those now naming it, and those that could not be
    read or written and may still name the old one."""

    name: str
    updated: list[str]
    unresolved: list[str]


class PixelSize(ApiModel):
    width: int
    height: int


class ListingTemplateSummary(ApiModel):
    """One card on the Listing templates page."""

    name: str
    garment: str
    """The garment profile's blueprint as a seller names it
    (``Comfort Colors 1717``), or the profile's own name when it will not
    load."""
    colour_count: int
    pricing_plan_name: str | None
    """The plan ref's filename stem; ``None`` when the template prices its
    sizes itself."""
    media: list[ListingTemplateMedia]
    batch_count: int = 0
    """Batches made from this template, while their records last."""
    design_minimum: PixelSize | None = None
    """The smallest design the garment's print area takes; ``None`` when the
    garment profile will not load."""


class ListingTemplateSource(ApiModel):
    kind: Literal["listing", "listing-template"]
    name: str


class ListingTemplateAsset(ApiModel):
    """A file the draft will copy: the ``./`` ref the template will name it
    by, and the ref it has in its source -- which is where the *name it*
    page's thumbnail has to come from, since the copy does not exist yet."""

    ref: str
    source_ref: str


class ListingTemplateDetail(EditorTabFields, ListingTemplate):
    """A listing template as its pages read it, saved or not -- one shape for
    both, as `ListingDetail` is one shape for a listing and the unnamed draft.

    A draft (``GET /draft``: Save as listing template or Clone, written
    nowhere) has ``name`` ``""``, no ``modified_at``, and says
    where it came from in ``source`` and ``assets``."""

    name: str
    modified_at: datetime | None
    issues: list[Issue]
    garment: str | None = None
    pricing_plan_name: str | None = None
    source: ListingTemplateSource | None = None
    assets: list[ListingTemplateAsset] = always_sent_list()
    layered_images: int = 0
    """A draft's: how many of the listing's images have layers, which a template leaves out."""
    description_composed: str = ""
    """The body alone: a template has no lead, and each listing's own is
    placed above it."""


class ListingTemplateSaveResult(ApiModel):
    """What a create or ``PUT`` did. Refusing an incomplete document is
    a 200 with ``saved: false``, as a listing's malformed PATCH is, because the
    editor shows the issues and keeps going; nothing was written."""

    saved: bool
    issues: list[Issue]
    field_errors: dict[str, str] = {}
    template: ListingTemplateDetail | None = None


class CreateListingTemplateRequest(ApiModel):
    """Save as listing template (``from_listing``) or Clone
    (``from_template``) -- exactly one. There is no blank creation."""

    name: str
    from_listing: str | None = None
    from_template: str | None = None
    document: dict[str, Any] | None = None
    """The seller's edits made before naming it, as ``template.yaml`` would
    hold them; absent means the draft as the source gives it. Checked as a ``PUT`` is,
    and its ``./`` refs must be files the draft copies."""

    @model_validator(mode="after")
    def _exactly_one_source(self) -> CreateListingTemplateRequest:
        if (self.from_listing is None) == (self.from_template is None):
            raise ValueError("give exactly one of from_listing and from_template")
        return self


class StagingDetail(ApiModel):
    id: str
    listing_template: str
    label: str
    template_saved_at: datetime
    """When the frozen listing template was last saved."""
    expires_at: datetime
    rows: list[RowReview]
    ignored: list[str]
    """A ZIP's files that are not PNGs, by their path in it."""
    ai_blocked: AiReadinessBlock | None = None
    """Set only while a prompt, a ready provider or Etsy market access is
    missing, which refuses Create; nothing is said when AI can run."""
    batch: str | None = None
    """The batch an add appends to; ``None`` for a session starting a batch.
    An add's label is its batch's and cannot be edited here."""
    batch_label: str | None = None
    """That batch's current label."""


class StagingPatch(ApiModel):
    """Every staging edit, applied in order: label, names, removals."""

    label: str | None = None
    names: dict[str, str] = {}
    remove: list[str] = []


class LeadPicture(ApiModel):
    """A listing's first gallery image, carried on a batch row so a mobile hero fetches its
    mockup directly without waiting for a per-listing ``GET /api/listings/{name}`` round trip."""

    entry: MediaEntry
    """The first non-video entry of ``listing.media``."""
    versions: PictureVersions | None = None
    """Its scene/layered cache tokens when ``entry`` is a template mockup."""


class BatchRowDetail(BatchRow):
    """A batch row as the Batches page shows it: the stored row less its bookkeeping, and
    what the queue and the listing say about it now."""

    model_config = WIRE

    sha256: str = Field(exclude=True)
    base: str = Field(exclude=True)
    claimed: bool = Field(default=False, exclude=True)
    flags: Any = Field(default=None, exclude=True)
    setup: Any = Field(default=None, exclude=True)
    ai_steps: list[WorkflowStep] = Field(default_factory=list)  # type: ignore[assignment]  # -- the stored row keeps loose steps; the wire narrows them
    """The live run's nodes while running, else the last run's as it ended."""
    queue_position: int | None = None
    """1 for the next row to start, across every batch; ``None`` unless
    queued."""
    waiting_for_backup: bool = False
    """Held by a backup's pause: accepted and queued, starting once the backup
    step ends. Never stored."""
    proposal: Literal["ready", "stale", "resolved"] | None = None
    """The listing's cached proposal: sections waiting and current,
    waiting but out of date, or every section dealt with."""
    stale_reasons: list[str] = Field(default_factory=list)
    reviewable: bool = False
    """Whether Mark reviewed is offered: not on a queued, drafting, deleted
    or never-created row."""
    deployable: bool = False
    """Whether Deploy reviewed takes this row: reviewed, with changes its
    last apply did not deploy."""
    flagged: bool = False
    """The seller flagged one of its images, and that image hasn't changed since."""
    lead_picture: LeadPicture | None = None
    """The listing's first gallery image when open, or ``None`` if it has none."""
    design_backdrop: Literal["light", "dark"] | None = None
    """The backdrop ``design`` reads against in a batch card, available before the listings
    list loads."""
    design_version: str | None = None
    """File-stat cache token for ``design`` when open, so the batch view shares the listings
    table's immutable thumbnail URL."""


BatchStatus = Literal["staging", "drafting", "in_review", "complete", "stopped"]
"""A Batches page row's derived status: ``staging`` for a session not
confirmed yet, the rest `batches.standing`'s."""


class BatchDetail(ApiModel):
    id: str
    label: str
    listing_template: str
    created_at: datetime
    rows: list[BatchRowDetail]
    concurrency: int = 1
    """``batch_ai.concurrency``: how many rows draft at once."""
    status: BatchStatus = "drafting"
    pending_add: str | None = None
    """The staging session of the batch's unfinished add, which Add designs
    reopens."""


class SetupFact(ApiModel):
    label: str
    value: str


class SetupChoice(ApiModel):
    name: str
    about: str | None
    """The one fact worth checking about it: for prices, the lowest and the highest."""
    file: str | None
    """Its path in the workspace, ``null`` for what a listing has of its own."""
    facts: list[SetupFact]
    """What is in it, to tell it from another: a price for each size, say."""


class ReviewSetup(ApiModel):
    garment: SetupChoice
    description: SetupChoice
    pricing: SetupChoice


class ReviewSetupLine(SetupChoice):
    part: Literal["garment", "description", "pricing"]
    state: Literal["same", "open", "kept"]
    """``open`` while the listing has something else than its batch, ``kept`` once the seller
    said to keep that. A kept part that changes later is ``open`` again."""
    offer_batch: bool
    """Whether the batch's choice can be put on the listing: never a garment, nor prices while
    the garment is another."""


class ReviewBlocker(ApiModel):
    """Something that keeps the listing from Etsy."""

    part: Literal["title", "lead", "other"]
    """``title`` and ``lead`` are mended where the review shows them."""
    where: str
    message: str


class PrintSpot(ApiModel):
    """Where the artwork is on a mockup's photo, in per cent of the photo."""

    x: float
    """The centre, from the left."""
    y: float
    """The centre, from the top."""
    width: float


class ReviewImage(ApiModel):
    id: str
    """The gallery entry's id, or a file's ref."""
    entry: MediaEntry
    kind: Literal["photo", "video", "colour", "shared"]
    """``shared``: a file every listing of the batch got. ``colour``: one of the pictures that
    show the listing's colours."""
    label: str
    colour: str | None
    editable: bool
    """A mockup or a canvas, which the editor's image page opens."""
    print: PrintSpot | None
    """``None`` for a file, a canvas, a mockup that prints in several places, and a photo that
    can't be read."""


class ReviewFlag(ApiModel):
    image: str
    """The flagged image's ``id``."""
    changed: bool
    """The image was changed after it was flagged, so its flag holds nothing back."""


class ReviewListing(ApiModel):
    row: str
    """The batch row's id."""
    name: str
    title: str
    lead: str
    tags: list[str]
    reviewed: bool
    deployable: bool
    """As on a batch row: approved, with changes its last apply did not deploy."""
    on_etsy: bool
    """An apply has made its Etsy listing."""
    blocked: list[ReviewBlocker]
    """For a listing whose file can't be read, the reason; it then has no setup and no images."""
    setup: list[ReviewSetupLine]
    flags: list[ReviewFlag]
    """In the order they were put on."""
    images: list[ReviewImage]
    """The whole gallery in its order: the first that isn't a video is what buyers see first."""
    picture_versions: dict[str, PictureVersions]


class BatchReview(ApiModel):
    """Every listing of a batch the seller can check, in the batch's order."""

    id: str
    label: str
    listing_template: str
    drafting: int
    """Rows not in ``listings`` yet: queued or drafting, or their listing still being made."""
    setup: ReviewSetup
    """What the listing template chose when the batch was made, whatever it says now."""
    listings: list[ReviewListing]


class BatchPatch(ApiModel):
    """Rename the batch: its label only, never its identity."""

    label: str


class BatchSectionRequest(ApiModel):
    """One shop section, by name, for every listing the batch made; ``None`` for none."""

    section: str | None


class ReviewedRequest(ApiModel):
    reviewed: bool


class WordsRequest(ApiModel):
    """Only what is given is written."""

    title: str | None = None
    lead: str | None = None
    tags: list[str] | None = None


class SetupRequest(ApiModel):
    part: Literal["garment", "description", "pricing"]
    choice: Literal["batch", "listing", "ask"]
    """``batch`` writes the batch's into the listing, ``listing`` keeps the listing's own, and
    ``ask`` takes either back: after ``batch``, the listing's own is written again."""


class FlagRequest(ApiModel):
    image: str
    """A gallery image's ``id``."""
    flagged: bool


class BatchIndexEntry(ApiModel):
    """One row of the Batches page: a confirmed batch, or a staging
    session not confirmed yet, which reopens staging instead. An add's
    session is not a row; its batch names it in ``pending_add``."""

    kind: Literal["staging", "batch"]
    id: str
    label: str
    listing_template: str
    created_at: datetime
    status: BatchStatus
    designs: int
    """Rows: the staged designs, or the batch's rows."""
    listings: int = 0
    """Rows with a listing now: created and not deleted."""
    drafted: int = 0
    reviewed: int = 0
    undrafted: int = 0
    """Listings **Cancel batch** left for Resume."""
    failures: int = 0
    """*N need retry*: a count beside the progress, never a status."""
    expires_at: datetime | None = None
    """A staging session's: seven days after its last edit."""
    pending_add: str | None = None
    """A batch's unfinished add, which Add designs reopens."""


class ListingBatch(ApiModel):
    """The batch a listing was made by, for the editor's row above the head:
    Back to batch and Mark reviewed."""

    batch_id: str
    label: str
    row_id: str
    reviewed: bool
    reviewable: bool


class _CreateRunRequest(ApiModel):
    model_config = ConfigDict(extra="forbid")

    publish: bool = False
    """Publish new and still-draft listings on Etsy rather than leave drafts.
    Off unless asked; an apply must repeat what its reviewed plan chose."""


class ListingPlanRequest(_CreateRunRequest):
    kind: Literal["plan"]
    scope: Literal["listings"]
    listings: list[str] = Field(min_length=1)


class WorkspacePlanRequest(_CreateRunRequest):
    kind: Literal["plan"]
    scope: Literal["workspace"]


class BatchPlanRequest(_CreateRunRequest):
    """Plan the reviewed rows of one listing batch that have changes to
    deploy; the server resolves which."""

    kind: Literal["plan"]
    scope: Literal["batch"]
    batch_id: str


class ListingApplyRequest(_CreateRunRequest):
    kind: Literal["apply"]
    scope: Literal["listings"]
    listings: list[str] = Field(min_length=1)
    expect: dict[str, str]


class WorkspaceApplyRequest(_CreateRunRequest):
    kind: Literal["apply"]
    scope: Literal["workspace"]
    listings: list[str]
    expect: dict[str, str]
    reviewed_run_id: str


class BatchApplyRequest(_CreateRunRequest):
    kind: Literal["apply"]
    scope: Literal["batch"]
    batch_id: str
    listings: list[str]
    expect: dict[str, str]
    reviewed_run_id: str


CreateRunRequest = (
    ListingPlanRequest
    | WorkspacePlanRequest
    | BatchPlanRequest
    | ListingApplyRequest
    | WorkspaceApplyRequest
    | BatchApplyRequest
)


class _RunSummary(ApiModel):
    id: str
    scope: RunScope
    batch_id: str | None = None
    """The listing batch a ``batch``-scoped run deploys."""
    listings: list[str]
    seen: bool
    reviewed_run_id: str | None
    created_at: datetime
    publish: bool = False
    """Whether this run publishes new and still-draft listings."""
    waiting_for_backup: bool = False
    """Held by a backup's pause: accepted and queued, starting once the backup
    step ends. Never stored."""
    finished: bool = False
    """The run is in a terminal phase and will send no more events."""


class PlanRunSummary(_RunSummary):
    kind: Literal["plan"]
    phase: PlanRunPhase
    reviewed_run_id: None = None


class ApplyRunSummary(_RunSummary):
    kind: Literal["apply"]
    phase: ApplyRunPhase


RunSummary = Annotated[PlanRunSummary | ApplyRunSummary, Field(discriminator="kind")]


class PlanRunDetail(PlanRunSummary):
    view: RunView
    """What the deploy page shows of this run so far; its event stream sends what each
    later event changes, from ``view.version`` on."""


class ApplyRunDetail(ApplyRunSummary):
    view: RunView


RunDetail = Annotated[PlanRunDetail | ApplyRunDetail, Field(discriminator="kind")]


class SeoReadinessResponse(ApiModel):
    """Whether AI Mode can be enabled for one saved listing right now. The
    frontend leaves the control visible and disabled when ``ready`` is false;
    ``reason`` explains why to a developer or support reader."""

    ready: bool
    reason: str | None = None
    has_design: bool = False
    """Whether the run has an image to look at, whatever else fails: the selected design,
    or on a custom listing a sample proof or the style reference. AI Mode's *A sample or
    style reference* requirement shows it."""
    batch_pending: bool = False
    """A batch row owns this listing's AI: the editor follows the
    batch run instead of offering its own."""
    deploying: bool = False
    """A UI plan or apply holds this listing: the editor asks again
    until the deploy lets it go."""


class ProposalResolutionPatch(ApiModel):
    """``PATCH /api/listings/{name}/proposal/resolution``: the sections to
    record, on the proposal generated at ``generated_at`` -- a regeneration
    that landed meanwhile is a different proposal, and is a 412. ``pending``
    reopens a section."""

    generated_at: datetime
    title: Resolution | None = None
    tags: Resolution | None = None
    lead: Resolution | None = None


class CreateAiRunRequest(ApiModel):
    listing: str
    draft_brief: bool = False
    """Draft the brief first. Only honoured while the saved brief is empty;
    a run whose listing already has one skips the Brief node."""


class AiRunSummary(ApiModel):
    id: str
    listing: str
    draft_brief: bool
    origin: Literal["manual", "batch"]
    phase: AiRunPhase
    steps: list[WorkflowStep]
    created_at: datetime
    started_at: datetime | None
    """When the run began working: ``created_at``, or later when a backup's
    pause held it; ``None`` while it is held."""
    finished_at: datetime | None
    waiting_for_backup: bool = False
    """Held by a backup's pause: accepted and queued, starting once the backup
    step ends. Never stored."""


class AiRunDetail(AiRunSummary):
    events: list[AiRunEvent]


class CalibrationSaveRequest(ApiModel):
    """A single recoverable calibration transaction."""

    model_config = ConfigDict(extra="forbid")
    request_id: str = Field(min_length=1, max_length=256)
    config: TemplateConfig
    mask_edits: list[MaskEdit] = Field(default_factory=list, max_length=256)


class MapReadinessResponse(ApiModel):
    state: Literal["needs_preparation", "out_of_date", "ready", "not_required"]
    reason: str | None = None
    message: str | None = None
    content_digest: str | None = None
    can_render: bool


class PreparationJobResponse(ApiModel):
    config_revision: str
    id: str
    template: str
    kind: Literal["prepare", "rebuild", "coverage"]
    phase: Phase
    step: str
    elapsed: float
    placements_completed: int
    placements_total: int
    error: str | None
    last_event_sequence: int
    queue_position: int | None
    engine_version: str | None
    waiting_for_backup: bool = False
    """Held by a backup's pause: accepted and queued, starting once the backup
    step ends. Never stored."""


class PreparationResponse(ApiModel):
    template: str
    config_revision: str
    main_photo: str
    maps: MapReadinessResponse
    placements: list[PlacementState]
    active_job: PreparationJobResponse | None
    latest_job: PreparationJobResponse | None
    renderer_settings: dict[str, Any]
    prepared_engine: str | None


class PositionReadinessResponse(ApiModel):
    ready: bool
    preparing: bool


class CreatePreparationRequest(ApiModel):
    model_config = ConfigDict(extra="forbid")
    template: str
    config_revision: str
    request_id: str = Field(min_length=1, max_length=256)
    action: Action = "prepare"
    previous_job: str | None = None
    reset_masks_for_photo: bool = False


class MaskHistoryStroke(ApiModel):
    before: str
    operation: Stroke


class MaskHistoryResponse(ApiModel):
    checksum: str
    undo_count: int
    strokes: list[MaskHistoryStroke]


class MarigoldRuntimeResponse(ApiModel):
    available: bool
    problem: str | None
    engine_version: str | None
    required_engine: str
    installation_id: str | None
    update_available: bool
    max_num_inference_steps: int
    max_ensemble_size: int
    max_image_dimension: int


class PreparationResyncResponse(ApiModel):
    resync: Literal[True] = True


class CurrencyOption(ApiModel):
    code: str
    name: str


class ShopSettingsResponse(ApiModel):
    revision: str
    """sha256 of the file's exact bytes; the next PATCH must send it."""
    currency: str
    supported_currencies: list[CurrencyOption]
    """Etsy Payments' currencies, in the order the page offers them."""
    listing_defaults: EtsyListingDefaults
    preferred_print_provider: str | None


class ShopChanges(ApiModel):
    """Only the keys sent are changed; ``null`` removes an optional one.
    Values are loosely typed on purpose: the whole candidate document is
    validated by ``Defaults``, which names each refused field."""

    model_config = ConfigDict(extra="forbid")

    currency: str | None = None
    who_made: str | None = None
    when_made: str | None = None
    is_supply: bool | None = None
    production_partner: str | None = None
    shipping_profile: str | None = None
    return_policy: EtsyReturnPolicyDefaults | None = None
    renewal: str | None = None
    preferred_print_provider: str | None = None


class ProcessingTime(ApiModel):
    """In business days."""

    min_days: int
    max_days: int


class T3ProjectGap(ApiModel):
    key: str
    message: str
    fixable: bool
    """Set up can write it; otherwise the seller has to."""


class T3ProjectStatus(ApiModel):
    """What the design runs' T3 project, rooted at the workspace, still needs."""

    root: str
    project: str | None = None
    """``design_runs.t3_project`` when settings.yaml names one; otherwise ``root`` is the
    project."""
    title: str
    """The shop's name, the title Set up gives a new project."""
    ready: bool
    gaps: list[T3ProjectGap]


class KittlBalance(ApiModel):
    remaining: float
    """Monthly credits left."""
    expires: datetime | None = None
    """When they renew."""


class ProviderBalances(ApiModel):
    """The image providers as the newest design run saw them; ``seen_at`` is ``None`` before
    any run recorded them."""

    seen_at: datetime | None = None
    kittl: KittlBalance | None = None
    kie_credits: float | None = None
    kie_key_set: bool
    """Whether the workspace's ``.env`` (or the app's environment) has ``KIE_API_KEY``."""


class WorkspaceSettingsResponse(ApiModel):
    revision: str
    template_positions: TemplatePositionLimits
    """Current limits, including defaults."""
    concurrency: int
    weights: dict[str, float]
    """Relative weights, normalized only for display by the page."""
    default_weights: dict[str, int]
    providers: list[AiProviderSettings]
    step_limit_minutes: int
    run_limit_minutes: int
    """At least ``max(5, enabled providers x step_limit_minutes)``; the page
    computes that floor from ``providers`` as the seller edits."""
    backup: BackupSettings | None = None
    """The ``backup:`` block; ``None`` while backups are off."""
    custom_designs: CustomDesignsSettings
    follow_ups: FollowUpsSettings
    """The Follow-ups page's Messages tab: each message on or off, its text and the signature."""
    notifications: NotificationsSettings
    """Admin → Notifications: the pushes each kind sends, and the roll-up's time."""
    custom_processing: ProcessingTime
    """The made-to-order processing time custom listings deploy with. Fixed by the app, so the
    Custom designs panel shows it without editing it."""


class WorkspaceSettingsChanges(ApiModel):
    model_config = ConfigDict(extra="forbid")

    concurrency: int | float | None = None
    weights: dict[str, int | float] | None = None
    providers: list[dict[str, Any]] | None = None
    step_limit_minutes: int | float | None = None
    run_limit_minutes: int | float | None = None
    template_positions: dict[str, Any] | None = None
    """The whole limits section; only the leaves it changes are written."""
    backup_destinations: list[str] | None = None
    """Backup's Setup page: every destination, in order. A new one is
    created, inside a folder that must exist."""
    backup_interval_hours: int | None = None
    backup_retention: dict[str, Any] | None = None
    custom_designs: dict[str, Any] | None = None
    """Part of the section; only the leaves it changes are written."""
    follow_ups: dict[str, Any] | None = None
    """Part of the section; only the leaves it changes are written."""
    notifications: dict[str, Any] | None = None
    """Part of the section; only the leaves it changes are written."""


class TemplatePositionImpactRequest(ApiModel):
    limits: dict[str, Any]
    """Candidate limits, shaped as ``template_positions`` in settings.yaml."""


class ListingOutsideBody(ApiModel):
    listing: str
    positions: list[str]
    """Dotted ``template_positions`` keys the candidate limits would refuse."""


class TemplatePositionImpactResponse(ApiModel):
    """What saving the candidate limits would change; nothing is written."""

    outside: list[ListingOutsideBody]
    templates_needing_inference: list[str]
    """Marigold templates whose preparation evidence would need model inference
    to cover the wider limits."""


class BackupSetUpRequest(ApiModel):
    """The backup set-up form."""

    revision: str
    """``settings.yaml``'s revision from ``GET /api/admin/settings``."""
    repository: str
    destinations: list[str] = Field(default_factory=list)
    interval_hours: BackupIntervalHours = 12
    retention: RetentionSettings = Field(default_factory=RetentionSettings)
    password: str


class BackupConnected(ApiModel):
    """The backup set-up connected instead of creating one."""

    destination: str
    """The destination it was copied from."""
    snapshots: int
    notice: str | None = None
    """Set when its snapshots name several workspaces, so this workspace
    got a new workspace ID and starts its own retention."""


class BackupSetUpResponse(BackupOverview):
    """The status once set up, and what set-up connected, if anything."""

    connected: BackupConnected | None = None
    """Set when a destination already held a backup: set-up copied it to
    the backup storage folder and uses it, instead of creating one."""


class BackupNewRepositoryRequest(ApiModel):
    """Create a new repository while the configured one is missing."""

    revision: str
    """``settings.yaml``'s revision from ``GET /api/admin/settings``."""
    repository: str
    """The folder the seller confirmed: new or empty."""
    password: str | None = None
    """Only read when no password is stored."""


class BackupConnectRequest(ApiModel):
    """Connect an existing repository, such as a destination copy restored
    onto a new machine, by copying it to local disk first."""

    revision: str
    source: str
    """The repository to copy from; only read."""
    repository: str
    """The local folder to copy into: new or empty."""
    password: str | None = None
    """Only read when no password is stored."""


class BackupHistoryResponse(ApiModel):
    runs: list[HistoryEntry]
    """Newest first, failed runs included."""


class BackupSnapshot(ApiModel):
    id: str
    short_id: str
    time: datetime
    files: int | None = None
    size: int | None = None
    """Bytes the backup read."""
    restore_target: str
    """The restore dialog's suggested folder for it."""


class BackupSnapshotsResponse(ApiModel):
    workspace: str
    """The live workspace, which a restore refuses."""
    snapshots: list[BackupSnapshot]
    """Every snapshot restic lists, made by the app or by hand, newest first."""


class BackupRestoreRequest(ApiModel):
    snapshot: str
    """An id, its start, or ``latest``."""
    target: str
    """A new or empty folder, as a full path."""


class BackupRepairRequest(ApiModel):
    destination: str
    """As ``settings.yaml`` names it."""


class BackupRepairResponse(ApiModel):
    set_aside: str | None
    """``<destination>-set-aside-<date>``; ``None`` when nothing was moved."""
    moved: list[str]
    outcome: CopyOutcome
    """How the copy after it went."""
    message: str | None = None


class DesignRunLogRequest(ApiModel):
    text: str = Field(min_length=1)
    """One line for the run's timeline step."""


class DesignRunFinishRequest(ApiModel):
    """``etsy-listings design finish``: the turn's summary and what its job's end applies,
    or ``asking``, the question it stops to ask the seller."""

    summary: str | None = None
    spend: float | None = Field(default=None, ge=0)
    """US dollars the run spent; the run's ledger when absent."""
    photo_problem: str | None = None
    """photo-check only: the sentence the photo request quotes."""
    asking: str | None = None


class DesignSessionRequest(ApiModel):
    owner: str = Field(min_length=1)
    """The order's receipt, or the custom listing's name."""


class DesignSessionOpened(ApiModel):
    run: str


class DesignRunRequest(ApiModel):
    notes: str = ""
    """What the seller asked for, which the run's brief carries."""


class DesignRunQueued(ApiModel):
    run: str
    """The queued run, which starts as the order's next turn."""


class DesignPickRequest(ApiModel):
    version: str = Field(min_length=1)


class DesignReclassifyRequest(ApiModel):
    message: str = Field(min_length=1)
    """The buyer message's id, as the timeline and `design context` name it."""
    classification: Classification


class DesignOrderState(ApiModel):
    status: str
    current_version: str | None


class PickVersionRequest(ApiModel):
    version: str = Field(min_length=1)
    """The version the order page shows and the next proof uses."""


class ReclassifyRequest(ApiModel):
    classification: Classification
    """What the buyer's message really was; the order updates as if it had been classified so."""


class MessageKindRequest(ApiModel):
    kind: str = Field(min_length=1)
    """A message the app drafts, as the seller's choices name it, or ``own_words``."""


class ReadingRequest(ApiModel):
    value: str = Field(min_length=1)
    """Before shipping: approval, changes, question or note; after: happy, unhappy, question
    or unclear."""
    note: str = ""
    """Why, in a few words; for a custom order's changes, what the edit changes."""


class RecordedReading(ApiModel):
    vocabulary: Literal["custom", "follow_up", "sent"]
    value: str


class StartRunRequest(ApiModel):
    """The design editor's **Run design agent** (interactions, *Design editor*)."""

    job: Literal["edit", "generate"]
    """Edit the current version, or generate new ones."""
    notes: str = ""
    """What should change; the agent reads it from the run's brief."""
    budget: DesignBudgetSettings | None = None
    """This run's generations and spend; the shop's ``custom_designs.budget`` when absent."""
    models: list[str] | None = Field(default=None, min_length=1)
    """The listing's models the run may use; all of them when absent."""


class ExtensionVersion(ApiModel):
    version: str | None
    """The built extension's ``<commit>[-dirty]-<UTC stamp>``; ``None`` before any build."""
    simulator: bool = False
    """A buyer simulator: its own pages stand in for Etsy's."""


class StaleBuild(ApiModel):
    message: str
    expected: str
    """The build the app has: the extension reloads to it."""
    got: str | None
    """The build the request came from, or ``None`` without the header."""


class StaleExtension(ApiModel):
    """409 from an extension endpoint: the request came from another build."""

    detail: StaleBuild


class CapturedMessages(ApiModel):
    receipt: int
    """The order, from the conversation sidebar's ``#<receipt>`` link (spike 6)."""
    messages: list[CapturedMessage]
    conversation_id: int | None = None
    """The conversation's id in its ``/messages/<id>`` address, which a phone opens in the
    Sell on Etsy app."""
    history_complete: bool = False
    """The extension reached the order date or the beginning of the conversation."""


class AttachmentSaved(ApiModel):
    status: OrderStatus
    """The order's status after the photo was saved: ``photo_check`` when it replaced the
    photo of an order that needed a clearer one."""


class ExtensionAttachment(ApiModel):
    role: Literal["design", "mockup"]
    url: str
    """An app path: the extension fetches it from the app's address."""


class ExtensionOrder(ApiModel):
    """The extension panel's order (interactions, *Etsy extension*)."""

    receipt: int
    status: OrderStatus | None
    """``None`` for an order the app only follows up, which is no custom order."""
    label: str
    """The seller's status, as the order page shows it."""
    group: Group
    """The Custom orders page's group, which colours the reply box's status chip."""
    next: str
    """The Next card's title: what happens now."""
    order_url: str
    """The order page in the app, for *Change in app* and *Open order in app*."""
    state: PanelState
    message: PanelMessage | None
    """What *Insert* fills: the template filled for this order."""
    attachments: list[ExtensionAttachment]
    """The design and its proof mockup, for a proof; empty otherwise."""
    reply: PanelReply | None
    """The buyer's latest message, as the app read it."""


class ShipByMoved(ApiModel):
    to: int
    """The new ship-by date in epoch seconds, as the dialog's options carry it."""


class ExtensionShipBy(ApiModel):
    """What Etsy's *Update ship by date* dialog is filled with."""

    to: int
    note: str | None
    """``None`` leaves Etsy's own note: the message is off in the app."""


class NeedsYouOrder(ApiModel):
    """An order waiting on the seller, for the extension popup's *Waiting on you* list."""

    receipt: int
    buyer_first_name: str | None
    label: str
    """The seller's status, as the Custom orders page shows it."""
    message: PanelKind | None = None
    """A follow-up due: the popup opens the order with it handed off."""


class OutboxSend(ApiModel):
    """A message the seller approved, for the extension to send on Etsy."""

    receipt: int
    kind: PanelKind
    text: str
    """Exactly what to send; empty only with a ship-by date whose note is off."""
    conversation_id: int | None
    """The buyer's conversation; ``None`` when the extension hasn't read one yet, so it starts
    one from the order's *Message buyer*."""
    ship_by_to: int | None
    """With ``ship-by-extended``: the new date in epoch seconds, as Etsy's dialog writes it."""
    attachments: list[ExtensionAttachment]
    """A proof's images, attached before the words."""
    since: int
    """Epoch seconds: when these words were first approved. A seller message with them from
    then on, with no failure shown on it, is this one already sent: a retry reads the
    conversation before it presses Send."""


class OutboxClaim(ApiModel):
    """A message the extension may now send, once."""

    send: OutboxSend
    claim: str
    """What the report on it repeats."""


class SendWatch(ApiModel):
    """The conversations to check this minute, for sends the extension couldn't see, and the
    messages the seller approved for it to send."""

    conversations: list[int]
    new_conversation: bool
    """A watched order has no conversation known yet: check the inbox's newest threads."""
    outbox: list[OutboxSend] = []


class OutboxSent(ApiModel):
    """The approved message as the extension read it back from the conversation; no message
    for a ship-by date Etsy took."""

    claim: str
    message_id: str | None = Field(default=None, min_length=1)
    text: str = ""
    at: datetime | None = None
    """When Etsy shows it sent."""


class OutboxFailed(ApiModel):
    claim: str
    error: str = Field(min_length=1)
    """What went wrong, in Etsy's words where the page had some."""
    maybe_sent: bool = False
    """It pressed Send but read nothing back: Etsy may have taken it."""


class ExtensionNeedsYou(ApiModel):
    orders: list[NeedsYouOrder]
    """The Custom orders page's *Needs you* group, in its order: newest first; then the
    follow-ups to send and the replies that need the seller, oldest first."""
