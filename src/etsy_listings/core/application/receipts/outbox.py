"""The messages the seller approved on the order's timeline, one per receipt, for the extension
to send on Etsy: ``approved → sending → sent | retrying | failed`` (ADR-0080).

Only an approved message the order still sends can be claimed, the extension claims before it
presses Send, and only that claim's holder reports on it, so a message never goes twice."""

from __future__ import annotations

from collections.abc import Callable
from contextlib import suppress
from datetime import datetime, timedelta
from functools import partial
from typing import Final, Literal
from uuid import uuid4

from pydantic import BaseModel

from etsy_listings.core.application.orders import ship_by
from etsy_listings.core.application.orders.proofs import PROOF_KINDS, Sent
from etsy_listings.core.application.receipts import send_watch, sent
from etsy_listings.core.application.receipts.receipt import Receipt, load
from etsy_listings.core.application.receipts.sendable import PanelKind, sendable
from etsy_listings.core.conversations import Conversation, ConversationStore, Message
from etsy_listings.core.conversations.conversation import alike
from etsy_listings.core.errors import ConflictError, RefusedError
from etsy_listings.core.orders import transitions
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
    version: str | None = None
    """The version whose images a proof was approved with."""
    state: OutboxState = "approved"
    approved_at: datetime
    since: datetime | None = None
    """When these words were first approved, where this approval tries them again."""
    claimed_at: datetime | None = None
    claim: str | None = None
    """Names the extension's claim, which its report repeats: a Chrome whose claim timed out
    can't report on the one another Chrome made since."""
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

    @property
    def looked_for_since(self) -> datetime:
        """A seller message with these words from then on is this one: an earlier try may have
        gone."""
        return self.since or self.approved_at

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
    before = outgoing(workspace, receipt, now=now)
    record = Outgoing(
        receipt=receipt,
        kind=kind,
        text=text.strip(),
        ship_by_to=ship_by_to if kind == SHIP_BY else None,
        version=_proof_version(found, kind),
        approved_at=now,
    )
    if before is not None and _same_message(before, record):
        record = record.model_copy(update={"since": before.looked_for_since})
    _check(workspace, found, record, now)

    def put(box: _Outbox) -> _Outbox:
        current = _of(box, receipt)
        if current is not None and current.shown(now).state == "sending":
            raise ConflictError("The extension is sending this order's message now.")
        return _with(box, record, now)

    _change(workspace, receipt, put, now)
    return record


def _proof_version(found: Receipt, kind: PanelKind) -> str | None:
    if kind not in PROOF_KINDS or found.order is None:
        return None
    return transitions.proof_version(found.order)


def _same_message(a: Outgoing, b: Outgoing) -> bool:
    return (a.kind, a.text, a.ship_by_to, a.version) == (b.kind, b.text, b.ship_by_to, b.version)


def _check(workspace: Workspace, found: Receipt, record: Outgoing, now: datetime) -> None:
    kind = record.kind
    if kind == SHIP_BY:
        if record.ship_by_to is None:
            raise RefusedError("Pick the new ship-by date the note goes with.")
        ship_by.check_move(workspace, found.receipt, record.ship_by_to)
        return
    if not record.text:
        raise RefusedError("The message is empty.")
    if record.version != _proof_version(found, kind):
        raise RefusedError("The order's proof has changed since this message was approved.")
    if not sendable(workspace, found).sends(kind, now):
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
    """The extension starts sending the message answered, whatever its poll listed: the seller
    may have changed it since. Refused unless the message is still approved, or a retry is
    due, so a second Chrome or a repeated poll never sends it twice. An approval the order no
    longer sends (the seller sent it by hand, and its read placed it) goes instead."""
    current = _of(_STORE.read(workspace, _Outbox()), receipt)
    if current is not None and _claimable(current, now) and not _due(workspace, current, now):
        withdraw(workspace, receipt, current.kind, now=now)

    def take(box: _Outbox) -> _Outbox:
        current = _of(box, receipt)
        if current is None or not _claimable(current, now):
            raise ConflictError("This order has no approved message due to send.")
        taken = current.model_copy(
            update={
                "state": "sending",
                "claimed_at": now,
                "claim": uuid4().hex,
                "retry_at": None,
            }
        )
        return _with(box, taken, now)

    claimed = _of(_change(workspace, receipt, take, now), receipt)
    assert claimed is not None, "the claim just stored it"
    return claimed


