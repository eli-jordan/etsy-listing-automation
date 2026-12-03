"""Which listing, on which shop: the preamble the Etsy stages share."""

from __future__ import annotations

from dataclasses import dataclass

from etsy_listings.core.clients.etsy.listings import EtsyListingClient
from etsy_listings.core.config.garment_profile import GarmentProfile
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import Blocked
from etsy_listings.core.engine.stages.gates import (
    check_garment_profile_chosen,
    custom_garment_shape,
)
from etsy_listings.core.garment_shape.facts import GarmentShape

ETSY_LISTING_ID_KEY = "etsy_listing_id"
"""The Etsy listing id in ``lock.remote``. Written by `publish`, read by
`etsy_listing` and `etsy_media` -- which is why it is named here rather than in
the stage that happens to mint it."""

SHOP_REMEDY = "Run `etsy-listings setup`, then `etsy-listings auth`, to connect one."


@dataclass(frozen=True)
class EtsyListingTarget:
    client: EtsyListingClient
    shop_id: int
    listing_id: int


class EtsyListingNotMintedError(RuntimeError):
    """A wiring defect, not user-facing: `publish` runs first and either
    mints the id (ADR-0034) or raises."""

    def __init__(self, action: str) -> None:
        super().__init__(
            f"cannot {action}: no Etsy listing id on record. `publish` should have "
            f"minted one before this stage runs."
        )


def check_etsy_shop(ctx: RunContext, *, consequence: str) -> Blocked | None:
    """``consequence`` is what will not happen to this listing, from the
    user's side. Returns rather than raises: a raise would unwind the stage
    walk and take the other stages' plans with it."""
    if ctx.workspace.defaults.etsy.shop_id is not None:
        return None
    return Blocked(f"{consequence}: no Etsy shop is configured for this workspace.\n{SHOP_REMEDY}")


def etsy_listing_id(lock: Lockfile) -> int | None:
    listing_id = lock.remote.get(ETSY_LISTING_ID_KEY)
    if not listing_id:
        return None
    return int(listing_id)


def require_etsy_listing_id(lock: Lockfile, *, to: str) -> int:
    listing_id = etsy_listing_id(lock)
    if listing_id is None:
        raise EtsyListingNotMintedError(to)
    return listing_id


@dataclass(frozen=True)
class CustomGarment:
    profile: GarmentProfile
    shape: GarmentShape


def custom_garment(ctx: RunContext, listing: str, *, consequence: str) -> CustomGarment | Blocked:
    """A custom listing's garment profile and its shape, once the shop is connected and the
    garment is one custom listings support."""
    blocked = check_etsy_shop(ctx, consequence=consequence)
    if blocked is not None:
        return blocked
    config = ctx.workspace.load_listing(listing)
    blocked = check_garment_profile_chosen(config.garment_profile)
    if blocked is not None:
        return blocked
    profile = ctx.workspace.load_garment_profile(config.garment_profile)
    shape = custom_garment_shape(config, profile)
    if isinstance(shape, Blocked):
        return shape
    return CustomGarment(profile=profile, shape=shape)
