"""The `etsy_listing` stage, against `FakeEtsyListingClient`.

Isolated from `publish`: the Etsy listing id this stage needs is seeded
straight into the lockfile's `remote` block rather than produced by running
`publish` first, since ADR-0034's within-run threading is `publish`'s own test's
job -- what belongs here is this stage's own resolution, comparison and PATCH.
"""

from __future__ import annotations

import dataclasses
from pathlib import Path

import pytest

from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.models import (
    ProductionPartner,
    ShippingProfile,
    ShopSection,
)
from etsy_listings.core.engine.apply import execute
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.plan import PlannedRun, build_plan
from etsy_listings.core.engine.stages.etsy_listing import EtsyListingStage, ReturnPolicyApplied
from etsy_listings.core.engine.stages.etsy_target import EtsyListingNotMintedError

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import (
    a_context,
    a_lock,
    edit_garment_profile,
    edit_listing,
    set_copy,
    set_etsy_listing_defaults,
    set_etsy_shop_id,
)
from tests.support.pipeline import (
    ETSY_SHOP_ID,
    RETURN_POLICY,
    SHIPPING_PROFILE,
    an_etsy_shop,
    etsy_ready,
)

ETSY_LISTING_ID = 4572550919
STAGE = EtsyListingStage()


@pytest.fixture
def etsy() -> FakeEtsyListingClient:
    return an_etsy_shop(listed=True)


@pytest.fixture
def root(workspace_root: Path) -> Path:
    return etsy_ready(workspace_root)


def _ctx(root: Path, etsy: FakeEtsyListingClient) -> RunContext:
    return a_context(root, etsy=etsy)


@pytest.fixture
def ctx(root: Path, etsy: FakeEtsyListingClient) -> RunContext:
    return _ctx(root, etsy)


@pytest.fixture
def lock(ctx: RunContext) -> Lockfile:
    """The lockfile after a first apply has patched the listing."""
    return _apply(ctx, _lock_with_listing_id())


def _plan(ctx: RunContext, lock: Lockfile) -> PlannedRun:
    return build_plan(ctx, LISTING, lock, [STAGE])


def _stage_plan(ctx: RunContext, lock: Lockfile):
    return _plan(ctx, lock).plan.stage_plans[0]


def _lock_with_listing_id() -> Lockfile:
    return a_lock(remote={"etsy_listing_id": ETSY_LISTING_ID})


def _apply(ctx: RunContext, lock: Lockfile) -> Lockfile:
    return execute(ctx, _plan(ctx, lock), lock)


# ------------------------------------------------------------------ blocking


def test_no_etsy_shop_id_blocks(workspace_root: Path, etsy) -> None:
    """The fixture workspace has no `etsy.shop_id` by default -- the same
    opt-in-only convention `printify.shop_id` already follows."""
    set_copy(workspace_root, title="Take A Hike Tee", description="A retro sunset.")

    stage_plan = _stage_plan(_ctx(workspace_root, etsy), a_lock())

    assert stage_plan.blocked is not None
    assert "setup" in stage_plan.blocked


def test_empty_copy_blocks(root: Path, etsy, ctx: RunContext) -> None:
    edit_listing(root, etsy={"title": "", "description": {"lead": ""}})

    stage_plan = _stage_plan(ctx, a_lock())

    assert stage_plan.blocked is not None
    assert "empty" in stage_plan.blocked


def test_a_common_copy_ref_composes_into_the_patched_description(
    root: Path, etsy, ctx: RunContext
) -> None:
    """The one shared composition path (AI SEO implementation plan, PR2):
    ``workspace.compose_description`` loads the ref and joins it with the
    lead, and this stage sends exactly that string, never the raw struct."""
    common_copy = root / "common-copy"
    common_copy.mkdir()
    (common_copy / "comfort-colors.md").write_text(
        "---\ntitle: Comfort Colors\ntargets: [description]\n---\n"
        "Printed to order on a heavyweight shirt.",
        encoding="utf-8",
    )
    edit_listing(
        root,
        etsy={
            "title": "Take A Hike Tee",
            "description": {"lead": "A retro sunset.", "ref": "common-copy/comfort-colors.md"},
        },
    )

    result = _apply(ctx, _lock_with_listing_id())

    patch = etsy.updated[-1]
    assert patch["description"] == ("A retro sunset.\n\nPrinted to order on a heavyweight shirt.")
    assert result.applied["etsy_listing"]["description"] == (
        "A retro sunset.\n\nPrinted to order on a heavyweight shirt."
    )