def _due(workspace: Workspace, record: Outgoing, now: datetime) -> bool:
    try:
        _check(workspace, _found(workspace, record.receipt), record, now)
    except (RefusedError, OrderNotFoundError):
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
    workspace: Workspace,
    receipt: int,
    claim: str,
    message: sent.SellerMessage | None,
    *,
    now: datetime,
) -> Sent | None:
    """The extension read the message back from the conversation (``message``): the approved
    kind moves the order as any send would (ADR-0070). Without one (a ship-by date Etsy took, a
    first message whose conversation the tab didn't show) the conversation is checked each
    minute, and its read places the message. A report after the claim timed out still counts.
    ``None`` when no message was read back."""
    current = _claimed(_STORE.read(workspace, _Outbox()), receipt, claim, _MAY_HAVE_GONE)
    placed = None
    if current.kind == SHIP_BY:
        message = None
        _record_moved(workspace, current, now)
    if message is None:
        send_watch.watch_send(workspace, receipt, now=now, watch_for=CONFIRM_WITHIN)
    else:
        placed = sent.place(
            workspace, receipt, message, inserted=current.kind, reported=True, at=now, approved=True
        )

    def done(box: _Outbox) -> _Outbox:
        update = {
            "state": "sent",
            "sent_at": now,
            "message_id": message.message_id if message else None,
            "failed_at": None,
            "error": None,
            "maybe_sent": False,
            "retry_at": None,
        }
        record = _claimed(box, receipt, claim, _MAY_HAVE_GONE).model_copy(update=update)
        return _with(box, record, now)

    _change(workspace, receipt, done, now)
    return placed


def _record_moved(workspace: Workspace, record: Outgoing, now: datetime) -> None:
    """Etsy took the date. An order that shipped or was cancelled meanwhile keeps its own: the
    send still went."""
    assert record.ship_by_to is not None, "a ship-by note is approved with its date"
    with suppress(RefusedError):
        ship_by.record_extension(workspace, record.receipt, record.ship_by_to, at=now)


def report_failed(  # noqa: PLR0913 -- the claim, and what became of it
    workspace: Workspace,
    receipt: int,
    claim: str,
    error: str,
    *,
    maybe_sent: bool,
    now: datetime,
) -> Outgoing:
    """The extension couldn't send it, in Etsy's words where it had some: it goes back to the
    extension after doubling gaps for :data:`RETRY_FOR`, then waits for the seller. ``maybe_sent``
    when it pressed Send but read nothing back, which is never retried: Etsy may have it, so the
    conversation is checked each minute, and settles it once it shows the message."""

    def fail(box: _Outbox) -> _Outbox:
        current = _claimed(box, receipt, claim, _RUNNING)
        attempts = current.attempts + 1
        first = current.first_failed_at or now
        retry_at = None if maybe_sent else _retry_at(attempts, first, now)
        update = {
            "state": "failed" if retry_at is None else "retrying",
            "failed_at": now,
            "error": error,
            "maybe_sent": maybe_sent,
            "attempts": attempts,
            "first_failed_at": first,
            "retry_at": retry_at,
        }
        return _with(box, current.model_copy(update=update), now)

    failed = _of(_change(workspace, receipt, fail, now), receipt)
    assert failed is not None, "the report just stored it"
    if maybe_sent:
        send_watch.watch_send(workspace, receipt, now=now, watch_for=CONFIRM_WITHIN)
    return failed


def _retry_at(attempts: int, first: datetime, now: datetime) -> datetime | None:
    """:data:`RETRY_FIRST`, doubled for each failure before, and never past
    :data:`RETRY_FOR`; ``None`` once that has passed."""
    last = first + RETRY_FOR
    if now >= last:
        return None
    wait: timedelta = RETRY_FIRST * 2 ** (attempts - 1)
    return min(now + wait, last)


