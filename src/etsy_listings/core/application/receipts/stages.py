"""A receipt's stepper: its custom order's stages from photo to shipped, then, once the follow-up
owns the receipt, the follow-up's from Delivered on; a regular order's are the follow-up's."""

from __future__ import annotations

from typing import Final, Literal

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.progress import Progress, Step
from etsy_listings.core.orders.model import CustomPart
from etsy_listings.core.orders.presentation import STAGES, Presentation

StageState = Literal["done", "now", "warn", "todo", "skipped"]

_DELIVERED: Final = 2
"""Where a custom order's stages hand over to the follow-up's: Ordered and Shipped are its own."""


class Stage(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str
    state: StageState


def custom_stages(order: CustomPart, presentation: Presentation) -> list[Stage]:
    shipped = order.status in ("shipped", "closed")
    current = presentation.stage
    now: StageState = "warn" if presentation.stage_warning else "now"
    return [
        Stage(
            name=name,
            state="done"
            if index < current or (shipped and index == current)
            else "todo"
            if index > current
            else now,
        )
        for index, name in enumerate(STAGES)
    ]


def follow_up_stages(f: FollowUp, progress: Progress) -> list[Stage]:
    """Ordered, shipped and delivered, then the check-in and the review, which waits on the
    buyer once its request went out. A cancelled order stops where it was."""
    _, check_in, ask = progress.steps
    stages = [
        Stage(name="Ordered", state="done"),
        Stage(name="Shipped", state="done" if f.shipped_at else "now"),
        Stage(name="Delivered", state=_delivered(f)),
        Stage(name="Check-in", state=check_in.state),
        Stage(name="Review", state=_review(f, ask)),
    ]
    if progress.standing == "cancelled":
        return [s.model_copy(update={"state": "todo"}) if s.state == "now" else s for s in stages]
    return stages


def carried_on(custom: list[Stage], followed: list[Stage]) -> list[Stage]:
    """A shipped custom order's own stages, then its follow-up's from Delivered on."""
    return [*custom, *followed[_DELIVERED:]]


def _delivered(f: FollowUp) -> StageState:
    if f.delivered_at:
        return "done"
    return "now" if f.shipped_at else "todo"


def _review(f: FollowUp, ask: Step) -> StageState:
    if f.review:
        return "done"
    return "now" if ask.state == "done" else ask.state
