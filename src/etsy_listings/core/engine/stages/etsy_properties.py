"""The ``etsy_properties`` stage: a custom listing's attributes (material,
sleeve length, neckline), from its garment shape, written one by one with
``updateListingProperty`` where Printify's sync sets them for a stock listing
(ADR-0064). An attribute the profile stops naming is left on Etsy."""

from __future__ import annotations

from dataclasses import dataclass
from typing import override

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.clients.etsy.listings import AttributeWrite
from etsy_listings.core.clients.etsy.models import ListingProperty
from etsy_listings.core.engine.change import Drift, FieldChange, Verdict
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stage import Blocked, Stage, StageApplyResult
from etsy_listings.core.engine.stages import etsy_target

NO_SHOP_CONSEQUENCE = "this custom listing's attributes will not be set on Etsy"


class AppliedAttribute(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    property_id: int
    name: str
    value_ids: tuple[int, ...]
    values: tuple[str, ...]


class AppliedEtsyProperties(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    attributes: tuple[AppliedAttribute, ...]


@dataclass(frozen=True)
class EtsyPropertiesDesired:
    properties: AppliedEtsyProperties
    shop_id: int


LiveProperties = tuple[ListingProperty, ...]


class EtsyPropertiesStage(Stage[EtsyPropertiesDesired, AppliedEtsyProperties, LiveProperties]):
    name = "etsy_properties"
    local = False
    group: str | None = None
    applied_model = AppliedEtsyProperties

    @override
    def desired(
        self, ctx: RunContext, listing: str, applied: AppliedEtsyProperties | None
    ) -> EtsyPropertiesDesired | Blocked:
        del applied
        garment = etsy_target.custom_garment(ctx, listing, consequence=NO_SHOP_CONSEQUENCE)
        if isinstance(garment, Blocked):
            return garment
        attributes = tuple(
            AppliedAttribute(
                property_id=a.property_id, name=a.name, value_ids=a.value_ids, values=a.values
            )
            for a in garment.shape.attributes(garment.profile)
        )
        return EtsyPropertiesDesired(
            properties=AppliedEtsyProperties(attributes=attributes),
            shop_id=ctx.workspace.defaults.etsy.require_shop_id(),
        )

    @override
    def read_live(
        self,
        ctx: RunContext,
        listing: str,
        lock: Lockfile,
        applied: AppliedEtsyProperties | None,
    ) -> LiveProperties | None:
        del listing, applied
        listing_id = etsy_target.etsy_listing_id(lock)
        if listing_id is None:
            return None
        shop_id = ctx.workspace.defaults.etsy.require_shop_id()
        return ctx.require_etsy().get_listing_properties(shop_id, listing_id)

    @override
    def plan(
        self,
        desired: EtsyPropertiesDesired,
        applied: AppliedEtsyProperties | None,
        live: LiveProperties | None,
    ) -> Verdict:
        wanted = desired.properties
        if applied is None:
            if not wanted.attributes:
                return Verdict.no_work()
            return Verdict.work("setting the custom listing's attributes")
        changed = _changes(wanted, applied)
        if changed:
            return Verdict.work("the garment's attributes changed", changes=changed)
        found = _drift(applied, live)
        if found:
            return Verdict.work("Etsy's attributes differ from what was written", drift=found)
        return Verdict.no_work()

    @override
    def apply(
        self,
        ctx: RunContext,
        desired: EtsyPropertiesDesired,
        applied: AppliedEtsyProperties | None,
        live: LiveProperties | None,
        lock: Lockfile,
    ) -> StageApplyResult:
        del applied, live
        client = ctx.require_etsy()
        listing_id = etsy_target.require_etsy_listing_id(
            lock, to="write the custom listing's attributes"
        )
        for attribute in desired.properties.attributes:
            ctx.emit(f"setting {attribute.name} on Etsy listing {listing_id}")
            client.update_listing_property(
                desired.shop_id,
                listing_id,
                AttributeWrite(attribute.property_id, attribute.value_ids, attribute.values),
            )
        return StageApplyResult(applied=desired.properties.model_dump(mode="json"))


def _shown(properties: AppliedEtsyProperties) -> dict[str, str]:
    return {a.name: ", ".join(a.values) for a in properties.attributes}


def _changes(wanted: AppliedEtsyProperties, was: AppliedEtsyProperties) -> tuple[FieldChange, ...]:
    if wanted == was:
        return ()
    before, after = _shown(was), _shown(wanted)
    return tuple(
        FieldChange(path=f"attributes.{name}", before=before.get(name), after=after.get(name))
        for name in sorted(before.keys() | after.keys())
        if before.get(name) != after.get(name)
    ) or (FieldChange(path="attributes", before=sorted(before), after=sorted(after)),)


def _drift(was: AppliedEtsyProperties, live: LiveProperties | None) -> tuple[Drift, ...]:
    if live is None:
        return ()
    on_etsy = {p.property_id: p.value_ids for p in live}
    return tuple(
        Drift(
            path=f"attributes.{attribute.name}",
            last_applied=", ".join(attribute.values),
            live="not set" if attribute.property_id not in on_etsy else "set to other values",
        )
        for attribute in was.attributes
        if on_etsy.get(attribute.property_id) != attribute.value_ids
    )
