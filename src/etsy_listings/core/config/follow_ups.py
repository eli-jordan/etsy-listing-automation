"""``settings.yaml``'s ``follow_ups:`` section: whether each of the three messages every Etsy
order gets after it ships is sent, the check-in's delay and the signature (order follow-ups spec,
*Settings*), and which ``common-copy/`` file each one's text comes from
(``follow_ups.templates``)."""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Final, Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, field_validator

FollowUpKind = Literal["shipped", "delivered", "review-request"]
"""In the order a buyer meets them: the parcel is on its way, a check-in once it arrives, and a
review request after a happy reply."""

FOLLOW_UP_KINDS: Final[tuple[FollowUpKind, ...]] = get_args(FollowUpKind)


def as_follow_up_kind(kind: str | None) -> FollowUpKind | None:
    """``kind`` when it names a follow-up, else ``None``."""
    return next((known for known in FOLLOW_UP_KINDS if known == kind), None)


FOLLOW_UP_TITLES: Final[dict[FollowUpKind, str]] = {
    "shipped": "Shipped",
    "delivered": "Delivered check-in",
    "review-request": "Review request",
}

SHIPPED_TOO_LATE: Final = timedelta(days=3)
"""A shipment first seen later than this after it shipped gets no shipped message: the parcel
may already be there, and Etsy emailed the tracking at the time."""
DELIVERED_TOO_LATE: Final = timedelta(days=10)
"""A delivery first seen later than this after it arrived gets no check-in."""
REPLY_WAIT: Final = timedelta(days=14)
"""A check-in with no reply for this long is done: the buyer chose not to answer."""
DELIVERY_WAIT: Final = timedelta(days=45)
"""A shipment Printify never reports delivered stops waiting after this."""

FOLLOW_UP_PLACEHOLDERS: Final[dict[str, str]] = {
    "buyer_first_name": "Buyer's first name",
    "product": "Product",
    "tracking_url": "Tracking link",
    "tracking_number": "Tracking number",
    "carrier": "Carrier",
    "review_url": "Review link",
    "shop_name": "Shop name",
    "signature": "Your name",
}
"""Every placeholder a follow-up may use, with the label the Messages tab shows."""

PLACEHOLDER_PATTERN: Final = re.compile(r"\{([a-z_][a-z0-9_]*)\}")


def _absent_is_empty(value: object) -> object:
    return {} if value is None else value


class FollowUpMessage(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, use_attribute_docstrings=True)

    send: bool = True
    """Off, the message is never offered."""
    ref: str | None = None
    """The ``common-copy/`` file its text comes from; ``None`` uses
    ``common-copy/follow_up_messages/<kind>.md``."""

    @field_validator("ref")
    @classmethod
    def _common_copy_file(cls, ref: str | None) -> str | None:
        if ref is not None and not (ref.startswith("common-copy/") and ref.endswith(".md")):
            raise ValueError("a follow-up's text comes from a common-copy/ .md file")
        return ref


class DeliveredMessage(FollowUpMessage):
    after_days: int = Field(1, ge=0, le=7)
    """Days after delivery before the check-in is offered, so the buyer has tried it on."""


class FollowUpsSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, use_attribute_docstrings=True)

    shipped: FollowUpMessage = Field(default_factory=FollowUpMessage)
    delivered: DeliveredMessage = Field(default_factory=DeliveredMessage)
    review_request: FollowUpMessage = Field(default_factory=FollowUpMessage)
    signature: str | None = None
    """``{signature}``: the name the messages are signed with. Empty, its line is left out."""

    _shipped_absent = field_validator("shipped", mode="before")(_absent_is_empty)
    _delivered_absent = field_validator("delivered", mode="before")(_absent_is_empty)
    _review_absent = field_validator("review_request", mode="before")(_absent_is_empty)

    def message(self, kind: FollowUpKind) -> FollowUpMessage:
        if kind == "shipped":
            return self.shipped
        if kind == "delivered":
            return self.delivered
        return self.review_request
