"""The fake buyers' conversations: what the simulator pages show, what either side sends, and
the reply clock a tester can skip ahead on."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from etsy_listings.core.application.simulator.state import (
    Sender,
    SimConversation,
    SimMessage,
    SimRecords,
    SimulatorState,
)
from etsy_listings.core.errors import MissingError, RefusedError
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.model import Status
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.orders.transitions import Deadline
from etsy_listings.core.workspace.workspace import Workspace


class NoConversationError(MissingError):
    def __init__(self, receipt: int) -> None:
        super().__init__(f"the simulator has no conversation for order {receipt}")


class EmptyMessageError(RefusedError):
    def __init__(self) -> None:
        super().__init__("a message needs words or a file")


def no_deadline(receipt: int) -> RefusedError:
    return RefusedError(f"order {receipt} has no reply deadline running")


@dataclass(frozen=True)
class OrderView:
    status: Status
    reminder: datetime | None
    print_anyway: datetime | None


@dataclass(frozen=True)
class ConversationView:
    conversation: SimConversation
    order: OrderView | None
    """None until intake has taken the purchase in."""


def conversations(workspace: Workspace, state: SimulatorState) -> list[ConversationView]:
    """Newest first, as Etsy's inbox lists them."""
    store = OrderStore(workspace)
    found = sorted(state.read().conversations, key=_latest, reverse=True)
    return [ConversationView(c, _order(store, c.receipt)) for c in found]


def _latest(conversation: SimConversation) -> datetime:
    return max([conversation.created_at, *(m.at for m in conversation.messages)])


def _order(store: OrderStore, receipt: int) -> OrderView | None:
    order = store.load_custom(receipt)
    if order is None:
        return None
    clock = order.deadlines
    return OrderView(
        status=order.status,
        reminder=clock.reminder if clock else None,
        print_anyway=clock.print_anyway if clock else None,
    )


def send(  # noqa: PLR0913 -- the conversation, who sends, what, and when
    state: SimulatorState,
    receipt: int,
    *,
    sender: Sender,
    text: str,
    files: list[tuple[bytes, str]],
    now: datetime,
) -> SimMessage:
    """A buyer's message marks the conversation unread, as Etsy does; a seller's marks it
    read. Each file is ``(bytes, suffix)``."""
    if not text.strip() and not files:
        raise EmptyMessageError
    names = [state.save_upload(data, suffix) for data, suffix in files]

    def add(records: SimRecords) -> SimMessage:
        conversation = _require(records, receipt)
        message = SimMessage(
            id=str(records.next_message), sender=sender, text=text.strip(), at=now, files=names
        )
        records.next_message += 1
        conversation.messages.append(message)
        conversation.unread = sender == "buyer"
        return message

    return state.apply(add)


def move_ship_by(
    state: SimulatorState, receipt: int, *, to: datetime, note: str, now: datetime
) -> SimMessage:
    """Etsy's *Update ship by date*: the receipt's ship-by date moves to ``to``, and the note
    goes to the buyer as the seller's message."""

    def move(records: SimRecords) -> None:
        found = next((r for r in records.receipts if r.get("receipt_id") == receipt), None)
        if found is None:
            raise MissingError(f"The simulator has no receipt {receipt}.")
        for transaction in found.get("transactions", []):
            transaction["expected_ship_date"] = int(to.timestamp())
        found["updated_timestamp"] = int(now.timestamp())

    state.apply(move)
    return send(state, receipt, sender="seller", text=note, files=[], now=now)


def mark(state: SimulatorState, receipts: list[int], *, unread: bool) -> None:
    def change(records: SimRecords) -> None:
        for receipt in receipts:
            _require(records, receipt).unread = unread

    state.apply(change)


def skip_to_next_deadline(workspace: Workspace, receipt: int, *, now: datetime) -> Deadline:
    """Moves the order's next reply deadline to just before ``now``; the deadlines job then
    acts on it as if the time had passed."""
    store = OrderStore(workspace)
    order = store.require_custom(receipt)
    clock = order.deadlines
    if clock is None:
        raise no_deadline(receipt)
    past = now - timedelta(seconds=1)
    if clock.reminder > now and transitions.allows(order, "deadline_passed reminder"):
        due: Deadline = "reminder"
        moved = clock.model_copy(update={"reminder": past})
    elif transitions.allows(order, "deadline_passed print_anyway"):
        due = "print_anyway"
        moved = clock.model_copy(
            update={"print_anyway": past, "reminder": min(clock.reminder, past)}
        )
    else:
        raise no_deadline(receipt)
    store.update_custom(receipt, lambda o: o.model_copy(update={"deadlines": moved}))
    return due


def _require(records: SimRecords, receipt: int) -> SimConversation:
    conversation = records.conversation(receipt)
    if conversation is None:
        raise NoConversationError(receipt)
    return conversation
