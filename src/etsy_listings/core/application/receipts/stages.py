"""A receipt's stepper: its custom order's stages from photo to shipped, then, once the follow-up
owns the receipt, the follow-up's from Delivered on; a regular order's are the follow-up's."""

from __future__ import annotations

from datetime import datetime
from typing import Final, Literal, TypedDict

from pydantic import BaseModel, ConfigDict

from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.progress import Progress, Step
from etsy_listings.core.orders.model import CustomPart, ReceiptFields
from etsy_listings.core.orders.presentation import STAGES, Presentation

StageState = Literal["done", "now", "warn", "todo", "skipped"]

_DELIVERED: Final = 2
"""Where a custom order's stages hand over to the follow-up's: Ordered and Shipped are its own."""


class _Detail(TypedDict, total=False):
    note: str
    at: datetime | None


class Stage(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str
    state: StageState
    note: str | None = None
    """A few words on how the stage went, for its hover card: "Proof 2 sent", "USPS", "★★★★★"."""
    at: datetime | None = None
    """When the stage happened, when the record knows."""


def custom_stages(
    order: CustomPart, presentation: Presentation, shared: ReceiptFields
) -> list[Stage]:
    """``shared`` is the order's own fields: its parcels name the Shipped stage's carrier."""
    shipped = order.status in ("shipped", "closed")
    current = presentation.stage
    now: StageState = "warn" if presentation.stage_warning else "now"
    details = _custom_details(order, shared)
    return [
        Stage(
            name=name,
            state="done"
            if index < current or (shipped and index == current)
            else "todo"
            if index > current
            else now,
            **details.get(name, {}),
        )
        for index, name in enumerate(STAGES)
    ]


def _custom_details(order: CustomPart, shared: ReceiptFields) -> dict[str, _Detail]:
    details: dict[str, _Detail] = {}
    if order.proofs_sent:
        last = order.proofs_sent[-1]
        details["Proof"] = {"note": f"Proof {len(order.proofs_sent)} sent", "at": last.at}
    if order.printify_create_started:
        details["Printing"] = {"note": "Sent to Printify", "at": order.printify_create_started}
    if shared.parcels:
        first = shared.parcels[0]
        details["Shipped"] = {"note": first.carrier, "at": first.pushed_at or shared.shipped_at}
    return details


def follow_up_stages(f: FollowUp, progress: Progress) -> list[Stage]:
    """Ordered, shipped and delivered, then the check-in and the review, which waits on the
    buyer once its request went out. A cancelled order stops where it was."""
    _, check_in, ask = progress.steps
    stages = [
        Stage(name="Ordered", state="done", note="Paid", at=f.ordered_at),
        Stage(
            name="Shipped",
            state="done" if f.shipped_at else "now",
            note=_carrier(f),
            at=f.shipped_at,
        ),
        Stage(name="Delivered", state=_delivered(f), at=f.delivered_at),
        Stage(name="Check-in", state=check_in.state, note=check_in.note or None, at=check_in.at),
        _review_stage(f, ask),
    ]
    if progress.standing == "cancelled":
        return [s.model_copy(update={"state": "todo"}) if s.state == "now" else s for s in stages]
    return stages


def carried_on(custom: list[Stage], followed: list[Stage]) -> list[Stage]:
    """A shipped custom order's own stages, then its follow-up's from Delivered on."""
    return [*custom, *followed[_DELIVERED:]]


def _carrier(f: FollowUp) -> str | None:
    return f.parcels[0].carrier or None if f.parcels else None


def _delivered(f: FollowUp) -> StageState:
    if f.delivered_at:
        return "done"
    return "now" if f.shipped_at else "todo"


def _review_stage(f: FollowUp, ask: Step) -> Stage:
    if f.review:
        return Stage(name="Review", state="done", note="★" * f.review.rating, at=f.review.at)
    return Stage(name="Review", state=_review(f, ask), note=ask.note or None, at=ask.at)


def _review(f: FollowUp, ask: Step) -> StageState:
    if f.review:
        return "done"
    return "now" if ask.state == "done" else ask.state
