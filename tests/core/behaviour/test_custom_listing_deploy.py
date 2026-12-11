"""A ``kind: custom`` listing deploys through its own stage set (ADR-0064):
``render → etsy_draft → etsy_inventory → etsy_properties → etsy_personalization →
etsy_listing → etsy_media → etsy_videos``. No Printify product is ever made for it, so every
test here runs with no Printify client at all: a stage that reached for one
would fail with ``MissingClientError``.
"""

from __future__ import annotations

import io
import shutil
from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import yaml
from PIL import Image

from etsy_listings.core.application.deleted_on_etsy import relink_deleted
from etsy_listings.core.application.listing_reads import kind_lock
from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.listings import DraftListing
from etsy_listings.core.clients.etsy.models import Listing, ProductionPartner
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.config.media import TemplateMediaEntry
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.run import ListingOutcome, apply_listings, plan_listings
from etsy_listings.core.engine.stages.etsy_draft import EtsyDraftStage
from etsy_listings.core.engine.stages.etsy_personalization import recorded_questions
from etsy_listings.core.engine.stages.etsy_target import etsy_listing_id
from etsy_listings.core.engine.stages.printify_product import PRODUCT_ID_KEY
from etsy_listings.core.engine.stages.render import entry_image
from etsy_listings.core.errors import ConflictError
from etsy_listings.core.garment_shape.facts import COLOUR_PROPERTY, SIZE_PROPERTY
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import (
    a_lock,
    edit_garment_profile,
    edit_listing,
    set_etsy_listing_defaults,
    write_sample,
)
from tests.support.pipeline import a_deployable_context, real_stages

CUSTOM_STAGES = [
    "render",
    "etsy_draft",
    "etsy_inventory",
    "etsy_properties",
    "etsy_personalization",
    "etsy_listing",
    "etsy_media",
    "etsy_videos",
]
PARTNER = ProductionPartner(
    production_partner_id=5785693, partner_name="Monster Digital", location="Miami Gardens, FL"
)
PRINTIFY = ProductionPartner(production_partner_id=4412001, partner_name="Printify")
"""The shop's default partner, which a stock listing names."""
PHOTO = {
    "id": "photo",
    "type": "photo",
    "label": "Upload a clear photo of your pet's face",
    "required": True,
    "fills": "subject",
}
NAME = {
    "id": "name",
    "type": "text",
    "label": "Name on the shirt (optional)",
    "max_length": 12,
    "fills": "name",
}


