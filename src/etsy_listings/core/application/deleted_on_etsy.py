"""A custom listing whose Etsy draft was deleted on Etsy: plan refuses it until the seller
creates it again or unlinks it."""

from __future__ import annotations

from typing import Literal

from etsy_listings.core.clients.etsy.listings import EtsyListingClient
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stages.etsy_target import etsy_listing_id
from etsy_listings.core.errors import ConflictError
from etsy_listings.core.workspace import locks
from etsy_listings.core.workspace.workspace import Workspace

Relink = Literal["recreate", "unlink"]
"""``recreate``: the next deploy makes a new draft and records its id. ``unlink``: the listing
stays in the app, undeployed, with its Etsy ids cleared."""

KEPT_STAGES = frozenset({"render"})
"""What ``recreate`` keeps of the lockfile: the local renders, which no Etsy listing owns."""


class NotDeletedOnEtsyError(ConflictError):
    def __init__(self, name: str) -> None:
        super().__init__(
            f"{name} has no Etsy listing that was deleted on Etsy, so there is nothing to create "
            "again or unlink"
        )


def relink_deleted(
    workspace: Workspace, name: str, etsy: EtsyListingClient, choice: Relink
) -> None:
    """Refused unless Etsy no longer has the listing the lockfile names: either choice drops
    its id, and a second draft beside a live one would be a duplicate."""
    with locks.hold(workspace, "listing", name):
        path = workspace.lock_file(name)
        lock = Lockfile.read(path)
        listing_id = etsy_listing_id(lock) if lock else None
        if lock is None or listing_id is None or etsy.get_listing(listing_id) is not None:
            raise NotDeletedOnEtsyError(name)
        if choice == "unlink":
            path.unlink()
            return
        kept = {stage: data for stage, data in lock.applied.items() if stage in KEPT_STAGES}
        completed = [stage for stage in lock.stages_completed if stage in KEPT_STAGES]
        update = {"applied": kept, "remote": {}, "stages_completed": completed, "incomplete": None}
        lock.model_copy(update=update).write(path)
