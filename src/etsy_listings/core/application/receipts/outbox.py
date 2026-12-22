"""The messages the seller approved on the order's timeline, one per receipt, for the extension
to send on Etsy: ``approved → sending → sent | retrying | failed`` (ADR-0079).

Only an approved message the order still sends can be claimed, and the extension claims before
it presses Send, so a message never goes twice."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
from functools import partial
from typing import Final, Literal

from pydantic import BaseModel

from etsy_listings.core.application.orders import ship_by
from etsy_listings.core.application.orders.proofs import Sent
from etsy_listings.core.application.receipts import send_watch, sent
from etsy_listings.core.application.receipts.receipt import Receipt, load
from etsy_listings.core.application.receipts.sendable import PanelKind, sendable
from etsy_listings.core.conversations import Conversation, ConversationStore
from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.orders.events import Changed
from etsy_listings.core.orders.model import new_event
from etsy_listings.core.orders.store import OrderNotFoundError, OrderStore
from etsy_listings.core.workspace.sqlite import KV_EXTENSION_SEEN, KV_OUTBOX
from etsy_listings.core.workspace.state_kv import KvStore
from etsy_listings.core.workspace.workspace import Workspace

OnItsWay = Literal["approved", "sending", "retrying", "failed"]
OutboxState = OnItsWay | Literal["sent"]

SHIP_BY: Final[PanelKind] = "ship-by-extended"
CLAIM_TIMEOUT: Final = timedelta(minutes=5)
"""A claim with no report by then shows as *couldn't confirm*: the tab closed, Chrome quit or the
PC slept mid-send, and Etsy may have taken it."""
ONLINE_WITHIN: Final = timedelta(minutes=3)
"""Three missed one-minute polls: the extension is offline."""
KEEP_SENT: Final = timedelta(days=30)
UNCONFIRMED: Final = "Couldn't confirm it went: check the conversation before trying again."
RETRY_FIRST: Final = timedelta(minutes=1)
"""The first retry's wait; each one after waits twice as long as the last."""
RETRY_FOR: Final = timedelta(minutes=30)
"""From the first failure: the last retry goes then, and a failure after it is given up."""
CONFIRM_WITHIN: Final = timedelta(hours=1)
"""A send the tab couldn't read back is watched for this long; one the conversation still
doesn't show then waits for the seller to check it."""
UNSEEN: Final = "Sent, but Etsy's conversation doesn't show it: check it before trying again."


class Outgoing(BaseModel):
    receipt: int
    kind: PanelKind
    text: str
    """The words approved, the seller's edits included; empty only for a new ship-by date
    whose note is off, which leaves Etsy's own."""
    ship_by_to: datetime | None = None
    """The new ship-by date a ``ship-by-extended`` note goes with."""
    state: OutboxState = "approved"
    approved_at: datetime
    claimed_at: datetime | None = None
    sent_at: datetime | None = None
    message_id: str | None = None
    """The message the extension read back; ``None`` for a ship-by date, whose note Etsy
    posts."""
    failed_at: datetime | None = None
    error: str | None = None
    maybe_sent: bool = False
    """Failed after the press: Etsy may have taken it."""
    attempts: int = 0
    """Failed tries since the approval."""
    first_failed_at: datetime | None = None
    retry_at: datetime | None = None
    """When a ``retrying`` message goes back to the extension."""
    put_aside: bool = False
    """A send never read back that the seller settled themselves."""

    def shown(self, now: datetime) -> Outgoing:
        """A claim past :data:`CLAIM_TIMEOUT` with no report reads as failed, maybe sent."""
        if self.state != "sending" or self.claimed_at is None:
            return self
        if now - self.claimed_at < CLAIM_TIMEOUT:
            return self
        return self.model_copy(
            update={
                "state": "failed",
                "failed_at": self.claimed_at + CLAIM_TIMEOUT,
                "error": UNCONFIRMED,
                "maybe_sent": True,
                "retry_at": None,
            }
        )


class _Outbox(BaseModel):
    outgoing: list[Outgoing] = []


class _Seen(BaseModel):
    at: datetime


_STORE = KvStore(KV_OUTBOX, _Outbox, warn="no approved messages are known")
_SEEN = KvStore(KV_EXTENSION_SEEN, _Seen)


class Delivered(BaseModel):
    """A message the extension sent: its timeline entry says when it was approved and sent."""

    message_id: str
    approved_at: datetime
    sent_at: datetime