def test_a_missing_common_copy_ref_blocks_the_stage(root: Path, etsy, ctx: RunContext) -> None:
    edit_listing(
        root,
        etsy={
            "title": "Take A Hike Tee",
            "description": {"lead": "A retro sunset.", "ref": "common-copy/missing.md"},
        },
    )

    stage_plan = _stage_plan(ctx, a_lock())

    assert stage_plan.blocked is not None
    assert "common-copy/missing.md" in stage_plan.blocked


def test_no_shipping_profile_configured_blocks(workspace_root: Path, etsy) -> None:
    set_etsy_shop_id(workspace_root, ETSY_SHOP_ID)
    set_copy(workspace_root, title="Take A Hike Tee", description="A retro sunset.")

    stage_plan = _stage_plan(_ctx(workspace_root, etsy), a_lock())

    assert stage_plan.blocked is not None
    assert "shipping_profile" in stage_plan.blocked


def test_an_unresolvable_shipping_profile_name_blocks(root: Path, etsy) -> None:
    set_etsy_listing_defaults(root, shipping_profile="Some other profile")

    stage_plan = _stage_plan(_ctx(root, etsy), a_lock())

    assert stage_plan.blocked is not None
    assert "NOK standard tee" in stage_plan.blocked


def test_who_made_someone_else_with_no_partner_in_the_shop_blocks(root: Path, etsy) -> None:
    set_etsy_listing_defaults(root, who_made="someone_else")

    stage_plan = _stage_plan(_ctx(root, etsy), a_lock())

    assert stage_plan.blocked is not None
    assert "Shop Manager" in stage_plan.blocked


def test_who_made_someone_else_with_a_partner_resolves(root: Path) -> None:
    etsy = an_etsy_shop(
        listed=True,
        production_partners=[
            ProductionPartner(production_partner_id=5785693, partner_name="The Print Provider")
        ],
    )
    set_etsy_listing_defaults(root, who_made="someone_else")

    stage_plan = _stage_plan(_ctx(root, etsy), a_lock())

    assert stage_plan.blocked is None


def test_an_unresolvable_section_blocks(root: Path, etsy, ctx: RunContext) -> None:
    edit_listing(
        root,
        etsy={
            "title": "Take A Hike Tee",
            "description": {"lead": "A retro sunset."},
            "section": "Retro Tees",
        },
    )

    stage_plan = _stage_plan(ctx, a_lock())

    assert stage_plan.blocked is not None
    assert "Retro Tees" in stage_plan.blocked


# ----------------------------------------------------------------- first patch


def test_the_first_plan_says_it_will_patch(ctx: RunContext) -> None:
    stage_plan = _stage_plan(ctx, a_lock())

    assert stage_plan.will_run
    assert "never been patched" in (stage_plan.reason or "")


def test_apply_patches_the_listing(etsy, ctx: RunContext) -> None:
    result = _apply(ctx, _lock_with_listing_id())

    assert etsy.updated
    patch = etsy.updated[-1]
    assert patch["title"] == "Take A Hike Tee"
    assert patch["shipping_profile_id"] == SHIPPING_PROFILE.shipping_profile_id
    assert patch["return_policy_id"] == RETURN_POLICY.return_policy_id
    assert result.applied["etsy_listing"]["title"] == "Take A Hike Tee"


def test_apply_without_a_listing_id_fails_loudly(ctx: RunContext) -> None:
    with pytest.raises(EtsyListingNotMintedError):
        _apply(ctx, a_lock())


# --------------------------------------------------------------------- no-op


def test_a_second_apply_with_nothing_changed_is_a_no_op(
    etsy, ctx: RunContext, lock: Lockfile
) -> None:
    updates_so_far = len(etsy.updated)

    stage_plan = _stage_plan(ctx, lock)

    assert stage_plan.will_run is False
    assert len(etsy.updated) == updates_so_far


# --------------------------------------------------------------------- drift


def test_printify_reattaching_its_shipping_profile_is_drift_and_gets_reasserted(
    etsy, ctx: RunContext, lock: Lockfile
) -> None:
    # Printify republishes and attaches its own US-origin profile (risk 13) --
    # simulated by patching the listing directly, bypassing this stage.
    etsy.update_listing(12345678, ETSY_LISTING_ID, {"shipping_profile_id": 999})

    stage_plan = _stage_plan(ctx, lock)

    assert stage_plan.will_run
    assert stage_plan.drift
    assert stage_plan.drift[0].path == "shipping_profile_id"

    result = _apply(ctx, lock)
    patched = result.applied["etsy_listing"]["shipping_profile_id"]
    assert patched == SHIPPING_PROFILE.shipping_profile_id


