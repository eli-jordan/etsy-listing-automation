from __future__ import annotations

import hashlib
import time
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Any, Protocol

from pydantic import ValidationError

from etsy_listings.core import telemetry
from etsy_listings.core.application.dependencies import EtsyStates
from etsy_listings.core.application.design_backdrops import Backdrop, design_backdrop
from etsy_listings.core.application.picture_versions import (
    PictureInputs,
    PictureVersions,
    picture_versions,
)
from etsy_listings.core.application.refusals import ListingMissingError, field_errors_of
from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.config.artwork import Resolved, representative, resolve
from etsy_listings.core.config.custom_listing import ListingKind
from etsy_listings.core.config.errors import ConfigLoadError
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.config.listing import Listing
from etsy_listings.core.config.listing_validation import (
    CheckInputs,
    Issue,
    SampleFacts,
    check_listing,
    check_listing_yaml_present,
)
from etsy_listings.core.config.media import MediaEntry, SampleChoice, TemplateMediaEntry, media_kind
from etsy_listings.core.config.money import Money
from etsy_listings.core.config.pricing_plan import PricingPlan
from etsy_listings.core.config.settings import SettingsProblem
from etsy_listings.core.config.template_positions import TemplatePositions, layer_boxes
from etsy_listings.core.engine.lifecycle import deployed_kind
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.status import (
    ListingGesture,
    ListingStatus,
    RemoteState,
    is_live_etsy_state,
    listing_gestures,
    listing_status_with_lock,
    remote_ids_from,
)
from etsy_listings.core.layers.images import LayeredImages
from etsy_listings.core.orders.samples import printed_proof, proof_file, sample_facts
from etsy_listings.core.render.config import LayerBoxes
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.facts import WorkspaceFacts
from etsy_listings.core.workspace.file_version import TreeVersion, file_version, tree_version
from etsy_listings.core.workspace.listing_documents import ListingDocuments
from etsy_listings.core.workspace.workspace import DescriptionResolution, InvalidRefError, Workspace


@dataclass(frozen=True)
class PricedSize:
    size: str
    amount: Money


class Priced(Protocol):
    garment_profile: str
    colors: list[str]
    pricing_plan: str | None

    @property
    def prices(self) -> Mapping[str, Money]: ...

    def resolved_price(
        self, color: str, size: str, *, pricing_plan: PricingPlan | None = None
    ) -> Money: ...


@dataclass(frozen=True)
class ListingView:
    name: str
    listing: Listing
    status: ListingStatus
    issues: list[Issue]
    gestures: tuple[ListingGesture, ...]
    description_composed: str
    design_content_hash: str | None
    pricing_plan_name: str | None
    resolved_prices: list[PricedSize]
    garment_profile: GarmentProfile | None
    modified_at: datetime | None = None
    etsy_listing_id: int | None = None
    printify_product_id: str | None = None
    field_errors: dict[str, str] = field(default_factory=dict)
    kind_lock: str | None = None
    """Why ``kind`` can no longer change, once the listing deployed as that kind."""
    pictures: dict[str, PictureVersions] = field(default_factory=dict)
    """Each gallery mockup's, by entry id; none for the unnamed draft, which saved no picture."""


@dataclass(frozen=True)
class LeadPicture:
    """A listing's first gallery image and its cache tokens when it is a template mockup."""

    entry: MediaEntry
    versions: PictureVersions | None = None


@dataclass(frozen=True)
class ListingRow:
    name: str
    listing: Listing | None
    status: ListingStatus
    issues: list[Issue]
    gestures: tuple[ListingGesture, ...]
    etsy_listing_id: int | None
    printify_product_id: str | None
    design_backdrop: Backdrop | None = None
    design_version: str | None = None


_KIND_LOCKS: dict[ListingKind, str] = {
    "stock": "Deployed with one design file, so it stays one: its Etsy listing belongs to its "
    "Printify product. Make a new listing to design per order.",
    "custom": "Deployed as designed per order, so it stays that way: its Etsy listing has no "
    "Printify product behind it. Make a new listing for one design file.",
}


def _kind_lock_from(lock: Lockfile | None, kind: ListingKind) -> str | None:
    deployed = deployed_kind(lock) if lock is not None else None
    return _KIND_LOCKS[kind] if deployed == kind else None


