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
from etsy_listings.core.engine.change import Drift, FieldChange
from etsy_listings.core.engine.context import RunContext
from etsy_listings.core.engine.stage import Blocked
from etsy_listings.core.engine.stages import etsy_target
from etsy_listings.core.engine.stages.etsy_write import EtsyWriteStage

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


class EtsyPropertiesStage(
    EtsyWriteStage[EtsyPropertiesDesired, AppliedEtsyProperties, LiveProperties]
):
    name = "etsy_properties"
    applied_model = AppliedEtsyProperties
    writing = "setting the custom listing's attributes"
    changed = "the garment's attributes changed"
    drifted = "Etsy's attributes differ from what was written"
    to = "write the custom listing's attributes"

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
    def read(self, ctx: RunContext, listing_id: int) -> LiveProperties:
        shop_id = ctx.workspace.defaults.etsy.require_shop_id()
        return ctx.require_etsy().get_listing_properties(shop_id, listing_id)

    @override
    def to_apply(self, desired: EtsyPropertiesDesired) -> AppliedEtsyProperties:
        return desired.properties

    @override
    def needs_first_write(self, wanted: AppliedEtsyProperties) -> bool:
        return bool(wanted.attributes)

    @override
    def changes(
        self, wanted: AppliedEtsyProperties, was: AppliedEtsyProperties
    ) -> tuple[FieldChange, ...]:
        if wanted == was:
            return ()
        before, after = _shown(was), _shown(wanted)
        return tuple(
            FieldChange(path=f"attributes.{name}", before=before.get(name), after=after.get(name))
            for name in sorted(before.keys() | after.keys())
            if before.get(name) != after.get(name)
        ) or (FieldChange(path="attributes", before=sorted(before), after=sorted(after)),)

    @override
    def drift(self, was: AppliedEtsyProperties, live: LiveProperties | None) -> tuple[Drift, ...]:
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

    @override
    def write(self, ctx: RunContext, desired: EtsyPropertiesDesired, listing_id: int) -> None:
        client = ctx.require_etsy()
        for attribute in desired.properties.attributes:
            ctx.emit(f"setting {attribute.name} on Etsy listing {listing_id}")
            client.update_listing_property(
                desired.shop_id,
                listing_id,
                AttributeWrite(attribute.property_id, attribute.value_ids, attribute.values),
            )


def _shown(properties: AppliedEtsyProperties) -> dict[str, str]:
    return {a.name: ", ".join(a.values) for a in properties.attributes}