def test_a_policy_accepting_neither_describes_as_none() -> None:
    policy = ReturnPolicyApplied(accepts_returns=False, accepts_exchanges=False)

    assert policy.describe() == "no returns or exchanges"


def test_the_drift_names_a_live_section_when_the_catalog_knows_it(root: Path) -> None:
    """Mirrors the shipping-profile case, for `shop_section_id` -- the third
    id whose live side only the catalog can name."""
    edit_listing(
        root,
        etsy={
            "title": "Take A Hike Tee",
            "description": {"lead": "A retro sunset."},
            "section": "Retro Tees",
        },
    )
    other_section = ShopSection(shop_section_id=99, title="Seasonal")
    etsy = an_etsy_shop(
        listed=True,
        sections=[ShopSection(shop_section_id=44, title="Retro Tees"), other_section],
    )
    ctx = _ctx(root, etsy)
    lock = _apply(ctx, _lock_with_listing_id())
    etsy.update_listing(12345678, ETSY_LISTING_ID, {"shop_section_id": 99})

    stage_plan = _stage_plan(ctx, lock)

    section_drift = next(d for d in stage_plan.drift if d.path == "shop_section_id")
    assert section_drift.last_applied_label == "Retro Tees"
    assert section_drift.live_label == "Seasonal"


def test_the_drift_names_the_last_applied_profile(etsy, ctx: RunContext, lock: Lockfile) -> None:
    """ADR-0038: the last-applied side always has a name -- this stage stores it
    beside the id it resolved -- with no catalog lookup needed for it."""
    etsy.update_listing(12345678, ETSY_LISTING_ID, {"shipping_profile_id": 999})

    stage_plan = _stage_plan(ctx, lock)

    assert stage_plan.drift[0].last_applied_label == "NOK standard tee"


def test_the_drift_names_the_live_profile_when_the_catalog_knows_it(root: Path) -> None:
    """The live side has only an id -- naming it needs the shop catalog this
    run already fetched resolving the *desired* shipping profile."""
    other_profile = ShippingProfile(shipping_profile_id=999, title="US origin")
    etsy = FakeEtsyListingClient(
        shipping_profiles=[SHIPPING_PROFILE, other_profile], policies=[RETURN_POLICY]
    )
    etsy.seed_listing(ETSY_LISTING_ID, shop_id=ETSY_SHOP_ID)
    ctx = _ctx(root, etsy)
    lock = _apply(ctx, _lock_with_listing_id())
    etsy.update_listing(12345678, ETSY_LISTING_ID, {"shipping_profile_id": 999})

    stage_plan = _stage_plan(ctx, lock)

    assert stage_plan.drift[0].live_label == "US origin"


def test_no_catalog_degrades_to_no_live_label_or_live_names(
    etsy, ctx: RunContext, lock: Lockfile
) -> None:
    """``catalog`` is only ``None`` for a hand-built ``EtsyListingDesired``
    outside ``desired()`` -- real usage always supplies one. Exercised here
    directly through the stage's own methods, to prove the degradation is a
    missing label, never a crash."""
    etsy.update_listing(12345678, ETSY_LISTING_ID, {"shipping_profile_id": 999})
    applied = lock.parse_applied_for("etsy_listing", STAGE.applied_model)
    live = STAGE.read_live(ctx, LISTING, lock, applied)
    desired = dataclasses.replace(STAGE.desired(ctx, LISTING, applied), catalog=None)

    verdict = STAGE.plan(desired, applied, live)
    assert verdict.drift[0].last_applied_label == "NOK standard tee"
    assert verdict.drift[0].live_label is None

    snapshot = STAGE.snapshot(desired, live)
    assert snapshot.live is not None
    assert snapshot.live.shop_section is None
    assert snapshot.live.shipping_profile is None