_RUNNING: Final[frozenset[OutboxState]] = frozenset({"sending"})
_MAY_HAVE_GONE: Final[frozenset[OutboxState]] = frozenset({"sending", "failed", "retrying"})


def _claimed(box: _Outbox, receipt: int, claim: str, states: frozenset[OutboxState]) -> Outgoing:
    current = _of(box, receipt)
    if current is None or current.state not in states or current.claim != claim:
        raise ConflictError("This order's message wasn't claimed for sending.")
    return current


def outgoing(workspace: Workspace, receipt: int, *, now: datetime) -> Outgoing | None:
    """The order's message on its way: approved, sending or failed, or sent and not yet read
    into the conversation."""
    current = _of(_STORE.read(workspace, _Outbox()), receipt)
    if current is None:
        return None
    return _as_now(current, lambda: ConversationStore(workspace).load(receipt), now)


def all_outgoing(workspace: Workspace, *, now: datetime) -> dict[int, Outgoing]:
    """Each order's :func:`outgoing`, for the Orders list."""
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


def _as_now(
    record: Outgoing, conversation: Callable[[], Conversation], now: datetime
) -> Outgoing | None:
    """``record`` as the seller sees it now; ``None`` once it's read into the conversation or
    put aside. A send unread after :data:`CONFIRM_WITHIN` waits for the seller, and one that
    may have gone waits only until the conversation shows it."""
    shown = record.shown(now)
    if shown.state != "sent" and not shown.maybe_sent:
        return shown
    if record.put_aside or _read_as(conversation, record) is not None:
        return None
    if record.state != "sent" or record.sent_at is None or now - record.sent_at < CONFIRM_WITHIN:
        return shown
    return record.model_copy(
        update={
            "state": "failed",
            "failed_at": record.sent_at + CONFIRM_WITHIN,
            "error": UNSEEN,
            "maybe_sent": True,
        }
    )


def _read_as(conversation: Callable[[], Conversation], record: Outgoing) -> str | None:
    """The seller message the send became: the one the extension read back, else the first with
    its words since they were approved. Etsy may post its own note with a ship-by date, so the
    first message read after that counts too."""
    if record.message_id is not None:
        return record.message_id
    said = [m for m in conversation().messages() if m.sender == "seller"]
    found = next((m for m in said if _is(m, record)), None) or _dated(said, record)
    return found.message_id if found is not None else None


def _dated(said: list[Message], record: Outgoing) -> Message | None:
    """The first message read after Etsy took a ship-by date."""
    sent_at = record.sent_at
    if record.kind != SHIP_BY or sent_at is None:
        return None
    return next((m for m in said if m.recorded_at >= sent_at), None)


def _is(message: Message, record: Outgoing) -> bool:
    return _says(record, message.text, message.at)


def _says(record: Outgoing, text: str, at: datetime) -> bool:
    # Etsy shows a message's time to the minute.
    since = record.looked_for_since.replace(second=0, microsecond=0)
    return at >= since and alike(text, record.text)


def approved_as(
    workspace: Workspace, receipt: int, message: sent.SellerMessage, *, now: datetime
) -> PanelKind | None:
    """The kind the seller approved ``message`` as, where the extension pressed Send but didn't
    read it back: the seller may have rewritten it past what the app's own draft would match."""
    record = _of(_STORE.read(workspace, _Outbox()), receipt)
    if record is None or record.message_id is not None:
        return None
    shown = record.shown(now)
    pressed = shown.state == "sent" or shown.maybe_sent
    return record.kind if pressed and _says(record, message.text, message.at or now) else None


def delivered(workspace: Workspace, receipt: int) -> list[Delivered]:
    """The order's sends, each with the message it became once that is read."""
    box = _STORE.read(workspace, _Outbox())
    conversation = ConversationStore(workspace).load(receipt)
    shown: list[Delivered] = []
    for o in box.outgoing:
        if o.receipt != receipt or o.sent_at is None:
            continue
        message_id = _read_as(lambda: conversation, o)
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