def kind_lock(workspace: Workspace, name: str, kind: ListingKind) -> str | None:
    """Why the editor may not switch ``kind`` away from the kind the listing deployed as;
    ``None`` before a deploy, or when ``kind`` has already moved off it, so the way back
    stays open."""
    return _kind_lock_from(Lockfile.read(workspace.lock_file(name)), kind)


def read_listing(workspace: Workspace, name: str, *, etsy_states: EtsyStates) -> ListingView:
    if not ListingDocuments(workspace).exists(name):
        raise ListingMissingError(name)
    listing = workspace.load_listing(name)
    lock = Lockfile.read(workspace.lock_file(name))
    etsy_listing_id, printify_product_id = remote_ids_from(lock)
    etsy_state = _etsy_state(etsy_states, etsy_listing_id)
    published = is_live_etsy_state(etsy_state)
    view = _describe(
        workspace,
        WorkspaceFacts.gather(workspace),
        listing,
        _ListingContext(
            name=name,
            listing_dir=workspace.listing_dir(name),
            published=published,
            status=listing_status_with_lock(
                workspace,
                name,
                lock,
                RemoteState(live=published, lifecycle=listing.lifecycle, etsy_state=etsy_state),
            ),
            gestures=listing_gestures(
                lifecycle=listing.lifecycle, etsy_state=etsy_state, published=published
            ),
            modified_at=datetime.fromtimestamp(
                workspace.listing_file(name).stat().st_mtime, tz=UTC
            ),
            etsy_listing_id=etsy_listing_id,
            printify_product_id=printify_product_id,
        ),
    )
    return replace(view, kind_lock=_kind_lock_from(lock, listing.kind))


LayerArtwork = Callable[[str | None], Path | None]
"""``depicted colour -> design file`` for one layer, or ``None`` to leave it bare."""


@dataclass(frozen=True)
class ListingScenes:
    artwork: Callable[[SampleChoice | None], LayerArtwork]
    positions: TemplatePositions | None
    entries: tuple[TemplateMediaEntry, ...]

    def boxes(self, template: str) -> LayerBoxes:
        return layer_boxes(self.positions, template)


def listing_scenes(workspace: Workspace, name: str) -> ListingScenes:
    if not ListingDocuments(workspace).exists(name):
        raise ListingMissingError(name)
    listing = workspace.load_listing(name)
    entries = tuple(e for e in listing.media if isinstance(e, TemplateMediaEntry))
    if listing.kind == "custom":
        return ListingScenes(
            lambda sample: _proof_artwork(workspace, name, sample),
            listing.template_positions,
            entries,
        )
    stock = _artwork(workspace, name, listing)
    return ListingScenes(lambda _sample: stock, listing.template_positions, entries)


def _proof_artwork(workspace: Workspace, name: str, choice: SampleChoice | None) -> LayerArtwork:
    """A proof that is gone, or cannot be cut out, leaves the scene bare: its issue says why."""
    printed: Path | None = None
    if choice is not None:
        with suppress(OSError, ValueError):
            printed = printed_proof(workspace, name, choice)
    return lambda _colour: printed


def _artwork(
    workspace: Workspace, name: str, listing: Listing
) -> Callable[[str | None], Path | None]:
    profile = WorkspaceFacts.for_files(workspace).garment_profile(listing.garment_profile)
    tones = profile.colors if profile is not None else {}
    listing_dir = workspace.listing_dir(name)

    def artwork(colour: str | None) -> Path | None:
        resolution = resolve(listing.design, colour, tones)
        if not isinstance(resolution, Resolved):
            return None
        try:
            path = workspace.resolve_ref(resolution.ref, listing_dir=listing_dir)
        except InvalidRefError:
            return None
        return path if path.is_file() else None

    return artwork


def describe_draft(workspace: Workspace, document: Mapping[str, Any]) -> ListingView:
    currency = workspace.defaults.etsy.currency
    field_errors: dict[str, str] = {}
    try:
        listing = ListingDocuments(workspace).validated(document)
    except ValidationError as exc:
        listing = Listing.empty_draft(currency=currency)
        field_errors = field_errors_of(exc)
    return _describe(
        workspace,
        WorkspaceFacts.gather(workspace),
        listing,
        _ListingContext(
            name="",
            listing_dir=workspace.draft_listing_dir(),
            published=False,
            status="draft",
            gestures=(),
            field_errors=field_errors,
        ),
    )


