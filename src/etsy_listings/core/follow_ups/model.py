"""One Etsy order's follow-ups: what the app knows of its shipping, delivery, the buyer's reply
and review, and which of the three messages went out (order follow-ups spec, *Model*).

``FollowUp`` is how the follow-ups read an order (ADR-0070): its shared fields and its
``follow_up`` part, taken with :meth:`FollowUp.of` and put back with :meth:`FollowUp.onto`;
``OrderStore`` writes the order. Its parts' models are the order's (``core/orders/model.py``).
The buyer's replies and the messages' words are the receipt's conversation's
(``core/conversations``), which the follow-up points into by Etsy message id.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Final

from pydantic import ConfigDict, Field

from etsy_listings.core.config.follow_ups import FollowUpKind
from etsy_listings.core.conversations.model import FollowUpReading
from etsy_listings.core.orders.model import (
    FollowUpPart,
    Item,
    Order,
    Parcel,
    ReceiptFields,
    ReplyTurn,
    Review,
    SentOrSkipped,
    SkipReason,
)

SCHEMA = 2

Reading = FollowUpReading

__all__ = [
    "SCHEMA",
    "FollowUp",
    "Item",
    "Parcel",
    "Reading",
    "ReplyTurn",
    "Review",
    "SentOrSkipped",
    "SkipReason",
    "on_follow_up",
]

_SHARED: Final = tuple(ReceiptFields.model_fields)
"""The order's own fields a follow-up reads: the receipt, its buyer, items, parcels and dates."""
_PART: Final = tuple(FollowUpPart.model_fields)


class FollowUp(ReceiptFields, FollowUpPart):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)

    schema_version: int = Field(SCHEMA, alias="schema")

    @classmethod
    def of(cls, order: Order) -> FollowUp:
        fields = {name: getattr(order, name) for name in _SHARED}
        part = {name: getattr(order.follow_up, name) for name in _PART}
        return cls(**fields, **part)

    def onto(self, order: Order | None) -> Order:
        """The order with this follow-up's fields and part, its custom part kept; a new regular
        order when there is none."""
        shared = {name: getattr(self, name) for name in _SHARED}
        part = FollowUpPart(**{name: getattr(self, name) for name in _PART})
        if order is None:
            return Order(**shared, follow_up=part)
        return order.model_copy(update={**shared, "follow_up": part})

    def message(self, kind: FollowUpKind) -> SentOrSkipped:
        return self.messages.get(kind) or SentOrSkipped()

    def with_message(self, kind: FollowUpKind, state: SentOrSkipped) -> FollowUp:
        return self.model_copy(update={"messages": {**self.messages, kind: state}})

    @property
    def transaction_ids(self) -> frozenset[int]:
        return frozenset(item.transaction_id for item in self.items)


def on_follow_up(change: Callable[[FollowUp], FollowUp]) -> Callable[[Order], Order]:
    """``change`` as a change of the order, for ``OrderStore.update``."""
    return lambda order: change(FollowUp.of(order)).onto(order)
