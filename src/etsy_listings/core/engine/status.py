from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stages.etsy_listing import AppliedEtsyListing
from etsy_listings.core.engine.stages.etsy_target import ETSY_LISTING_ID_KEY
from etsy_listings.core.engine.stages.printify_product import PRODUCT_ID_KEY
from etsy_listings.core.layers.files import LayerFiles
from etsy_listings.core.workspace import Workspace

ListingLifecycle = Literal["retired", "deleted", "renew"]
ListingStatus = Literal[
    "draft",
    "deployed",
    "live",
    "dirty",
    "pending-delete",
    "pending-retire",
    "inactive",
    "expired",
]
ListingGesture = Literal["delete", "retire", "un-retire", "cancel", "renew"]
DeployChange = Literal["add", "edit", "remove"]


@dataclass(frozen=True)
class RemoteState:
    live: bool
    lifecycle: ListingLifecycle | None = None
    etsy_state: str | None = None


def remote_ids_from(lock: Lockfile | None) -> tuple[int | None, str | None]:
    if lock is None:
        return None, None
    etsy = lock.remote.get(ETSY_LISTING_ID_KEY)
    product = lock.remote.get(PRODUCT_ID_KEY)
    return (int(etsy) if etsy else None), (str(product) if product else None)


def remote_ids(workspace: Workspace, name: str) -> tuple[int | None, str | None]:
    return remote_ids_from(Lockfile.read(workspace.lock_file(name)))


def listing_status_with_lock(
    workspace: Workspace,
    name: str,
    lock: Lockfile | None,
    remote: RemoteState,
) -> ListingStatus:
    applied = lock.parse_applied_for("etsy_listing", AppliedEtsyListing) if lock else None
    return listing_status(
        StatusInputs(
            applied=lock is not None and bool(lock.stages_completed),
            edited=_edited(workspace, name),
            live=remote.live,
            lifecycle=remote.lifecycle,
            etsy_state=remote.etsy_state,
            last_applied_lifecycle="retired" if applied and applied.state == "inactive" else None,
            incomplete=lock is not None and lock.incomplete is not None,
        )
    )


def workspace_listing_status(
    workspace: Workspace,
    name: str,
    *,
    live: bool,
    lifecycle: ListingLifecycle | None = None,
    etsy_state: str | None = None,
) -> ListingStatus:
    lock = Lockfile.read(workspace.lock_file(name))
    return listing_status_with_lock(
        workspace, name, lock, RemoteState(live=live, lifecycle=lifecycle, etsy_state=etsy_state)
    )


def has_undeployed_changes(workspace: Workspace, name: str) -> bool:
    lock = Lockfile.read(workspace.lock_file(name))
    if lock is None or not lock.stages_completed or lock.incomplete is not None:
        return True
    return _edited(workspace, name)


def _edited(workspace: Workspace, name: str) -> bool:
    """Whether ``listing.yaml``, a layer file or a graphic component one uses is newer than
    the last apply. Layer files are read only while some component is newer."""
    lock_file = workspace.lock_file(name)
    layer_files = workspace.layer_files(name)
    if edited_since_apply([workspace.listing_file(name), *layer_files], lock_file):
        return True
    if not layer_files:
        return False
    components = map(workspace.graphic_component_file, workspace.graphic_component_ids())
    changed = {path.stem for path in edited_since_apply(components, lock_file)}
    return bool(changed) and LayerFiles(workspace).may_use(name, changed)


LIVE_ETSY_STATES = frozenset({"active", "inactive", "sold_out", "expired", "removed"})
"""Etsy ``state`` values that mean the listing left draft at some point.

Everything except ``draft`` counts. ``inactive``/``expired``/``sold_out`` are
all *published* listings in a particular condition, and collapsing them into
"not live" would make a sold-out listing look like it had never been published
-- an edit to one is still an edit to something buyers have seen, which is
what `dirty` is for.
"""


def is_live_etsy_state(state: str | None) -> bool:
    return state is not None and state in LIVE_ETSY_STATES


def edited_since_apply(sources: Iterable[Path], lock_file: Path) -> list[Path]:
    """Those of ``sources`` written after ``lock_file``; none while either is missing."""
    applied = _mtime(lock_file)
    if applied is None:
        return []
    return [path for path in sources if (_mtime(path) or 0) > applied]


def _mtime(path: Path) -> float | None:
    try:
        return path.stat().st_mtime
    except FileNotFoundError:
        return None


@dataclass(frozen=True)
class StatusInputs:
    """A ``lifecycle`` verb or a paused ``etsy_state`` wins over
    ``live``/``dirty``. ``incomplete`` (ADR-0037) reads like ``edited``: a
    per-stage lockfile write leaves the lockfile newer than ``listing.yaml``
    partway through a failed apply."""

    applied: bool
    edited: bool
    live: bool
    lifecycle: ListingLifecycle | None = None
    etsy_state: str | None = None
    last_applied_lifecycle: ListingLifecycle | None = None
    incomplete: bool = False


def listing_status(inputs: StatusInputs) -> ListingStatus:
    return (
        _lifecycle_status(inputs) or _etsy_state_status(inputs.etsy_state) or _deploy_status(inputs)
    )


def _lifecycle_status(inputs: StatusInputs) -> ListingStatus | None:
    lifecycle = inputs.lifecycle
    if lifecycle == "deleted":
        return "pending-delete"
    if lifecycle == "renew" or (lifecycle is None and inputs.last_applied_lifecycle == "retired"):
        # Etsy has no way back to `draft`, so this badge is ours, not Etsy's.
        return "draft"
    if lifecycle == "retired":
        return "pending-retire" if inputs.etsy_state == "active" else "inactive"
    return None


def _etsy_state_status(etsy_state: str | None) -> ListingStatus | None:
    if etsy_state == "expired":
        return "expired"
    if etsy_state in {"inactive", "removed"}:
        return "inactive"
    return None


def _deploy_status(inputs: StatusInputs) -> ListingStatus:
    dirty = inputs.edited or inputs.incomplete
    if inputs.live:
        return "dirty" if dirty else "live"
    if not inputs.applied or dirty:
        return "draft"
    return "deployed"


def deploy_change(status: ListingStatus, etsy_listing_id: int | None) -> DeployChange | None:
    """What a deploy of every listing would do to this one on Etsy, if anything."""
    if status == "pending-delete":
        return "remove"
    if status == "draft":
        return "add" if etsy_listing_id is None else "edit"
    return "edit" if status in {"dirty", "pending-retire"} else None


def listing_gestures(
    *,
    lifecycle: ListingLifecycle | None = None,
    etsy_state: str | None = None,
    published: bool = False,
) -> tuple[ListingGesture, ...]:
    if lifecycle == "deleted":
        return ("cancel",)
    if lifecycle == "retired":
        return ("un-retire",)
    if not published:
        return ("delete",)
    if etsy_state in {"inactive", "expired", "removed"}:
        return ("retire", "renew")
    return ("retire",)