class PhaseTimer:
    def __init__(self, clock: Callable[[], float] = time.perf_counter) -> None:
        self._clock = clock
        self.seconds: dict[str, float] = {}

    @contextmanager
    def phase(self, name: str) -> Iterator[None]:
        start = self._clock()
        try:
            with telemetry.tally(name):
                yield
        finally:
            self.seconds[name] = self.seconds.get(name, 0.0) + self._clock() - start


_FileStamp = tuple[int | str, ...] | None


@dataclass(frozen=True)
class _CachedRow:
    facts_key: tuple[object, ...]
    etsy_state: str | None
    file_deps: tuple[tuple[Path, _FileStamp], ...]
    dir_deps: tuple[tuple[Path, TreeVersion | None], ...]
    row: ListingRow


_LOCK_IDS: BoundedCache[tuple[str, _FileStamp], tuple[int | None, str | None]] = BoundedCache(512)
_ROW_CACHE: BoundedCache[tuple[str, str], _CachedRow] = BoundedCache(512)


def _opt_file_version(path: Path) -> _FileStamp:
    try:
        return file_version(path)
    except OSError:
        return None


def _opt_tree_version(path: Path) -> TreeVersion | None:
    return tree_version(path) if path.is_dir() else None


def _facts_key(workspace: Workspace, facts: WorkspaceFacts) -> tuple[object, ...]:
    return (
        str(workspace.root).casefold(),
        workspace.defaults.etsy.currency,
        facts.templates_token,
        _opt_tree_version(workspace.root / layout.GARMENT_PROFILES_DIR),
        _opt_tree_version(workspace.common_copy_dir()),
        _opt_tree_version(workspace.graphic_components_dir()),
        _opt_tree_version(workspace.common_media_dir()),
        _opt_tree_version(workspace.stickers_dir()),
        _opt_file_version(workspace.settings_file()),
    )


def _remote_ids_cached(
    workspace: Workspace,
    name: str,
    stamps: dict[Path, _FileStamp],
) -> tuple[int | None, str | None]:
    path = workspace.lock_file(name)
    stamp = _memo_file_version(path, stamps)
    if stamp is None:
        return None, None
    key = (str(path).casefold(), stamp)
    return _LOCK_IDS.get_or_compute(key, lambda: remote_ids_from(Lockfile.read(path)))


def _memo_file_version(path: Path, stamps: dict[Path, _FileStamp]) -> _FileStamp:
    if path not in stamps:
        stamps[path] = _opt_file_version(path)
    return stamps[path]


def _deps_match(cached: _CachedRow, stamps: dict[Path, _FileStamp]) -> bool:
    return all(
        _memo_file_version(path, stamps) == stamp for path, stamp in cached.file_deps
    ) and all(_opt_tree_version(directory) == version for directory, version in cached.dir_deps)


def _extra_file_paths(workspace: Workspace, listing: Listing, listing_dir: Path) -> list[Path]:
    paths: list[Path] = list(_resolve_design_paths(workspace, listing, listing_dir).values())
    style_ref = _resolve_style_reference(workspace, listing, listing_dir)
    if style_ref is not None:
        paths.append(style_ref)
    for entry in listing.media:
        if isinstance(entry, str) and media_kind(entry) == "video":
            with suppress(InvalidRefError):
                paths.append(workspace.resolve_ref(entry, listing_dir=listing_dir))
    return list(dict.fromkeys(paths))


def _row_deps(
    workspace: Workspace, name: str, listing: Listing | None
) -> tuple[tuple[tuple[Path, _FileStamp], ...], tuple[tuple[Path, TreeVersion | None], ...]]:
    files: list[Path] = [workspace.listing_file(name), workspace.lock_file(name)]
    dirs: list[Path] = [workspace.listing_dir(name) / layout.LISTING_LAYERS_DIR]
    if listing is not None:
        listing_dir = workspace.listing_dir(name)
        files.extend(_extra_file_paths(workspace, listing, listing_dir))
        if listing.kind == "custom":
            dirs.append(workspace.listing_samples_dir(name))
        if any(isinstance(e, TemplateMediaEntry) and e.layers for e in listing.media):
            dirs.append(listing_dir)
    file_deps = tuple((path, _opt_file_version(path)) for path in dict.fromkeys(files))
    dir_deps = tuple((path, _opt_tree_version(path)) for path in dict.fromkeys(dirs))
    return file_deps, dir_deps


