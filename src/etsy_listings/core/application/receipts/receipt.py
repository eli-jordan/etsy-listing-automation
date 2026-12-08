"""A receipt's order, what it is (custom or regular) and its phase: its custom part's until that
ships, its follow-up's from then on and for a regular order. Both point into the receipt's one
conversation, loaded with them."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final, Literal

from etsy_listings.core.conversations.conversation import Conversation
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.follow_ups.model import FollowUp
from etsy_listings.core.orders.model import MAX_READ_ATTEMPTS, CustomPart, Order, Status
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

Phase = Literal["custom", "follow_ups"]
"""Which record a receipt is shown and acted on by: its custom order, or its follow-up."""

_AFTER_SHIPPING: Final[frozenset[Status]] = frozenset({"shipped", "closed"})
"""A custom order in one of these hands the receipt to its follow-up."""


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
    return OrderStore(workspace).load_custom(receipt) is not None


def load(workspace: Workspace, receipt: int) -> Receipt | None:
    """``None`` when the workspace has no order for the receipt."""
    order = OrderStore(workspace).load(receipt)
    if order is None:
        return None
    return _receipt(order, ConversationStore(workspace))


def load_all(workspace: Workspace) -> list[Receipt]:
    """Every order, by receipt number."""
    conversations = ConversationStore(workspace)
    return [_receipt(order, conversations) for order in OrderStore(workspace).all()]


def _receipt(order: Order, conversations: ConversationStore) -> Receipt:
    return Receipt(
        order.receipt, order.custom, FollowUp.of(order), conversations.load(order.receipt)
    )
