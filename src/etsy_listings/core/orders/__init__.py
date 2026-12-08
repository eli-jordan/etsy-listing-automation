"""Orders as workspace records (ADR-0063, ADR-0070): one per paid receipt, with a custom
order's design state in its custom part; the model, the store, the one transition table that
changes a custom part's status, and how each status reads to the seller."""

from etsy_listings.core.orders.events import EventBody, EventKind
from etsy_listings.core.orders.model import (
    SCHEMA,
    STATUSES,
    BlockCause,
    BlockedReason,
    CustomPart,
    Deadlines,
    Event,
    FollowUpPart,
    Order,
    OrderMockup,
    Parcel,
    ProofSent,
    ReceiptFields,
    Status,
    Variant,
    Version,
    VersionRole,
    new_event,
)
from etsy_listings.core.orders.store import (
    OrderNotFoundError,
    OrderStore,
    StatusWriteError,
    UnreadableOrderError,
)

__all__ = [
    "SCHEMA",
    "STATUSES",
    "BlockCause",
    "BlockedReason",
    "CustomPart",
    "Deadlines",
    "Event",
    "EventBody",
    "EventKind",
    "FollowUpPart",
    "Order",
    "OrderMockup",
    "OrderNotFoundError",
    "OrderStore",
    "Parcel",
    "ProofSent",
    "ReceiptFields",
    "Status",
    "StatusWriteError",
    "UnreadableOrderError",
    "Variant",
    "Version",
    "VersionRole",
    "new_event",
]