@dataclass(frozen=True)
class _ListBatch:
    facts: WorkspaceFacts
    facts_key: tuple[object, ...]
    timer: PhaseTimer
    stamps: dict[Path, _FileStamp]


def list_listings(
    workspace: Workspace, *, etsy_states: EtsyStates, timer: PhaseTimer | None = None
) -> list[ListingRow]:
    timer = timer if timer is not None else PhaseTimer()
    stamps: dict[Path, _FileStamp] = {}
    with timer.phase("catalogue"):
        facts = WorkspaceFacts.gather(workspace)
        batch = _ListBatch(
            facts=facts,
            facts_key=_facts_key(workspace, facts),
            timer=timer,
            stamps=stamps,
        )
    with timer.phase("ids"):
        names = workspace.listing_names()
        ids = {name: _remote_ids_cached(workspace, name, stamps)[0] for name in names}
    with timer.phase("etsy"):
        states = etsy_states([i for i in ids.values() if i is not None])
    return [
        _cached_listing_row(
            workspace,
            name,
            states.get(listing_id) if (listing_id := ids[name]) is not None else None,
            batch,
        )
        for name in names
    ]


def design_file_version(path: Path) -> str | None:
    """Short file-stat token for a design file, used to make thumbnail URLs immutable."""
    try:
        stamp = file_version(path)
    except OSError:
        return None
    return hashlib.sha256(repr(stamp).encode()).hexdigest()[:16]


def _row_design_path(workspace: Workspace, name: str, listing: Listing | None) -> Path | None:
    ref = None if listing is None else representative(listing.design)
    if ref is None:
        return None
    try:
        return workspace.resolve_ref(ref, listing_dir=workspace.listing_dir(name))
    except InvalidRefError:
        return None


def _row_backdrop(workspace: Workspace, name: str, listing: Listing | None) -> Backdrop | None:
    path = _row_design_path(workspace, name, listing)
    return None if path is None else design_backdrop(workspace, path)


def _row_design_version(workspace: Workspace, name: str, listing: Listing | None) -> str | None:
    path = _row_design_path(workspace, name, listing)
    return None if path is None else design_file_version(path)


def _refresh_pending_backdrop(workspace: Workspace, cached: _CachedRow) -> ListingRow:
    row = cached.row
    if row.design_backdrop is None and row.listing is not None:
        backdrop = _row_backdrop(workspace, row.name, row.listing)
        if backdrop is not None:
            row = replace(row, design_backdrop=backdrop)
            _ROW_CACHE.put((str(workspace.root).casefold(), row.name), replace(cached, row=row))
    return replace(row, issues=list(row.issues))


def _cached_listing_row(
    workspace: Workspace,
    name: str,
    etsy_state: str | None,
    batch: _ListBatch,
) -> ListingRow:
    cache_key = (str(workspace.root).casefold(), name)
    cached = _ROW_CACHE.get(cache_key)
    if (
        cached is not None
        and cached.facts_key == batch.facts_key
        and cached.etsy_state == etsy_state
        and _deps_match(cached, batch.stamps)
    ):
        return _refresh_pending_backdrop(workspace, cached)
    row = listing_row(workspace, name, etsy_state=etsy_state, facts=batch.facts, timer=batch.timer)
    file_deps, dir_deps = _row_deps(workspace, name, row.listing)
    _ROW_CACHE.put(cache_key, _CachedRow(batch.facts_key, etsy_state, file_deps, dir_deps, row))
    return row


