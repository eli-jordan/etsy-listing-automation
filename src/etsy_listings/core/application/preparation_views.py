from dataclasses import dataclass

from pydantic import with_config

from etsy_listings.core.application.mockup_templates import require_template
from etsy_listings.core.application.preparation.coordinator import Preparations
from etsy_listings.core.application.preparation.models import TERMINAL, Job
from etsy_listings.core.bounded_cache import BoundedCache
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.parallel import map_concurrently
from etsy_listings.core.preparation.readiness import (
    Readiness,
    maps_required,
    saved_preparation_facts,
)
from etsy_listings.core.render.config import MultipleTemplate
from etsy_listings.core.wire import WIRE
from etsy_listings.core.workspace import Workspace
from etsy_listings.core.workspace.calibration import (
    CalibrationStore,
    MaskUnavailableError,
    SavedMask,
)
from etsy_listings.core.workspace.facts import TEMPLATE_READINESS_SKIP_DIRS
from etsy_listings.core.workspace.file_version import TreeVersion, tree_version
from etsy_listings.core.workspace.template_state import template_state


@dataclass(frozen=True)
@with_config(WIRE)
class PlacementState:
    placement_id: str | None
    mask_available: bool
    mask_reason: str | None
    undo_count: int


@dataclass(frozen=True)
class PreparationView:
    template: str
    config_revision: str
    main_photo: str
    maps: Readiness
    placements: list[PlacementState]
    active_job: Job | None
    latest_job: Job | None
    renderer_settings: dict[str, object]
    prepared_engine: str | None
    queued_ids: list[str]


def preparation_view(preparations: Preparations, name: str) -> PreparationView:
    workspace = preparations.workspace
    require_template(workspace, name)
    store = CalibrationStore(workspace)
    with store.lock(name):
        saved = store.read(name)
        facts = saved_preparation_facts(workspace, name)
        maps = facts.maps
        prepared_engine = facts.prepared_engine
        placements = []
        for identity in store.placement_ids(saved.config):
            try:
                mask = store.mask(name, identity)
                placements.append(
                    PlacementState(
                        identity,
                        mask_available=True,
                        mask_reason=None,
                        undo_count=mask.undo_count,
                    )
                )
            except (UserFacingError, ValueError, OSError) as exc:
                placements.append(
                    PlacementState(
                        identity, mask_available=False, mask_reason=str(exc), undo_count=0
                    )
                )
        jobs, queued_ids = preparations.job_page(template=name, limit=1000)
        active = next((job for job in reversed(jobs) if job.phase not in TERMINAL), None)
        return PreparationView(
            name,
            saved.revision,
            saved.main_photo,
            maps,
            placements,
            active,
            jobs[-1] if jobs else None,
            store.renderer_settings(name),
            prepared_engine,
            queued_ids,
        )


def read_mask(workspace: Workspace, name: str, placement_id: str | None) -> SavedMask:
    require_template(workspace, name)
    store = CalibrationStore(workspace)
    with store.lock(name):
        saved = store.read(name)
        if isinstance(saved.config, MultipleTemplate) != (placement_id is not None):
            raise MaskUnavailableError("Mask route must match the template kind")
        return store.mask(name, placement_id)


# One-tuples, since the cache cannot hold None: a template that needs no maps has no readiness.
_READINESS_CACHE: BoundedCache[tuple[str, str, TreeVersion], tuple[Readiness | None]] = (
    BoundedCache(256)
)


def map_readiness(workspace: Workspace) -> dict[str, Readiness]:
    names = workspace.template_names(include_uncalibrated=True)
    found = map_concurrently(
        lambda name: _cached_readiness(workspace, name), names, name="map-readiness"
    )
    return {name: maps for name, (maps,) in zip(names, found, strict=True) if maps is not None}


def _cached_readiness(workspace: Workspace, name: str) -> tuple[Readiness | None]:
    # A pending calibration transaction must run recovery through CalibrationStore.state().
    if workspace.template_calibration_transaction(name).exists():
        return (_readiness(workspace, name),)
    version = tree_version(workspace.template_dir(name), skip_dirs=TEMPLATE_READINESS_SKIP_DIRS)
    key = (str(workspace.root).casefold(), name, version)
    return _READINESS_CACHE.get_or_compute(key, lambda: (_readiness(workspace, name),))


def _readiness(workspace: Workspace, name: str) -> Readiness | None:
    config = template_state(workspace, name).config
    if config is None or not maps_required(config):
        return None
    return saved_preparation_facts(workspace, name).maps