def approve(  # noqa: PLR0913 -- the message, and the date a ship-by note goes with
    workspace: Workspace,
    receipt: int,
    kind: PanelKind,
    text: str,
    *,
    ship_by_to: datetime | None = None,
    now: datetime,
) -> Outgoing:
    """The seller approves ``text`` as the order's ``kind``: one the order could send now, or
    the note with a new ship-by date Etsy would take. A message still waiting is replaced; one
    the extension is sending isn't."""
    found = _found(workspace, receipt)
    record = Outgoing(
        receipt=receipt,
        kind=kind,
        text=text.strip(),
        ship_by_to=ship_by_to if kind == SHIP_BY else None,
        approved_at=now,
    )
    _check(workspace, found, record, now)

    def put(box: _Outbox) -> _Outbox:
        current = _of(box, receipt)
        if current is not None and current.shown(now).state == "sending":
            raise ConflictError("The extension is sending this order's message now.")
        return _with(box, record, now)

    _change(workspace, receipt, put, now)
    return record


def _check(workspace: Workspace, found: Receipt, record: Outgoing, now: datetime) -> None:
    kind = record.kind
    if kind == SHIP_BY:
        if record.ship_by_to is None:
            raise RefusedError("Pick the new ship-by date the note goes with.")
        ship_by.check_move(workspace, found.receipt, record.ship_by_to)
        return
    if not record.text:
        raise RefusedError("The message is empty.")
    if sendable(workspace, found).inserts(kind, now) != kind:
        raise RefusedError(f"This order has no {sent.label(kind).lower()} to send now.")


def cancel(workspace: Workspace, receipt: int, *, now: datetime) -> None:
    """The approval is withdrawn, or a failure put aside; a message the extension is sending
    can't be."""
    _found(workspace, receipt)

    def drop(box: _Outbox) -> _Outbox:
        current = _of(box, receipt)
        if current is not None and current.shown(now).state == "sending":
            raise ConflictError("The extension is sending this order's message now.")
        return _settled(box, receipt)

    _change(workspace, receipt, drop, now)


def _settled(box: _Outbox, receipt: int) -> _Outbox:
    """The receipt's message on its way dropped; a send never read back is put aside, so what
    was sent stays on record."""
    current = _of(box, receipt)
    if current is None or current.state != "sent":
        return _without(box, receipt)
    aside = current.model_copy(update={"put_aside": True})
    return _Outbox(outgoing=[aside if o is current else o for o in box.outgoing])


def approved(workspace: Workspace, *, now: datetime) -> list[Outgoing]:
    """What the extension sends next, oldest approval first: approved, or a retry that is due."""
    box = _STORE.read(workspace, _Outbox())
    return sorted((o for o in box.outgoing if _claimable(o, now)), key=lambda o: o.approved_at)


def _claimable(record: Outgoing, now: datetime) -> bool:
    if record.state == "retrying":
        return record.retry_at is not None and record.retry_at <= now
    return record.state == "approved"


def claim(workspace: Workspace, receipt: int, *, now: datetime) -> Outgoing:
    """The extension starts sending: refused unless the message is still approved, or a retry is
    due, so a second Chrome or a repeated poll never sends it twice. An approval the order no
    longer sends (the seller sent it by hand, and its read placed it) goes instead."""
    current = _of(_STORE.read(workspace, _Outbox()), receipt)
    if current is not None and _claimable(current, now) and not _due(workspace, current, now):
        withdraw(workspace, receipt, current.kind, now=now)

    def take(box: _Outbox) -> _Outbox:
        current = _of(box, receipt)
        if current is None or not _claimable(current, now):
            raise ConflictError("This order has no approved message due to send.")
        taken = current.model_copy(update={"state": "sending", "claimed_at": now, "retry_at": None})
        return _with(box, taken, now)

    claimed = _of(_change(workspace, receipt, take, now), receipt)
    assert claimed is not None, "the claim just stored it"
    return claimed


def _due(workspace: Workspace, record: Outgoing, now: datetime) -> bool:
    try:
        _check(workspace, _found(workspace, record.receipt), record, now)
    except RefusedError:
        return False
    return True


def withdraw(workspace: Workspace, receipt: int, kind: PanelKind, *, now: datetime) -> None:
    """The order's ``kind`` went some other way (sent by hand, skipped, the date moved on Etsy):
    its approval waiting, or failed, goes. One the extension is sending stays."""

    def settled(box: _Outbox) -> bool:
        current = _of(box, receipt)
        return current is not None and current.kind == kind and _waiting(current, now)

    if settled(_STORE.read(workspace, _Outbox())):
        _change(
            workspace, receipt, lambda box: _settled(box, receipt) if settled(box) else box, now
        )