def listing_row(
    workspace: Workspace,
    name: str,
    *,
    etsy_state: str | None,
    facts: WorkspaceFacts | None = None,
    timer: PhaseTimer | None = None,
) -> ListingRow:
    facts = facts if facts is not None else WorkspaceFacts.gather(workspace)
    timer = timer if timer is not None else PhaseTimer()
    lock = Lockfile.read(workspace.lock_file(name))
    etsy_listing_id, printify_product_id = remote_ids_from(lock)
    published = is_live_etsy_state(etsy_state)
    if not ListingDocuments(workspace).exists(name):
        return ListingRow(
            name=name,
            listing=None,
            status=listing_status_with_lock(
                workspace, name, lock, RemoteState(live=published, etsy_state=etsy_state)
            ),
            issues=check_listing_yaml_present(present=False),
            gestures=(),
            etsy_listing_id=etsy_listing_id,
            printify_product_id=printify_product_id,
        )
    with timer.phase("load"):
        listing = workspace.load_listing(name)
        description = workspace.resolve_description(listing.etsy.description)
    published = published if etsy_listing_id is not None else False
    listing_dir = workspace.listing_dir(name)
    with timer.phase("status"):
        status = listing_status_with_lock(
            workspace,
            name,
            lock,
            RemoteState(live=published, lifecycle=listing.lifecycle, etsy_state=etsy_state),
        )
    with timer.phase("inputs"):
        inputs = _check_inputs(facts, listing, listing_dir, description, name=name)
    with timer.phase("checks"):
        inputs = replace(inputs, layer_problems=LayeredImages(workspace, name, listing).problems())
        issues = _business_issues(workspace, listing_dir, listing, inputs, published=published)
    return ListingRow(
        name=name,
        listing=listing,
        status=status,
        issues=issues,
        gestures=listing_gestures(
            lifecycle=listing.lifecycle, etsy_state=etsy_state, published=published
        ),
        etsy_listing_id=etsy_listing_id,
        printify_product_id=printify_product_id,
        design_backdrop=_row_backdrop(workspace, name, listing),
        design_version=_row_design_version(workspace, name, listing),
    )


def pricing_summary(
    workspace: Workspace,
    facts: WorkspaceFacts,
    priced: Priced,
    *,
    resolve: Callable[[str], Path],
) -> tuple[str | None, list[PricedSize]]:
    plan = None
    plan_name = None
    if priced.pricing_plan is not None:
        try:
            plan_path = resolve(priced.pricing_plan)
            plan = workspace.load_pricing_plan(plan_path)
            plan_name = plan_path.stem
        except ConfigLoadError:
            plan = None
            plan_name = None

    profile = facts.garment_profile(priced.garment_profile)
    sizes = profile.sizes if profile is not None else sorted(priced.prices)
    representative_colour = priced.colors[0] if priced.colors else ""
    prices: list[PricedSize] = []
    for size in sizes:
        try:
            money = priced.resolved_price(representative_colour, size, pricing_plan=plan)
        except KeyError:
            continue
        prices.append(PricedSize(size=size, amount=money))
    return plan_name, prices


def _etsy_state(etsy_states: EtsyStates, etsy_listing_id: int | None) -> str | None:
    if etsy_listing_id is None:
        return None
    return etsy_states([etsy_listing_id]).get(etsy_listing_id)


@dataclass(frozen=True)
class _ListingContext:
    name: str
    listing_dir: Path
    published: bool
    status: ListingStatus
    gestures: Sequence[ListingGesture]
    modified_at: datetime | None = None
    etsy_listing_id: int | None = None
    printify_product_id: str | None = None
    field_errors: dict[str, str] | None = None


def _describe(
    workspace: Workspace, facts: WorkspaceFacts, listing: Listing, context: _ListingContext
) -> ListingView:
    listing_dir = context.listing_dir
    description = workspace.resolve_description(listing.etsy.description)
    inputs = _check_inputs(facts, listing, listing_dir, description, name=context.name)
    pictures: dict[str, PictureVersions] = {}
    # The unnamed draft has no layers yet: they are saved under a listing's name.
    if context.name:
        layers = LayeredImages(workspace, context.name, listing)
        inputs = replace(inputs, layer_problems=layers.problems())
        pictures = _pictures(workspace, facts, listing, context.name, layers)
    issues = _business_issues(workspace, listing_dir, listing, inputs, published=context.published)
    plan_name, resolved_prices = pricing_summary(
        workspace,
        facts,
        listing,
        resolve=lambda ref: workspace.resolve_ref(ref, listing_dir=listing_dir),
    )
    return ListingView(
        name=context.name,
        listing=listing,
        status=context.status,
        issues=issues,
        gestures=tuple(context.gestures),
        description_composed=description.composed,
        design_content_hash=workspace.design_content_hash(listing.design, listing_dir=listing_dir),
        pricing_plan_name=plan_name,
        resolved_prices=resolved_prices,
        garment_profile=facts.garment_profile(listing.garment_profile),
        modified_at=context.modified_at,
        etsy_listing_id=context.etsy_listing_id,
        printify_product_id=context.printify_product_id,
        field_errors=context.field_errors or {},
        pictures=pictures,
    )


