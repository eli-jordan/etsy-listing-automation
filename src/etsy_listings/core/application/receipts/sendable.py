"""What the seller may send a receipt's buyer now: the one message due, every message the order
could send, and the kind the extension's panel inserts after a send button's hand-off. The
panel and the seller-message classifier both ask here, so they never disagree."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Final

from etsy_listings.core.application.orders.proofs import PROOF_KINDS
from etsy_listings.core.application.receipts.receipt import Receipt
from etsy_listings.core.config.custom_designs import (
    BuyerMessageKind,
    CustomDesignsSettings,
    as_buyer_message_kind,
)
from etsy_listings.core.config.follow_ups import (
    FOLLOW_UP_KINDS,
    FollowUpKind,
    FollowUpsSettings,
    as_follow_up_kind,
)
from etsy_listings.core.follow_ups.progress import due_message
from etsy_listings.core.follow_ups.replies import replies
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

PanelKind = BuyerMessageKind | FollowUpKind
"""A custom order's message, or a follow-up any order gets: what the panel inserts."""


@dataclass(frozen=True)
class Sendable:
    found: Receipt
    follow_ups: FollowUpsSettings
    custom: tuple[BuyerMessageKind, ...]
    """The custom messages the custom part could send: a reminder or printing notice the
    deadlines job drafted, while it still fits, before the one its status allows."""
    asked: BuyerMessageKind | None
    """:func:`asked`: it could go again, but the order doesn't call for it."""

    @property
    def could(self) -> list[PanelKind]:
        """Each message the order could send now, by its phase: the custom part's, else each
        follow-up not yet sent. Etsy's note about a new ship-by date, in either phase, only once
        the date moved: it goes out with it."""
        unsent = [k for k in FOLLOW_UP_KINDS if not self._follow_up_sent(k)]
        if self.found.follow_up.ship_by_change is None:
            unsent = [k for k in unsent if k != "ship-by-extended"]
        if self.found.phase == "custom":
            return [*self.custom, *(k for k in unsent if k == "ship-by-extended")]
        return [*unsent]

    def due(self, now: datetime) -> PanelKind | None:
        """The one message to send now, by the receipt's phase."""
        if self.found.phase == "custom":
            return self._custom_due
        return self._follow_up_due(now)

    def inserts(self, requested: PanelKind | None, now: datetime) -> PanelKind | None:
        """The kind *Insert* fills after a send button handed off ``requested``: a custom
        order's message as handed off (it may go again, as a proof after a revision does), but
        no proof without a version to attach; a follow-up until it is sent, the review request
        only when due; else the one due."""
        custom = as_buyer_message_kind(requested)
        if custom is not None and self.found.order is not None:
            proof_less = (
                custom in PROOF_KINDS and transitions.proof_version(self.found.order) is None
            )
            return None if proof_less else custom
        follow_up = as_follow_up_kind(requested)
        if follow_up is None:
            return self.due(now)
        if follow_up == "review-request" or self._follow_up_sent(follow_up):
            return self._follow_up_due(now)
        return follow_up

    def sends(self, kind: PanelKind, now: datetime) -> bool:
        """Whether ``kind`` is a message the order sends now, stricter than :meth:`inserts`: the
        extension sends an approval with nobody watching, so what has moved on since the seller
        approved it stops it."""
        if self.found.phase == "custom":
            return kind in self.custom and kind != self.asked
        return kind == self.due(now)

    @property
    def _custom_due(self) -> BuyerMessageKind | None:
        return next((kind for kind in self.custom if kind != self.asked), None)

    def _follow_up_due(self, now: datetime) -> FollowUpKind | None:
        f = self.found.follow_up
        return due_message(f, replies(f, self.found.conversation), self.follow_ups, now)

    def _follow_up_sent(self, kind: FollowUpKind) -> bool:
        return self.found.follow_up.message(kind).sent_at is not None


def sendable(workspace: Workspace, found: Receipt) -> Sendable:
    settings = workspace.capture_settings()
    return Sendable(
        found,
        settings.follow_ups,
        _custom(workspace, found, settings.custom_designs),
        asked(found, settings.custom_designs),
    )


STATUS_STAYS: Final[frozenset[BuyerMessageKind]] = frozenset(
    {"photo-request", "extra-revision-price"}
)
"""The messages whose send leaves the order's status as it is, so only the conversation says
they went."""


def asked(found: Receipt, settings: CustomDesignsSettings) -> BuyerMessageKind | None:
    """The message the order's status calls for, when the buyer has it and hasn't answered."""
    if found.order is None:
        return None
    kind = transitions.message_allowed(found.order, settings)
    if kind not in STATUS_STAYS or not found.conversation.unanswered(kind):
        return None
    return kind


def _custom(
    workspace: Workspace, found: Receipt, settings: CustomDesignsSettings
) -> tuple[BuyerMessageKind, ...]:
    order = found.order
    if order is None:
        return ()
    log = OrderLog(OrderStore(workspace).events(order.receipt))
    drafted = log.pending_draft(order.status, found.conversation)
    allowed = transitions.message_allowed(order, settings)
    kinds = (drafted.drafted if drafted else None, allowed)
    return tuple(dict.fromkeys(k for k in kinds if k is not None))