def _waiting(record: Outgoing, now: datetime) -> bool:
    """Not being sent: approved, retrying or failed, or sent and not put aside."""
    state = record.shown(now).state
    return state != "sending" and not (state == "sent" and record.put_aside)


def report_sent(
    workspace: Workspace, receipt: int, message: sent.SellerMessage | None, *, now: datetime
) -> Sent | None:
    """The extension read the message back from the conversation (``message``): the approved
    kind moves the order as any send would (ADR-0070). Without one (a ship-by date Etsy took, a
    first message whose conversation the tab didn't show) the conversation is checked each
    minute, and its read places the message. A report after the claim timed out still counts.
    ``None`` when no message was read back."""
    current = _claimed(workspace, receipt)
    placed = None
    if current.kind == SHIP_BY:
        assert current.ship_by_to is not None, "a ship-by note is approved with its date"
        ship_by.record_extension(workspace, receipt, current.ship_by_to, at=now)
    if message is not None and current.kind != SHIP_BY:
        placed = sent.place(
            workspace, receipt, message, inserted=current.kind, reported=True, at=now, approved=True
        )
    if message is None:
        send_watch.watch_send(workspace, receipt, now=now, watch_for=CONFIRM_WITHIN)
    done = current.model_copy(
        update={
            "state": "sent",
            "sent_at": now,
            "message_id": message.message_id if message else None,
            "failed_at": None,
            "error": None,
            "maybe_sent": False,
            "retry_at": None,
        }
    )
    _change(workspace, receipt, lambda box: _with(box, done, now), now)
    return placed


def report_failed(
    workspace: Workspace, receipt: int, error: str, *, maybe_sent: bool, now: datetime
) -> Outgoing:
    """The extension couldn't send it, in Etsy's words where it had some: it goes back to the
    extension after doubling gaps for :data:`RETRY_FOR`, then waits for the seller. ``maybe_sent``
    when it pressed Send but read nothing back, which is never retried: Etsy may have it."""
    current = _claimed(workspace, receipt)
    attempts = current.attempts + 1
    first = current.first_failed_at or now
    retry_at = None if maybe_sent else _retry_at(attempts, first, now)
    failed = current.model_copy(
        update={
            "state": "failed" if retry_at is None else "retrying",
            "failed_at": now,
            "error": error,
            "maybe_sent": maybe_sent,
            "attempts": attempts,
            "first_failed_at": first,
            "retry_at": retry_at,
        }
    )
    _change(workspace, receipt, lambda box: _with(box, failed, now), now)
    return failed


def _retry_at(attempts: int, first: datetime, now: datetime) -> datetime | None:
    """:data:`RETRY_FIRST`, doubled for each failure before, and never past
    :data:`RETRY_FOR`; ``None`` once that has passed."""
    last = first + RETRY_FOR
    if now >= last:
        return None
    wait: timedelta = RETRY_FIRST * 2 ** (attempts - 1)
    return min(now + wait, last)


def _claimed(workspace: Workspace, receipt: int) -> Outgoing:
    current = _of(_STORE.read(workspace, _Outbox()), receipt)
    if current is None or current.state not in ("sending", "failed"):
        raise ConflictError("This order's message wasn't claimed for sending.")
    return current


def outgoing(workspace: Workspace, receipt: int, *, now: datetime) -> Outgoing | None:
    """The order's message on its way: approved, sending or failed, or sent and not yet read
    into the conversation."""
    current = _of(_STORE.read(workspace, _Outbox()), receipt)
    if current is None:
        return None
    return _as_now(current, lambda: ConversationStore(workspace).load(receipt), now)


def _as_now(
    record: Outgoing, conversation: Callable[[], Conversation], now: datetime
) -> Outgoing | None:
    """``record`` as the seller sees it now; ``None`` once it's read into the conversation or
    put aside. A send unread after :data:`CONFIRM_WITHIN` waits for the seller."""
    if record.state != "sent":
        return record.shown(now)
    if record.put_aside or _read_back(conversation(), record):
        return None
    if record.sent_at is None or now - record.sent_at < CONFIRM_WITHIN:
        return record
    return record.model_copy(
        update={
            "state": "failed",
            "failed_at": record.sent_at + CONFIRM_WITHIN,
            "error": UNSEEN,
            "maybe_sent": True,
        }
    )


def _read_back(conversation: Conversation, record: Outgoing) -> bool:
    if record.message_id is not None:
        return conversation.known(record.message_id)
    return _read_as(conversation, record) is not None