def _custom(questions: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    return {
        "brief": "A woodcut badge of the {subject} with {name} below.",
        "questions": questions if questions is not None else [PHOTO, NAME],
    }


def _custom_context(
    root: Path,
    etsy: type[FakeEtsyListingClient] = FakeEtsyListingClient,
    partners: tuple[ProductionPartner, ...] = (PARTNER, PRINTIFY),
) -> RunContext:
    """The deployable fixture as a custom listing made by Monster Digital,
    with no Printify client, and ``etsy`` knowing the shop's ``partners``."""
    ctx = a_deployable_context(root)
    set_etsy_listing_defaults(root, who_made="someone_else", production_partner="Printify")
    write_sample(root, "s1", proofs={"v1": ("2026-12-01T10:00:00Z", (200, 40, 40))})
    edit_listing(
        root,
        kind="custom",
        custom=_custom(),
        media=[
            {"template": "flat-lay-01", "colour": colour, "sample": {"id": "s1", "proof": "v1"}}
            for colour in ("black", "blue-jean", "ivory", "moss")
        ],
    )
    base = ctx.require_etsy()
    fake = etsy(
        shipping_profiles=list(base.shipping_profiles(0)),
        policies=list(base.return_policies(0)),
        production_partners=list(partners),
    )
    workspace = Workspace.discover(root_override=root)
    return replace(ctx, workspace=workspace, printify=None, etsy=fake)


def _fake(ctx: RunContext) -> FakeEtsyListingClient:
    etsy = ctx.require_etsy()
    assert isinstance(etsy, FakeEtsyListingClient)
    return etsy


def _deployed(ctx: RunContext) -> ListingOutcome:
    outcome = apply_listings(ctx, [LISTING], real_stages()).outcomes[0]
    assert outcome.ok, outcome.error
    return outcome


def _lock(root: Path) -> Lockfile:
    lock = Lockfile.read(root / "listings" / LISTING / "state.lock.json")
    assert lock is not None
    return lock


def _working(ctx: RunContext) -> list[str]:
    planned = plan_listings(ctx, [LISTING], real_stages()).outcomes[0].planned
    assert planned is not None
    for stage_plan in planned.plan.stage_plans:
        assert stage_plan.blocked is None, (stage_plan.stage, stage_plan.blocked)
    return [stage_plan.stage for stage_plan in planned.plan.stage_plans if stage_plan.will_run]


def test_a_first_deploy_runs_the_custom_stages_in_order_and_records_the_listing_id(
    workspace_root: Path,
) -> None:
    ctx = _custom_context(workspace_root)

    outcome = _deployed(ctx)

    assert outcome.planned is not None
    assert [sp.stage for sp in outcome.planned.plan.stage_plans] == CUSTOM_STAGES
    lock = _lock(workspace_root)
    ran = [sp.stage for sp in outcome.planned.plan.stage_plans if sp.will_run]
    assert ran == CUSTOM_STAGES[:-1], "a listing with no video has no etsy_videos work"
    assert lock.stages_completed == ran
    [draft] = _fake(ctx).created_drafts
    listing_id = etsy_listing_id(lock)
    assert listing_id is not None
    listing = _fake(ctx).get_listing(listing_id)
    assert listing is not None
    assert (listing.state, listing.title) == ("draft", draft.title)
    assert draft.production_partner_id == PARTNER.production_partner_id
    [partners] = [p["production_partner_ids"] for p in _fake(ctx).updated if "title" in p]
    assert partners == [PARTNER.production_partner_id], "the provider, not the shop's default"
    assert "printify_product_id" not in lock.remote


def test_the_draft_carries_the_3_to_7_day_processing_profile(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)

    _deployed(ctx)

    [profile] = _fake(ctx).processing_profiles(0)
    assert (profile.min_processing_days, profile.max_processing_days) == (3, 7)
    assert _fake(ctx).created_drafts[0].readiness_state_id == profile.readiness_state_id


def test_the_inventory_offers_every_size_and_colour_at_the_listing_price(
    workspace_root: Path,
) -> None:
    ctx = _custom_context(workspace_root)

    _deployed(ctx)

    listing_id = etsy_listing_id(_lock(workspace_root))
    assert listing_id is not None
    products = _fake(ctx).get_listing_inventory(listing_id).products
    offers = {
        tuple(value.values[0] for value in product.property_values): product.offerings[0]
        for product in products
    }
    assert len(offers) == 4 * 6
    assert {colour for _, colour in offers} == {"Black", "Blue Jean", "Ivory", "Moss"}
    price = offers[("M", "Ivory")].price
    assert price is not None
    assert str(price.to_money()) == "349 NOK"


def test_each_size_and_colour_has_its_own_stock_price_and_sku(workspace_root: Path) -> None:
    """As on the listings Printify creates: price, quantity and SKU vary by both properties,
    so one sold-out cell doesn't empty the listing's shared stock."""
    ctx = _custom_context(workspace_root)

    _deployed(ctx)

    listing_id = etsy_listing_id(_lock(workspace_root))
    assert listing_id is not None
    inventory = _fake(ctx).get_listing_inventory(listing_id)
    both = {SIZE_PROPERTY, COLOUR_PROPERTY}
    assert set(inventory.price_on_property) == both
    assert set(inventory.quantity_on_property) == both
    assert set(inventory.sku_on_property) == both


def test_sizes_read_as_printifys_clothing_sizes_with_no_scale(workspace_root: Path) -> None:
    """As on the shop's Printify listings: buyers see "S", not the standard property's
    "S US letter"."""
    ctx = _custom_context(workspace_root)

    _deployed(ctx)

    listing_id = etsy_listing_id(_lock(workspace_root))
    assert listing_id is not None
    product = _fake(ctx).get_listing_inventory(listing_id).products[0]
    by_id = {value.property_id: value for value in product.property_values}
    assert set(by_id) == {SIZE_PROPERTY, COLOUR_PROPERTY} == {513, 514}
    assert by_id[SIZE_PROPERTY].property_name == "Clothing sizes"
    assert by_id[SIZE_PROPERTY].values[0] in {"S", "M", "L", "XL", "XXL", "XXXL"}


def _attributes(ctx: RunContext, root: Path) -> dict[str, tuple[str, ...]]:
    listing_id = etsy_listing_id(_lock(root))
    assert listing_id is not None
    names = {148789511893: "Material multi", 325502675244: "Sleeve length"}
    names[325502675262] = "Neckline"
    return {
        names.get(p.property_id, str(p.property_id)): p.values
        for p in _fake(ctx).get_listing_properties(0, listing_id)
    }


def test_the_garments_attributes_are_set_as_printify_sets_them(workspace_root: Path) -> None:
    """The fixture profile names none, so it gets Comfort Colors 1717's known ones."""
    ctx = _custom_context(workspace_root)

    _deployed(ctx)

    assert _attributes(ctx, workspace_root) == {
        "Material multi": ("Cotton",),
        "Sleeve length": ("Short sleeve",),
        "Neckline": ("Crew",),
    }
    assert {a.value_ids for _, a in _fake(ctx).property_writes} == {(102,), (2668,), (2678,)}


def test_a_profile_with_no_attributes_sets_none(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    edit_garment_profile(workspace_root, "comfort-colors-1717", etsy_attributes=[])

    _deployed(ctx)

    assert _fake(ctx).property_writes == []


def test_editing_the_profiles_attributes_plans_attributes_only(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    _deployed(ctx)
    neck = {"property_id": 325502675262, "name": "Neckline", "value_ids": [2679], "values": ["V"]}

    edit_garment_profile(workspace_root, "comfort-colors-1717", etsy_attributes=[neck])

    assert _working(ctx) == ["etsy_properties"]
    _deployed(ctx)
    assert _attributes(ctx, workspace_root)["Neckline"] == ("V",)


class _AttributeForgettingEtsy(FakeEtsyListingClient):
    def forget_attributes(self, listing_id: int) -> None:
        self._properties.pop(listing_id, None)


def test_an_attribute_gone_from_etsy_is_written_again(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root, _AttributeForgettingEtsy)
    _deployed(ctx)
    listing_id = etsy_listing_id(_lock(workspace_root))
    assert listing_id is not None
    etsy = _fake(ctx)
    assert isinstance(etsy, _AttributeForgettingEtsy)

    etsy.forget_attributes(listing_id)

    assert _working(ctx) == ["etsy_properties"]


def test_the_questions_are_written_and_their_text_recorded_per_etsy_id(
    workspace_root: Path,
) -> None:
    ctx = _custom_context(workspace_root)

    _deployed(ctx)

    listing_id = etsy_listing_id(_lock(workspace_root))
    assert listing_id is not None
    photo, name = _fake(ctx).get_personalization(listing_id)
    assert (photo.question_type, photo.question_text, photo.required) == (
        "unlabeled_upload",
        PHOTO["label"],
        True,
    )
    assert photo.max_allowed_files == 1, "Etsy refuses an upload question with no file limit"
    assert (name.question_type, name.max_allowed_characters) == ("text_input", 12)
    generated = yaml.safe_load(
        (workspace_root / "listings" / LISTING / "generated.yaml").read_text(encoding="utf-8")
    )
    assert generated["personalization"] == {
        photo.question_id: {"question": "photo", "text": PHOTO["label"]},
        name.question_id: {"question": "name", "text": NAME["label"]},
    }


def test_a_reworded_question_keeps_the_old_text_on_record(workspace_root: Path) -> None:
    """Etsy gives every question a new id on each write; an order placed
    before the rewording still names the old text (intake matches by it)."""
    ctx = _custom_context(workspace_root)
    _deployed(ctx)
    edit_listing(workspace_root, custom=_custom([{**PHOTO, "label": "Your pet's photo"}, NAME]))

    _deployed(ctx)

    generated = yaml.safe_load(
        (workspace_root / "listings" / LISTING / "generated.yaml").read_text(encoding="utf-8")
    )
    texts = sorted(entry["text"] for entry in generated["personalization"].values())
    assert texts == sorted([PHOTO["label"], NAME["label"], NAME["label"], "Your pet's photo"])


def test_a_second_deploy_with_nothing_changed_plans_nothing(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    _deployed(ctx)

    assert _working(ctx) == []


def test_editing_a_question_plans_personalization_only(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    _deployed(ctx)

    edit_listing(workspace_root, custom=_custom([PHOTO, {**NAME, "max_length": 20}]))

    assert _working(ctx) == ["etsy_personalization"]


def test_editing_prices_plans_inventory_only(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    _deployed(ctx)

    edit_listing(workspace_root, price_overrides={"black": {"S": "399 NOK"}})

    assert _working(ctx) == ["etsy_inventory"]


def test_a_second_deploy_creates_no_second_draft(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    _deployed(ctx)
    edit_listing(workspace_root, custom=_custom([PHOTO]))

    _deployed(ctx)

    assert len(_fake(ctx).created_drafts) == 1


def test_a_provider_with_no_production_partner_blocks_the_draft(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root, partners=())

    planned = plan_listings(ctx, [LISTING], real_stages()).outcomes[0].planned

    assert planned is not None
    draft = next(sp for sp in planned.plan.stage_plans if sp.stage == "etsy_draft")
    assert draft.blocked is not None
    assert "Shop Manager" in draft.blocked


def test_a_custom_listing_on_a_hoodie_is_refused_at_plan(workspace_root: Path) -> None:
    """Etsy would take it into the T-shirts category with T-shirt sizes (issue #303)."""
    ctx = _custom_context(workspace_root)
    path = workspace_root / "garment-profiles" / "comfort-colors-1717.yaml"
    profile = yaml.safe_load(path.read_text(encoding="utf-8"))
    profile["blueprint"]["title"] = "Unisex Heavy Blend Hooded Sweatshirt"
    path.write_bytes(yaml.safe_dump(profile).encode())

    planned = plan_listings(ctx, [LISTING], real_stages()).outcomes[0].planned

    assert planned is not None
    draft = next(sp for sp in planned.plan.stage_plans if sp.stage == "etsy_draft")
    assert draft.blocked is not None
    assert draft.blocked.startswith("Custom designs work on T-shirts only for now")
    assert _fake(ctx).created_drafts == []


class _PartnerDroppingEtsy(FakeEtsyListingClient):
    """Etsy accepting the partner id and leaving the draft with none."""

    def create_draft_listing(self, shop_id: int, draft: DraftListing) -> Listing:
        created = super().create_draft_listing(shop_id, draft)
        dropped = created.model_copy(update={"production_partners": ()})
        self.seed_listing(created.listing_id, **dropped.model_dump(exclude={"listing_id"}))
        return dropped


def test_a_draft_etsy_left_without_its_partner_fails_and_leaves_no_draft(
    workspace_root: Path,
) -> None:
    ctx = _custom_context(workspace_root, _PartnerDroppingEtsy)
    etsy = _fake(ctx)

    outcome = apply_listings(ctx, [LISTING], real_stages()).outcomes[0]

    assert outcome.error is not None
    assert "Monster Digital" in str(outcome.error)
    assert "production partner" in str(outcome.error)
    assert len(etsy.created_drafts) == 1
    [deleted] = etsy.deleted_listings
    assert etsy.get_listing(deleted) is None
    assert etsy_listing_id(_lock(workspace_root)) is None


class _NoDeleteScopeEtsy(_PartnerDroppingEtsy):
    """A token granted before listings_d: Etsy answers the cleanup delete with 403."""

    def delete_listing(self, listing_id: int) -> None:
        raise EtsyAuthError("Etsy refused: the token lacks listings_d")


def test_a_draft_without_its_partner_that_can_t_be_deleted_names_the_draft(
    workspace_root: Path,
) -> None:
    ctx = _custom_context(workspace_root, _NoDeleteScopeEtsy)

    outcome = apply_listings(ctx, [LISTING], real_stages()).outcomes[0]

    assert outcome.error is not None
    assert "production partner" in str(outcome.error)
    assert len(_fake(ctx).created_drafts) == 1
    assert "Delete draft" in str(outcome.error)


def test_retiring_a_live_custom_listing_deactivates_it_on_etsy(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    _deployed(ctx)
    listing_id = etsy_listing_id(_lock(workspace_root))
    assert listing_id is not None
    _fake(ctx).update_listing(0, listing_id, {"state": "active"})
    edit_listing(workspace_root, lifecycle="retired")

    _deployed(ctx)

    listing = _fake(ctx).get_listing(listing_id)
    assert listing is not None
    assert listing.state == "inactive"


def test_deleting_a_draft_custom_listing_deletes_it_on_etsy(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    _deployed(ctx)
    listing_id = etsy_listing_id(_lock(workspace_root))
    assert listing_id is not None
    edit_listing(workspace_root, lifecycle="deleted")

    outcome = _deployed(ctx)

    assert outcome.planned is not None
    [retract] = outcome.planned.plan.stage_plans
    assert retract.actions[0].description == f"DELETE Etsy listing {listing_id}"
    assert _fake(ctx).get_listing(listing_id) is None
    assert not (workspace_root / "listings" / LISTING).exists()


@pytest.mark.parametrize("kind", ["stock", "custom"])
def test_a_listing_deployed_as_one_kind_cannot_switch_to_the_other(
    workspace_root: Path, kind: str
) -> None:
    other = "custom" if kind == "stock" else "stock"
    ctx = (
        _custom_context(workspace_root)
        if kind == "custom"
        else a_deployable_context(workspace_root)
    )
    if kind == "stock":
        _deployed(ctx)
        edit_listing(workspace_root, kind=other, custom=_custom())
    else:
        _deployed(ctx)
        edit_listing(workspace_root, kind=other, custom=None)

    planned = plan_listings(ctx, [LISTING], real_stages()).outcomes[0].planned

    assert planned is not None
    assert all(sp.blocked is not None for sp in planned.plan.stage_plans)
    assert f"deployed as a {kind} listing" in (planned.plan.stage_plans[0].blocked or "")


@pytest.mark.parametrize(
    ("kind", "lock", "says"),
    [
        ("stock", None, None),
        ("stock", {"remote": {PRODUCT_ID_KEY: "p-1"}}, "new listing to design per order"),
        (
            "custom",
            {"applied": {EtsyDraftStage.name: {}}},
            "Make a new listing for one design file",
        ),
        # Switched off its deployed kind: the deploy refuses it, so the way back stays open.
        ("custom", {"remote": {PRODUCT_ID_KEY: "p-1"}}, None),
    ],
    ids=["never-deployed", "stock-deployed", "custom-deployed", "switched-off"],
)
def test_the_editor_locks_the_kind_the_listing_deployed_as(
    workspace_root: Path, kind: Any, lock: dict[str, Any] | None, says: str | None
) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    if lock is not None:
        a_lock(**lock).write(workspace.lock_file(LISTING))

    reason = kind_lock(workspace, LISTING, kind)

    assert reason is None if says is None else says in (reason or "")


def test_a_question_record_that_doesn_t_read_is_skipped_not_raised(workspace_root: Path) -> None:
    """Intake reads every custom listing's record; one bad file mustn't stop it for all."""
    workspace = Workspace.discover(root_override=workspace_root)
    workspace.generated_file(LISTING).write_bytes(b"questions: [unclosed")

    assert recorded_questions(workspace, LISTING) == {}


class _DeletedListingEtsy(FakeEtsyListingClient):
    """Etsy after the seller deleted the draft there: every read of it is a 404."""

    def get_listing_inventory(self, listing_id: int) -> Any:
        if self.get_listing(listing_id) is None:
            raise EtsyApiError(404, error="Listing not found")
        return super().get_listing_inventory(listing_id)


def _deleted_on_etsy(workspace_root: Path) -> tuple[RunContext, int]:
    ctx = _custom_context(workspace_root, etsy=_DeletedListingEtsy)
    _deployed(ctx)
    listing_id = etsy_listing_id(_lock(workspace_root))
    assert listing_id is not None
    _fake(ctx).delete_listing(listing_id)
    return ctx, listing_id


def test_a_draft_deleted_on_etsy_is_named_at_plan_instead_of_a_404(workspace_root: Path) -> None:
    ctx, _ = _deleted_on_etsy(workspace_root)

    planned = plan_listings(ctx, [LISTING], real_stages()).outcomes[0].planned

    assert planned is not None
    blocked = {sp.blocked for sp in planned.plan.stage_plans}
    assert len(blocked) == 1
    [message] = blocked
    assert message is not None
    assert message.startswith("This listing was deleted on Etsy.")
    assert not any(sp.will_run for sp in planned.plan.stage_plans)


def test_create_it_again_makes_a_new_draft_on_the_next_deploy(workspace_root: Path) -> None:
    ctx, gone = _deleted_on_etsy(workspace_root)

    relink_deleted(ctx.workspace, LISTING, _fake(ctx), "recreate")
    assert "etsy_listing_id" not in _lock(workspace_root).remote
    _deployed(ctx)

    again = etsy_listing_id(_lock(workspace_root))
    assert again is not None
    assert again != gone
    assert len(_fake(ctx).created_drafts) == 2


def test_unlink_leaves_the_listing_undeployed_with_no_etsy_ids(workspace_root: Path) -> None:
    ctx, _ = _deleted_on_etsy(workspace_root)

    relink_deleted(ctx.workspace, LISTING, _fake(ctx), "unlink")

    assert not ctx.workspace.lock_file(LISTING).exists()
    assert ctx.workspace.load_listing(LISTING).kind == "custom"
    assert len(_fake(ctx).created_drafts) == 1, "nothing happens until the next deploy"


def test_a_listing_etsy_still_has_cannot_be_recreated_or_unlinked(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    _deployed(ctx)

    with pytest.raises(ConflictError, match="has no Etsy listing that was deleted on"):
        relink_deleted(ctx.workspace, LISTING, _fake(ctx), "recreate")

    assert etsy_listing_id(_lock(workspace_root)) is not None


BLUE = (40, 40, 200)


def _mockups(*samples: str) -> list[dict[str, Any]]:
    return [
        {"template": "flat-lay-01", "colour": colour, "sample": {"id": sample, "proof": "v1"}}
        for colour, sample in zip(("black", "blue-jean", "ivory", "moss"), samples, strict=True)
    ]


def _ink(png: bytes) -> str:
    """Which proof's ink the picture shows: only the red one's, only the blue one's, or both."""
    pixels = np.asarray(Image.open(io.BytesIO(png)).convert("RGB")).astype(np.int32)
    red = bool(((pixels[..., 0] - pixels[..., 2]) > 80).any())
    blue = bool(((pixels[..., 2] - pixels[..., 0]) > 80).any())
    return {(True, False): "red", (False, True): "blue"}.get((red, blue), "both or neither")


def test_each_mockup_uploads_the_proof_of_the_sample_it_chose(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    write_sample(workspace_root, "s2", proofs={"v1": ("2026-12-02T10:00:00Z", BLUE)})
    edit_listing(workspace_root, media=_mockups("s1", "s2", "s1", "s2"))

    _deployed(ctx)

    assert [_ink(upload) for upload in _fake(ctx).uploads] == ["red", "blue", "red", "blue"]


def test_switching_a_mockups_sample_renders_and_uploads_that_image_again(
    workspace_root: Path,
) -> None:
    ctx = _custom_context(workspace_root)
    write_sample(workspace_root, "s2", proofs={"v1": ("2026-12-02T10:00:00Z", BLUE)})
    _deployed(ctx)
    uploaded = len(_fake(ctx).uploads)

    edit_listing(workspace_root, media=_mockups("s2", "s1", "s1", "s1"))

    assert _working(ctx) == ["render", "etsy_media"]
    _deployed(ctx)
    [again] = _fake(ctx).uploads[uploaded:]
    assert _ink(again) == "blue"


def test_a_mockup_whose_sample_was_removed_blocks_the_render(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    write_sample(workspace_root, "s2", proofs={"v1": ("2026-12-02T10:00:00Z", BLUE)})
    shutil.rmtree(workspace_root / "listings" / LISTING / "samples" / "s1")

    planned = plan_listings(ctx, [LISTING], real_stages()).outcomes[0].planned
    assert planned is not None
    [render] = [plan for plan in planned.plan.stage_plans if plan.stage == "render"]
    assert render.blocked is not None
    assert "Image 1: sample s1 was removed" in render.blocked


# Each gallery entry is its own image (spec; technical design, *Render*).


def _black(sample: str) -> dict[str, Any]:
    return {"template": "flat-lay-01", "colour": "black", "sample": {"id": sample, "proof": "v1"}}


def _rendered_scenes(root: Path) -> list[str]:
    return list(_lock(root).applied["render"]["scenes"])


def _live_image_ids(ctx: RunContext) -> list[int]:
    lock = _lock(ctx.workspace.root)
    listing_id = etsy_listing_id(lock)
    assert listing_id is not None
    live = _fake(ctx).get_listing(listing_id, include_images=True)
    assert live is not None
    return [image.listing_image_id for image in sorted(live.images, key=lambda i: i.rank or 0)]


def test_two_mockups_of_one_scene_with_different_samples_render_and_upload_apart(
    workspace_root: Path,
) -> None:
    ctx = _custom_context(workspace_root)
    write_sample(workspace_root, "s2", proofs={"v1": ("2026-12-02T10:00:00Z", BLUE)})
    edit_listing(workspace_root, media=[_black("s1"), _black("s2")])

    _deployed(ctx)

    assert _rendered_scenes(workspace_root) == [
        "flat-lay-01/black/s1-v1",
        "flat-lay-01/black/s2-v1",
    ]
    assert [_ink(upload) for upload in _fake(ctx).uploads] == ["red", "blue"]


def test_two_identical_mockups_share_one_render(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    edit_listing(workspace_root, media=[_black("s1"), _black("s1")])

    _deployed(ctx)

    assert _rendered_scenes(workspace_root) == ["flat-lay-01/black/s1-v1"]
    assert [_ink(upload) for upload in _fake(ctx).uploads] == ["red", "red"]


def test_changing_one_mockups_sample_replaces_only_its_etsy_image_in_place(
    workspace_root: Path,
) -> None:
    ctx = _custom_context(workspace_root)
    write_sample(workspace_root, "s2", proofs={"v1": ("2026-12-02T10:00:00Z", BLUE)})
    edit_listing(workspace_root, media=[_black("s1"), _black("s1")])
    _deployed(ctx)
    first, second = _live_image_ids(ctx)
    uploaded = len(_fake(ctx).uploads)

    media = yaml.safe_load((workspace_root / "listings" / LISTING / "listing.yaml").read_bytes())[
        "media"
    ]
    media[1]["sample"] = {"id": "s2", "proof": "v1"}
    edit_listing(workspace_root, media=media)
    _deployed(ctx)

    [again] = _fake(ctx).uploads[uploaded:]
    assert _ink(again) == "blue"
    kept, replaced = _live_image_ids(ctx)
    assert kept == first
    assert replaced != second


# An overlaid entry's Etsy image is its overlays' output (technical design, *Render*).

PET_PHOTO = Path(__file__).parents[2] / "fixtures" / "render" / "pet-photo.png"


def _with_polaroid(caption: str) -> dict[str, Any]:
    polaroid = {"type": "polaroid", "image": {"sample_photo": "s1"}, "caption": caption}
    return {**_black("s1"), "overlays": [polaroid]}


def _entry_file(ctx: RunContext, position: int) -> bytes:
    listing = ctx.workspace.load_listing(LISTING)
    entry = listing.media[position]
    assert isinstance(entry, TemplateMediaEntry)
    return entry_image(ctx.workspace, LISTING, listing, entry).read_bytes()


def test_an_overlaid_mockup_uploads_its_overlays_output(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    write_sample(
        workspace_root,
        "s1",
        proofs={"v1": ("2026-12-01T10:00:00Z", (200, 40, 40))},
        photo=PET_PHOTO,
    )
    edit_listing(workspace_root, media=[_black("s1"), _with_polaroid("your photo")])

    _deployed(ctx)

    plain, overlaid = _fake(ctx).uploads
    assert plain == _entry_file(ctx, 0)
    assert overlaid == _entry_file(ctx, 1)
    assert overlaid != plain


def test_a_changed_overlay_replaces_its_etsy_image_in_place(workspace_root: Path) -> None:
    ctx = _custom_context(workspace_root)
    write_sample(
        workspace_root,
        "s1",
        proofs={"v1": ("2026-12-01T10:00:00Z", (200, 40, 40))},
        photo=PET_PHOTO,
    )
    edit_listing(workspace_root, media=[_black("s1"), _with_polaroid("your photo")])
    _deployed(ctx)
    first, second = _live_image_ids(ctx)
    uploaded = len(_fake(ctx).uploads)

    edit_listing(workspace_root, media=[_black("s1"), _with_polaroid("your pet")])
    _deployed(ctx)

    [again] = _fake(ctx).uploads[uploaded:]
    assert again == _entry_file(ctx, 1)
    kept, replaced = _live_image_ids(ctx)
    assert kept == first
    assert replaced != second