def listing_lead_picture(
    workspace: Workspace, facts: WorkspaceFacts, name: str
) -> LeadPicture | None:
    """First non-video gallery entry for ``name``, or ``None`` if absent or unreadable."""
    try:
        listing = workspace.load_listing(name)
    except (ConfigLoadError, ListingMissingError, OSError):
        return None
    lead = next((entry for entry in listing.media if media_kind(entry) == "image"), None)
    if lead is None:
        return None
    if isinstance(lead, str):
        return LeadPicture(entry=lead)
    layers = LayeredImages(workspace, name, listing)
    versions = _pictures(workspace, facts, listing, name, layers, entries=[lead])
    return LeadPicture(entry=lead, versions=versions.get(lead.id) if lead.id is not None else None)


def _pictures(  # noqa: PLR0913 -- optional entry slice avoids computing unused gallery versions
    workspace: Workspace,
    facts: WorkspaceFacts,
    listing: Listing,
    name: str,
    layers: LayeredImages,
    *,
    entries: Sequence[TemplateMediaEntry] | None = None,
) -> dict[str, PictureVersions]:
    artwork = _artwork(workspace, name, listing)

    def printed(entry: TemplateMediaEntry, colour: str | None) -> Path | None:
        if listing.kind != "custom":
            return artwork(colour)
        return None if entry.sample is None else proof_file(workspace, name, entry.sample)

    selected = (
        [entry for entry in listing.media if isinstance(entry, TemplateMediaEntry)]
        if entries is None
        else list(entries)
    )
    return picture_versions(
        workspace,
        selected,
        PictureInputs(facts.templates, printed, partial(layer_boxes, listing.template_positions)),
        layers,
    )


def _check_inputs(
    facts: WorkspaceFacts,
    listing: Listing,
    listing_dir: Path,
    description: DescriptionResolution,
    *,
    name: str,
) -> CheckInputs:
    inputs = CheckInputs(
        garment_profile=facts.garment_profile(listing.garment_profile),
        garment_profile_names=facts.garment_profile_names,
        templates=facts.templates,
        description_ref_error=str(description.error) if description.error is not None else None,
        videos=facts.videos(listing, listing_dir),
        listing_name=name,
    )
    if not listing.template_positions:
        return inputs
    settings = facts.settings()
    if isinstance(settings, SettingsProblem):
        return replace(inputs, template_position_limits_error=settings.message)
    return replace(inputs, template_position_limits=settings.template_positions)


def _business_issues(
    workspace: Workspace,
    listing_dir: Path,
    listing: Listing,
    inputs: CheckInputs,
    *,
    published: bool,
) -> list[Issue]:
    """Takes a directory, not a name: the unnamed draft has none, and a
    workspace-rooted ref resolves the same against any listing directory."""
    return check_listing(
        listing,
        replace(
            inputs,
            style_reference=_resolve_style_reference(workspace, listing, listing_dir),
            samples=_gallery_samples(workspace, listing, inputs.listing_name),
        ),
        design_paths=_resolve_design_paths(workspace, listing, listing_dir),
        published=published,
    )


def _gallery_samples(workspace: Workspace, listing: Listing, name: str) -> dict[str, SampleFacts]:
    """The unnamed draft has no samples yet: they are saved under a listing's name."""
    if listing.kind != "custom" or not name:
        return {}
    return sample_facts(workspace, name)


def _resolve_style_reference(
    workspace: Workspace, listing: Listing, listing_dir: Path
) -> Path | None:
    ref = listing.custom.style_reference if listing.custom is not None else None
    if ref is None:
        return None
    try:
        return workspace.resolve_ref(ref, listing_dir=listing_dir)
    except InvalidRefError:
        return None


def _resolve_design_paths(
    workspace: Workspace, listing: Listing, listing_dir: Path
) -> dict[str, Path]:
    paths: dict[str, Path] = {}
    for key, ref in listing.design.items():
        if ref is None:
            continue
        try:
            paths[key] = workspace.resolve_ref(ref, listing_dir=listing_dir)
        except InvalidRefError:
            continue
    return paths