def _read_as(conversation: Conversation, record: Outgoing) -> str | None:
    """The seller message a send with nothing read back became: the first read after it, the
    one with its words if there are several."""
    sent_at = record.sent_at or record.approved_at
    after = [
        m for m in conversation.messages() if m.sender == "seller" and m.recorded_at >= sent_at
    ]
    worded = [m for m in after if " ".join(m.text.split()) == " ".join(record.text.split())]
    found = worded or after
    return found[0].message_id if found else None


def state(workspace: Workspace, *, now: datetime) -> dict[int, OutboxState]:
    """Each order's message on its way, for the Orders list: one sent shows until it's read
    into the conversation."""
    return {receipt: o.state for receipt, o in _current(workspace, now).items()}


def on_its_way(workspace: Workspace, *, now: datetime) -> dict[int, Outgoing]:
    """Each order's approved message that needs nothing more from the seller: approved,
    sending, retrying, or sent and not yet read into the conversation."""
    return {r: o for r, o in _current(workspace, now).items() if o.state != "failed"}


def _current(workspace: Workspace, now: datetime) -> dict[int, Outgoing]:
    """Each order's latest message, as the seller sees it now."""
    box = _STORE.read(workspace, _Outbox())
    conversations = ConversationStore(workspace)
    shown: dict[int, Outgoing] = {}
    for receipt in dict.fromkeys(o.receipt for o in box.outgoing):
        record = _of(box, receipt)
        assert record is not None, "the box holds one for this receipt"
        found = _as_now(record, partial(conversations.load, receipt), now)
        if found is not None:
            shown[receipt] = found
    return shown


def given_up(workspace: Workspace, *, now: datetime) -> frozenset[int]:
    """The orders whose message failed for good: the seller decides what happens to it."""
    return frozenset(r for r, o in _current(workspace, now).items() if o.state == "failed")


def delivered(workspace: Workspace, receipt: int) -> list[Delivered]:
    """The order's sends, each with the message it became once that is read."""
    box = _STORE.read(workspace, _Outbox())
    conversation = ConversationStore(workspace).load(receipt)
    shown: list[Delivered] = []
    for o in box.outgoing:
        if o.receipt != receipt or o.sent_at is None:
            continue
        message_id = o.message_id or _read_as(conversation, o)
        if message_id is not None:
            shown.append(
                Delivered(message_id=message_id, approved_at=o.approved_at, sent_at=o.sent_at)
            )
    return shown


def seen(workspace: Workspace, *, now: datetime) -> None:
    """The extension polled."""
    _SEEN.write(workspace, _Seen(at=now), updated_at=now)


def last_seen(workspace: Workspace) -> datetime | None:
    found = _SEEN.read_or_none(workspace)
    return found.at if found is not None else None


def online(workspace: Workspace, *, now: datetime) -> bool:
    at = last_seen(workspace)
    return at is not None and now - at < ONLINE_WITHIN


def _found(workspace: Workspace, receipt: int) -> Receipt:
    found = load(workspace, receipt)
    if found is None:
        raise OrderNotFoundError(receipt, custom=False)
    return found


def _of(box: _Outbox, receipt: int) -> Outgoing | None:
    """The receipt's latest message: one on its way, else the last sent."""
    mine = [o for o in box.outgoing if o.receipt == receipt]
    waiting = [o for o in mine if o.state != "sent"]
    if waiting:
        return waiting[-1]
    return max(mine, key=lambda o: o.sent_at or o.approved_at, default=None)


def _without(box: _Outbox, receipt: int) -> _Outbox:
    """The receipt's message on its way dropped; what was sent stays."""
    kept = [o for o in box.outgoing if o.receipt != receipt or o.state == "sent"]
    return _Outbox(outgoing=kept)


def _with(box: _Outbox, record: Outgoing, now: datetime) -> _Outbox:
    """``record`` as the receipt's message on its way, or among its sent ones; sent messages
    older than :data:`KEEP_SENT` go."""
    kept = [
        o
        for o in _without(box, record.receipt).outgoing
        if o.sent_at is None or now - o.sent_at < KEEP_SENT
    ]
    return _Outbox(outgoing=[*kept, record])


def _change(
    workspace: Workspace, receipt: int, change: Callable[[_Outbox], _Outbox], now: datetime
) -> _Outbox:
    """``change`` under one write transaction; the order's open pages reload."""
    box = _STORE.update(workspace, _Outbox, change, updated_at=now)
    OrderStore(workspace).append(receipt, new_event(Changed(what="outbox"), now))
    return box
