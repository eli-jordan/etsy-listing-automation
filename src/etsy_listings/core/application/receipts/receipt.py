"""A receipt's records, what it is (custom or regular), its phase and how it reads in a list:
by its custom order until that ships, by its follow-up from then on and for a regular order.
Both records point into the receipt's one conversation, loaded with them."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import ClassVar, Final, Literal

from etsy_listings.core.application.follow_ups.views import FollowUpView, view
from etsy_listings.core.config.settings import Settings
from etsy_listings.core.conversations.conversation import Conversation
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.store import FollowUpStore
from etsy_listings.core.orders.model import CustomPart, Status
from etsy_listings.core.orders.presentation import Group, Presentation, Tone, present
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

Phase = Literal["custom", "follow_ups"]
"""Which record a receipt is shown and acted on by: its custom order, or its follow-up."""

_AFTER_SHIPPING: Final[frozenset[Status]] = frozenset({"shipped", "closed"})
"""A custom order in one of these hands the receipt to its follow-up."""


@dataclass(frozen=True)
class Receipt:
    receipt: int
    order: CustomPart | None
    """Its custom order: the one record that makes the receipt custom."""
    follow_up: FollowUp | None
    conversation: Conversation

    @property
    def custom(self) -> bool:
        return self.order is not None

    @property
    def phase(self) -> Phase:
        """The follow-up's once it exists and the custom order, if any, has shipped. The record
        that owns the phase always exists."""
        if self.follow_up is not None and (
            self.order is None or self.order.status in _AFTER_SHIPPING
        ):
            return "follow_ups"
        return "custom"

    @property
    def buyer_first_name(self) -> str | None:
        record = self.order or self.follow_up
        return record.buyer_first_name if record else None

    @property
    def conversation_id(self) -> int | None:
        if self.follow_up and self.follow_up.conversation_id is not None:
            return self.follow_up.conversation_id
        thread = self.conversation.thread_order
        return thread.conversation_id if thread else None


def is_custom(workspace: Workspace, receipt: int) -> bool:
    return OrderStore(workspace).load(receipt) is not None


def load(workspace: Workspace, receipt: int) -> Receipt | None:
    """``None`` when the workspace keeps neither record for the receipt."""
    order = OrderStore(workspace).load(receipt)
    follow_up = FollowUpStore(workspace).load(receipt)
    if order is None and follow_up is None:
        return None
    return Receipt(receipt, order, follow_up, ConversationStore(workspace).load(receipt))


def load_all(workspace: Workspace) -> list[Receipt]:
    """Every receipt with a record, by receipt number."""
    orders = {o.receipt: o for o in OrderStore(workspace).all()}
    follow_ups = {f.receipt: f for f in FollowUpStore(workspace).all()}
    conversations = ConversationStore(workspace)
    return [
        Receipt(r, orders.get(r), follow_ups.get(r), conversations.load(r))
        for r in sorted(orders | follow_ups)
    ]


@dataclass(frozen=True)
class CustomStatus:
    """A receipt in its custom phase, as its custom order's status reads."""

    phase: ClassVar[Phase] = "custom"
    receipt: Receipt
    order: CustomPart
    presentation: Presentation

    @property
    def group(self) -> Group:
        return self.presentation.group

    @property
    def tone(self) -> Tone:
        return self.presentation.tone

    @property
    def label(self) -> str:
        return self.presentation.label

    @property
    def next(self) -> str:
        return self.presentation.next.title


@dataclass(frozen=True)
class FollowUpStatus:
    """A receipt in its follow-ups phase, as its follow-up's progress reads."""

    phase: ClassVar[Phase] = "follow_ups"
    receipt: Receipt
    view: FollowUpView

    @property
    def group(self) -> Group:
        return self.view.progress.group

    @property
    def tone(self) -> Tone:
        return self.view.progress.tone

    @property
    def label(self) -> str:
        return self.view.progress.label

    @property
    def next(self) -> str:
        return self.view.progress.next


ReceiptStatus = CustomStatus | FollowUpStatus


def listed(workspace: Workspace, *, now: datetime) -> list[ReceiptStatus]:
    """Every receipt as it reads now, by receipt number."""
    settings = workspace.capture_settings()
    return [_status(workspace, settings, found, now) for found in load_all(workspace)]


def _status(
    workspace: Workspace, settings: Settings, found: Receipt, now: datetime
) -> ReceiptStatus:
    if found.phase == "follow_ups" and found.follow_up is not None:
        shown = view(workspace, found.follow_up, found.conversation, settings.follow_ups, now)
        return FollowUpStatus(found, shown)
    assert found.order is not None, "a receipt in its custom phase has its custom order"
    currency = workspace.defaults.etsy.currency
    presented = present(found.order, settings.custom_designs, shop_currency=currency)
    return CustomStatus(found, found.order, presented)


def waiting_on_seller(workspace: Workspace, *, now: datetime) -> list[ReceiptStatus]:
    """The receipts whose phase's record needs the seller: custom orders newest first, then
    follow-ups by receipt number."""
    waiting = [s for s in listed(workspace, now=now) if s.group == "needs_you"]
    custom = [s for s in waiting if isinstance(s, CustomStatus)]
    custom.sort(key=lambda s: s.order.ordered_at, reverse=True)
    return [*custom, *(s for s in waiting if isinstance(s, FollowUpStatus))]
