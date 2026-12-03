"""Concrete stages, in pipeline order (ADR-0007: order encodes dependency).

Each stage reads what the one before it did this run: ``Publish`` mints the Etsy
listing id the Etsy stages PATCH, and ``EtsyVideos`` follows ``EtsyMedia``
because Etsy places a second video by the image count at attach time.

A custom listing has no Printify product: ``EtsyDraft`` mints its id instead,
and ``EtsyInventory``, ``EtsyProperties`` and ``EtsyPersonalization`` set what
Printify's sync would have (ADR-0064). :func:`pipeline_for` picks the list by kind."""

from __future__ import annotations

from collections.abc import Sequence

from etsy_listings.core.config.custom_listing import ListingKind
from etsy_listings.core.engine.stage import AnyStage
from etsy_listings.core.engine.stages.etsy_activate import EtsyActivateStage
from etsy_listings.core.engine.stages.etsy_draft import EtsyDraftStage
from etsy_listings.core.engine.stages.etsy_inventory import EtsyInventoryStage
from etsy_listings.core.engine.stages.etsy_listing import EtsyListingStage
from etsy_listings.core.engine.stages.etsy_media import EtsyMediaStage
from etsy_listings.core.engine.stages.etsy_personalization import EtsyPersonalizationStage
from etsy_listings.core.engine.stages.etsy_properties import EtsyPropertiesStage
from etsy_listings.core.engine.stages.etsy_videos import EtsyVideosStage
from etsy_listings.core.engine.stages.printify_product import PrintifyProductStage
from etsy_listings.core.engine.stages.publish import PublishStage
from etsy_listings.core.engine.stages.render import RenderStage

STAGES: list[AnyStage] = [
    RenderStage(),
    PrintifyProductStage(),
    PublishStage(),
    EtsyListingStage(),
    EtsyMediaStage(),
    EtsyVideosStage(),
]


def custom_stages() -> list[AnyStage]:
    """What a custom listing runs where a stock listing creates and publishes
    its Printify product."""
    return [
        EtsyDraftStage(),
        EtsyInventoryStage(),
        EtsyPropertiesStage(),
        EtsyPersonalizationStage(),
    ]


def pipeline_for(kind: ListingKind, stages: Sequence[AnyStage]) -> list[AnyStage]:
    """``stages`` for a stock listing. For a custom one, the stages both kinds
    share keep their place and instances, ``custom_stages`` take
    ``printify_product``'s, and ``publish`` goes."""
    if kind == "stock":
        return list(stages)
    pipeline: list[AnyStage] = []
    for stage in stages:
        if stage.name == PrintifyProductStage.name:
            pipeline.extend(custom_stages())
        elif stage.name != PublishStage.name:
            pipeline.append(stage)
    return pipeline


def publishing_pipeline(stages: Sequence[AnyStage] = STAGES, *, publish: bool) -> list[AnyStage]:
    pipeline = list(stages)
    if publish:
        pipeline.append(EtsyActivateStage())
    return pipeline


__all__ = [
    "STAGES",
    "EtsyActivateStage",
    "EtsyDraftStage",
    "EtsyInventoryStage",
    "EtsyListingStage",
    "EtsyMediaStage",
    "EtsyPersonalizationStage",
    "EtsyPropertiesStage",
    "EtsyVideosStage",
    "PrintifyProductStage",
    "PublishStage",
    "RenderStage",
    "custom_stages",
    "pipeline_for",
    "publishing_pipeline",
]
