"""A receipt's order, what it is (custom or regular), its phase and how it reads in a list:
by its custom part until that ships, by its follow-up from then on and for a regular order.
Both point into the receipt's one conversation, loaded with them."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import ClassVar, Final, Literal

from etsy_listings.core.application.follow_ups.views import FollowUpView, view
from etsy_listings.core.config.settings import Settings
from etsy_listings.core.conversations.conversation import Conversation
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.follow_ups.store import follow_up_of
from etsy_listings.core.orders.model import MAX_READ_ATTEMPTS, CustomPart, Order, Status
from etsy_listings.core.orders.presentation import Group, Presentation, Tone, present
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

Phase = Literal["custom", "follow_ups"]
"""Which record a receipt is shown and acted on by: its custom order, or its follow-up."""

_AFTER_SHIPPING: Final[frozenset[Status]] = frozenset({"shipped", "closed"})
"""A custom order in one of these hands the receipt to its follow-up."""

ASKING: Final = "What was this message?"


@dataclass(frozen=True)
class Asking:
    """A seller message no turn could place: the Next card asks the seller what it was."""

    message_id: str
    text: str
    kinds: list[str]
    """What it could be, the seller's own words last."""


@dataclass(frozen=True)
class Receipt:
    receipt: int
    order: CustomPart | None
    """Its custom part: what makes the receipt custom."""
    follow_up: FollowUp
    """The one intake takes every order in with its follow-up (ADR-0070)."""
    conversation: Conversation

    @property
    def custom(self) -> bool:
        return self.order is not None

    @property
    def phase(self) -> Phase:
        """The follow-up's for a regular order and once the custom part has shipped."""
        if self.order is None or self.order.status in _AFTER_SHIPPING:
            return "follow_ups"
        return "custom"

    @property
    def buyer_first_name(self) -> str | None:
        return self.follow_up.buyer_first_name

    @property
    def asking(self) -> Asking | None:
        """The oldest seller message still unplaced after its last reading turn."""
        for turn in self.follow_up.turns("sent"):
            message = self.conversation.message(turn.message_id)
            if message is None or self.conversation.send_of(message) is not None:
                continue
            if turn.read_attempts >= MAX_READ_ATTEMPTS:
                return Asking(turn.message_id, message.text, turn.kinds)
        return None

    @property
    def conversation_id(self) -> int | None:
        if self.follow_up.conversation_id is not None:
            return self.follow_up.conversation_id
        thread = self.conversation.thread_order
        return thread.conversation_id if thread else None


def is_custom(workspace: Workspace, receipt: int) -> bool:
    return OrderStore(workspace).load(receipt) is not None


def load(workspace: Workspace, receipt: int) -> Receipt | None:
    """``None`` when the workspace has no order for the receipt."""
    order = OrderStore(workspace).load_order(receipt)
    if order is None:
        return None
    return _receipt(order, ConversationStore(workspace))


def load_all(workspace: Workspace) -> list[Receipt]:
    """Every order, by receipt number."""
    conversations = ConversationStore(workspace)
    return [_receipt(order, conversations) for order in OrderStore(workspace).all_orders()]


def _receipt(order: Order, conversations: ConversationStore) -> Receipt:
    return Receipt(
        order.receipt, order.custom, follow_up_of(order), conversations.load(order.receipt)
    )


@dataclass(frozen=True)
class CustomStatus:
    """A receipt in its custom phase, as its custom order's status reads."""

    phase: ClassVar[Phase] = "custom"
    receipt: Receipt
    order: CustomPart
    presentation: Presentation

    @property
    def group(self) -> Group:
        return "needs_you" if self.receipt.asking else self.presentation.group

    @property
    def tone(self) -> Tone:
        return self.presentation.tone

    @property
    def label(self) -> str:
        return ASKING if self.receipt.asking else self.presentation.label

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
        return "needs_you" if self.receipt.asking else self.view.progress.group

    @property
    def tone(self) -> Tone:
        return self.view.progress.tone

    @property
    def label(self) -> str:
        return ASKING if self.receipt.asking else self.view.progress.label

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
    if found.phase == "follow_ups":
        shown = view(workspace, found.follow_up, found.conversation, settings.follow_ups, now)
        return FollowUpStatus(found, shown)
    assert found.order is not None, "a receipt in its custom phase has its custom order"
    currency = workspace.defaults.etsy.currency
    presented = present(
        found.order, settings.custom_designs, shop_currency=currency, shared=found.follow_up
    )
    return CustomStatus(found, found.order, presented)


def waiting_on_seller(workspace: Workspace, *, now: datetime) -> list[ReceiptStatus]:
    """The receipts whose phase's record needs the seller: custom orders newest first, then
    follow-ups by receipt number."""
    waiting = [s for s in listed(workspace, now=now) if s.group == "needs_you"]
    custom = [s for s in waiting if isinstance(s, CustomStatus)]
    custom.sort(key=lambda s: s.receipt.follow_up.ordered_at, reverse=True)
    return [*custom, *(s for s in waiting if isinstance(s, FollowUpStatus))]