def test_an_empty_live_partner_list_is_not_drift(root: Path) -> None:
    etsy = an_etsy_shop(
        listed=True,
        production_partners=[
            ProductionPartner(production_partner_id=5785693, partner_name="The Print Provider")
        ],
    )
    set_etsy_listing_defaults(root, who_made="someone_else")
    ctx = _ctx(root, etsy)
    lock = _apply(ctx, _lock_with_listing_id())
    applied = lock.parse_applied_for("etsy_listing", STAGE.applied_model)
    assert applied is not None
    assert applied.production_partner_ids
    live = STAGE.read_live(ctx, LISTING, lock, applied)
    assert live is not None
    unreturned = live.model_copy(update={"production_partners": []})

    verdict = STAGE.plan(STAGE.desired(ctx, LISTING, applied), applied, unreturned)

    assert all(d.path != "production_partner_ids" for d in verdict.drift)


def test_an_unknown_live_profile_id_has_no_label(etsy, ctx: RunContext, lock: Lockfile) -> None:
    """Never guessed at: a live id the catalog does not recognise is left
    unlabelled rather than shown as ``None``'s stringified nonsense."""
    etsy.update_listing(12345678, ETSY_LISTING_ID, {"shipping_profile_id": 999})

    stage_plan = _stage_plan(ctx, lock)

    assert stage_plan.drift[0].live_label is None


# ------------------------------------------------------------------ snapshot


def test_the_snapshot_names_the_desired_side(ctx: RunContext) -> None:
    stage_plan = _stage_plan(ctx, a_lock())

    snapshot = stage_plan.snapshot
    assert snapshot is not None
    assert snapshot.desired.title == "Take A Hike Tee"
    assert snapshot.desired.description == "A retro sunset."
    assert snapshot.desired.materials == ("cotton",)
    assert snapshot.desired.shipping_profile == "NOK standard tee"
    assert snapshot.live is None, "no Etsy id at all yet -- not on Etsy"


def test_materials_come_from_the_garment_profile(root: Path, ctx: RunContext) -> None:
    edit_garment_profile(root, "comfort-colors-1717", materials=["cotton", "polyester"])

    stage_plan = _stage_plan(ctx, a_lock())

    snapshot = stage_plan.snapshot
    assert snapshot is not None
    assert snapshot.desired.materials == ("cotton", "polyester")


def test_the_snapshot_names_the_live_side_once_a_listing_exists(
    ctx: RunContext, lock: Lockfile
) -> None:
    stage_plan = _stage_plan(ctx, lock)

    snapshot = stage_plan.snapshot
    assert snapshot is not None
    assert snapshot.live is not None
    assert snapshot.live.title == "Take A Hike Tee"
    assert snapshot.live.description == "A retro sunset."
    assert snapshot.live.materials == ("cotton",)
    assert snapshot.live.shipping_profile == "NOK standard tee"


def test_a_blocked_stage_has_no_snapshot(workspace_root: Path, etsy) -> None:
    set_copy(workspace_root, title="Take A Hike Tee", description="A retro sunset.")

    stage_plan = _stage_plan(_ctx(workspace_root, etsy), a_lock())

    assert stage_plan.blocked is not None
    assert stage_plan.snapshot is None


def test_plan_deduplicates_shop_catalog_across_listings_and_listing_get_across_stages(
    root: Path, etsy, monkeypatch: pytest.MonkeyPatch
) -> None:
    from etsy_listings.core.engine.run import plan_listings
    from etsy_listings.core.engine.stages.etsy_media import EtsyMediaStage

    _lock_with_listing_id().write(root / "listings" / LISTING / "state.lock.json")
    counts = {"shipping": 0, "policies": 0, "listing": 0}
    real_shipping = etsy.shipping_profiles
    real_policies = etsy.return_policies
    real_get = etsy.get_listing

    def counted_shipping(shop_id: int):
        counts["shipping"] += 1
        return real_shipping(shop_id)

    def counted_policies(shop_id: int):
        counts["policies"] += 1
        return real_policies(shop_id)

    def counted_get(listing_id: int, *, include_images: bool = False):
        counts["listing"] += 1
        return real_get(listing_id, include_images=include_images)

    monkeypatch.setattr(etsy, "shipping_profiles", counted_shipping)
    monkeypatch.setattr(etsy, "return_policies", counted_policies)
    monkeypatch.setattr(etsy, "get_listing", counted_get)

    report = plan_listings(_ctx(root, etsy), [LISTING, LISTING], [STAGE, EtsyMediaStage()])

    assert not report.failed
    assert counts["shipping"] == 1
    assert counts["policies"] == 1
    # One get_listing(include_images=True) per build_plan, shared by lifecycle, listing and media.
    assert counts["listing"] == 2
