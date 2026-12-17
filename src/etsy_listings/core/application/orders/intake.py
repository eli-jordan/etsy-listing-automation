"""Intake, run by the ``etsy_receipts`` job: every paid Etsy receipt becomes an order, and a
transaction on a ``kind: custom`` listing adds its custom part (ADR-0070, *One intake*;
technical design, *Intake*; design.md, *Flow*).

Every step checks before it acts, so a run that repeats or stops halfway does
no harm (technical design, *Orders › Idempotency*): the custom part is written
only after the photos are on disk, and an order that has it is never made again.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from functools import partial
from pathlib import Path
from typing import Final, Literal

from pydantic import BaseModel, JsonValue

from etsy_listings.core.application.orders.design_runs import request_run
from etsy_listings.core.application.orders.receipt_fields import (
    listing_names_by_id,
    record_receipt,
)
from etsy_listings.core.clients.etsy.receipts import (
    AccountName,
    EtsyReceiptClient,
    Receipt,
    Transaction,
    TransactionVariation,
)
from etsy_listings.core.clients.etsy.tokens import EtsyAuthError
from etsy_listings.core.clients.etsy.transport import EtsyApiError
from etsy_listings.core.conversations.model import CHECKOUT_NOTE, Message
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.engine.stages.etsy_personalization import (
    RecordedQuestion,
    recorded_questions,
)
from etsy_listings.core.engine.status import remote_ids
from etsy_listings.core.garment_shape.offerings import receipt_cell
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import OrderPlaced, Warned
from etsy_listings.core.orders.model import (
    CustomPart,
    Event,
    Order,
    ReceiptFields,
    Variant,
    new_event,
)
from etsy_listings.core.orders.ship_by import waits_to_ship
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.orders.transitions import intake_event
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.sqlite import KV_INTAKE_HEALTH, KV_RECEIPTS_SYNC
from etsy_listings.core.workspace.state_kv import KvStore
from etsy_listings.core.workspace.workspace import Workspace

logger = logging.getLogger(__name__)

PhotoFetch = Callable[[str], bytes]
"""A buyer upload's bytes from its public ``i.etsystatic.com`` URL (spike 1)."""

FIRST_LOOKBACK = timedelta(days=30)
"""The first run reads a month of receipts: long enough for any order still waiting on a
proof. Orders that shipped or arrived long ago are taken in with their follow-up messages
skipped as too late, so nobody gets a stale message."""
_OVERLAP = int(timedelta(hours=1).total_seconds())

PHOTO_SUFFIX = ".jpg"
"""Etsy re-encodes every upload as JPEG and refuses HEIC (spike 1), so nothing converts."""


@dataclass(frozen=True)
class CustomListing:
    name: str
    questions: dict[int, RecordedQuestion]
    """Etsy question id → what it asked, for every deploy (PR 4's ``generated.yaml``)."""
    labels: dict[str, str]
    """Question text → our question id: every text a deploy recorded, then the labels
    ``listing.yaml`` asks now, for ids no deploy recorded."""

    def question(self, etsy_id: int | None, texts: Sequence[str]) -> str | None:
        """Our id for the question Etsy answered under ``etsy_id``. A text answer arrives
        under the question's text; a photo slot under its slot label (spike 1)."""
        recorded = self.questions.get(etsy_id or 0)
        if recorded is not None:
            return recorded.question
        return next((self.labels[text] for text in texts if text in self.labels), None)


Outcome = Literal["created", "cancelled", "unchanged", "failed"]

_TOO_LATE = "Cancelled on Etsy while in production: cancel it in Printify yourself"


@dataclass(frozen=True)
class IntakeResult:
    created: tuple[int, ...] = ()
    cancelled: tuple[int, ...] = ()


def custom_listings(workspace: Workspace) -> dict[int, CustomListing]:
    """Etsy listing id → the ``kind: custom`` listing deployed there."""
    found = (_custom_listing(workspace, name) for name in workspace.listing_names())
    return dict(filter(None, found))


def _custom_listing(workspace: Workspace, name: str) -> tuple[int, CustomListing] | None:
    try:
        custom = workspace.load_listing(name).custom
    except (OSError, ValueError):
        return None
    etsy_id, _ = remote_ids(workspace, name)
    if custom is None or etsy_id is None:
        return None
    recorded = recorded_questions(workspace, name)
    labels = {question.label: question.id for question in custom.questions}
    labels.update({question.text: question.question for question in recorded.values()})
    return etsy_id, CustomListing(name, recorded, labels)


def take_in_receipts(
    workspace: Workspace,
    etsy: EtsyReceiptClient,
    *,
    fetch_photo: PhotoFetch,
    now: Callable[[], datetime],
) -> IntakeResult:
    """Read the receipts changed since the last run and take in the new orders. A
    receipt that fails is logged and read again next run; the rest go ahead. A sync that
    fails, whole or for any receipt, counts towards :func:`intake_alert`; one that works
    clears it."""
    try:
        result, errors = _take_in_receipts(workspace, etsy, fetch_photo=fetch_photo, now=now)
    except Exception as exc:
        _record_sync(workspace, str(exc) or type(exc).__name__)
        raise
    _record_sync(workspace, "; ".join(errors) or None)
    return result


INTAKE_ALERT_AFTER: Final = 3
"""Order syncs that fail in a row before the Custom orders page and the Dashboard say so."""


class _Health(BaseModel):
    failures: int = 0
    error: str | None = None


_HEALTH_STORE = KvStore(KV_INTAKE_HEALTH, _Health)


def intake_alert(workspace: Workspace) -> str | None:
    """The banner while the last :data:`INTAKE_ALERT_AFTER` or more syncs all failed."""
    health = _health(workspace)
    if health.failures < INTAKE_ALERT_AFTER:
        return None
    return (
        f"The last {health.failures} order syncs with Etsy failed, so new orders and "
        f"cancellations may be missing: {health.error}"
    )


def _health(workspace: Workspace) -> _Health:
    return _HEALTH_STORE.read(workspace, _Health())


def _record_sync(workspace: Workspace, error: str | None) -> None:
    _HEALTH_STORE.update(
        workspace,
        _Health,
        lambda current: _Health(
            failures=0 if error is None else current.failures + 1,
            error=error,
        ),
    )


def _take_in_receipts(
    workspace: Workspace,
    etsy: EtsyReceiptClient,
    *,
    fetch_photo: PhotoFetch,
    now: Callable[[], datetime],
) -> tuple[IntakeResult, list[str]]:
    shop_id = workspace.defaults.etsy.shop_id
    if shop_id is None:
        return IntakeResult(), []
    started = now()
    watermark = _Watermark(workspace)
    intake = _Intake(OrderStore(workspace), fetch_photo, started)
    failed: list[int] = []
    done: dict[Outcome, list[int]] = {"created": [], "cancelled": [], "unchanged": [], "failed": []}
    since = watermark.since(started)
    listings: _Listings | None = None
    for receipt in etsy.receipts_changed_since(shop_id, since):
        if not receipt.is_paid and not receipt.is_cancelled:
            continue
        listings = listings or _Listings.read(workspace)
        outcome = intake.handle(receipt, listings)
        done[outcome].append(receipt.receipt_id)
        if outcome == "failed":
            # Without Etsy's change time, hold the watermark where this run read from.
            failed.append(receipt.updated_timestamp or since + _OVERLAP)
    watermark.advance(started, failed)
    _read_again(intake, etsy, shop_id, done, listings)
    _name_buyers(intake.store, etsy)
    result = IntakeResult(created=tuple(done["created"]), cancelled=tuple(done["cancelled"]))
    return result, intake.errors


REREAD_BEFORE: Final = timedelta(hours=48)


def _read_again(
    intake: _Intake,
    etsy: EtsyReceiptClient,
    shop_id: int,
    done: dict[Outcome, list[int]],
    listings: _Listings | None,
) -> None:
    """The orders whose receipt must be read though Etsy didn't list it as changed: one near its
    ship-by date, which the seller may have moved on Etsy, and one taken in before the app read
    gifts. A refusal stops the pass; the next sync tries again."""
    seen = {receipt for receipts in done.values() for receipt in receipts}
    wanted = [o for o in intake.store.all() if o.receipt not in seen and _stale(o, intake.at)]
    if not wanted:
        return
    listings = listings or _Listings.read(intake.store.workspace)
    for order in wanted:
        try:
            receipt = etsy.get_receipt(shop_id, order.receipt)
        except (EtsyApiError, EtsyAuthError):
            logger.warning("Etsy refused receipt %s; its dates are as last read", order.receipt)
            return
        intake.handle(receipt, listings)


def _stale(order: Order, now: datetime) -> bool:
    if order.is_gift is None and now - order.ordered_at <= FIRST_LOOKBACK:
        return True
    near = order.ship_by is not None and order.ship_by - now <= REREAD_BEFORE
    return near and waits_to_ship(order)


def _name_buyers(store: OrderStore, etsy: EtsyReceiptClient) -> None:
    """Greet the buyer, not a gift's recipient: each order not yet looked up takes the first
    name on the buyer's Etsy account, keeping the receipt's ship-to name when the account has
    none. A refusal (a token without ``email_r``) keeps the ship-to name and stops the pass;
    the next sync tries again."""
    for order in store.all():
        if order.buyer_name_looked_up or order.buyer_user_id is None:
            continue
        try:
            name = etsy.buyer_name(order.buyer_user_id)
        except (EtsyApiError, EtsyAuthError):
            logger.warning("Etsy refused the buyer's name; messages keep the ship-to name")
            return
        store.update(order.receipt, partial(_named, name=name))


def _named(order: Order, *, name: AccountName) -> Order:
    update = {
        "buyer_name_looked_up": True,
        "buyer_name": name.full,
        "buyer_first_name": name.first or order.buyer_first_name,
    }
    return order.model_copy(update=update)


@dataclass(frozen=True)
class _Listings:
    """The workspace's deployed listings by Etsy listing id, read once a run that has a
    receipt to take in."""

    names: dict[int, str]
    custom: dict[int, CustomListing]

    @classmethod
    def read(cls, workspace: Workspace) -> _Listings:
        return cls(listing_names_by_id(workspace), custom_listings(workspace))


class _Record(BaseModel):
    read_at: int
    """Epoch seconds, as ``min_last_modified`` takes them."""


_WATERMARK_STORE = KvStore(KV_RECEIPTS_SYNC, _Record)


@dataclass(frozen=True)
class _Watermark:
    workspace: Workspace

    def since(self, now: datetime) -> int:
        """An hour before the last run started, so a receipt Etsy had not yet listed,
        or a clock a little ahead of Etsy's, is not missed; intake is idempotent, so
        reading a receipt twice costs nothing. The first run looks back
        :data:`FIRST_LOOKBACK`."""
        read_at = self._read_at()
        if read_at is None:
            return int((now - FIRST_LOOKBACK).timestamp())
        return read_at - _OVERLAP

    def _read_at(self) -> int | None:
        record = _WATERMARK_STORE.read_or_none(self.workspace)
        return None if record is None else record.read_at

    def advance(self, started: datetime, failed: list[int]) -> None:
        """To the run's start, or back to the earliest receipt that failed."""
        _WATERMARK_STORE.write(
            self.workspace,
            _Record(read_at=min([int(started.timestamp()), *failed])),
            updated_at=started,
        )


_Item = tuple[Transaction, CustomListing]


def _custom_items(receipt: Receipt, listings: dict[int, CustomListing]) -> list[_Item]:
    return [
        (transaction, listings[transaction.listing_id])
        for transaction in receipt.transactions
        if transaction.listing_id in listings
    ]


@dataclass(frozen=True)
class _Intake:
    store: OrderStore
    fetch_photo: PhotoFetch
    at: datetime
    errors: list[str] = field(default_factory=list)
    """Why each receipt this run failed on did."""

    def handle(self, receipt: Receipt, listings: _Listings) -> Outcome:
        """The receipt's order, with its custom part for a transaction on a custom listing. A
        paid custom receipt gets its custom part first: one whose part fails (a photo that
        won't download) has no order yet, so it never reads as a regular order, with
        follow-ups due or replies read, before the next run makes it. A receipt not yet paid
        is left for a later run, which sees it change."""
        try:
            items = _custom_items(receipt, listings.custom)
            outcome: Outcome = "unchanged"
            if receipt.is_paid and not receipt.is_cancelled and items:
                outcome = self.take_in(receipt, items)
            record_receipt(self.store, receipt, listings=listings.names, now=self.at)
            if receipt.is_cancelled:
                return self.cancel(receipt)
        except Exception as exc:
            logger.exception(
                "intake of receipt %s failed; it is read again next run", receipt.receipt_id
            )
            self.errors.append(f"receipt {receipt.receipt_id}: {exc}")
            return "failed"
        return outcome

    def cancel(self, receipt: Receipt) -> Outcome:
        """The one cancellation path: :func:`record_receipt` has marked the order cancelled,
        and its custom part follows design.md, *Flow*: a cancellation reaches any state before
        in production; an order already there is flagged to the seller, once."""
        order = self.store.load_custom(receipt.receipt_id)
        if order is None or transitions.was_cancelled(order):
            return "unchanged"
        if transitions.allows(order, "cancelled"):
            transitions.cancelled(self.store, order.receipt, at=self.at)
            return "cancelled"
        events = self.store.events(order.receipt)
        if not any(event.payload.get("title") == _TOO_LATE for event in events):
            self.store.append(order.receipt, new_event(Warned(title=_TOO_LATE), self.at))
        return "unchanged"

    def take_in(self, receipt: Receipt, items: Sequence[_Item]) -> Outcome:
        """``created`` when this call made the order. An order a crash left at ``paid`` gets
        what it is missing: its order event and the photo check's run."""
        created = False
        self._checkout_note(receipt)
        if self.store.load_custom(receipt.receipt_id) is None:
            created = self._create(receipt, items)
        order = self.store.require_custom(receipt.receipt_id)
        if order.status == "paid":
            self._repair(order, items)
            request_run(self.store.workspace, order.receipt, job="photo-check", at=self.at)
        return "created" if created else "unchanged"

    def _checkout_note(self, receipt: Receipt) -> None:
        """The note the buyer left at checkout opens the conversation, once."""
        if not receipt.message_from_buyer:
            return
        note = Message(
            message_id=CHECKOUT_NOTE,
            sender="buyer",
            text=receipt.message_from_buyer,
            at_checkout=True,
            at=_ordered_at(receipt, self.at),
            recorded_at=self.at,
        )
        ConversationStore(self.store.workspace).append(receipt.receipt_id, note)

    def _repair(self, order: CustomPart, items: Sequence[_Item]) -> None:
        """A crash between ``order.json`` and its events left the order without them: they
        are made again from the receipt, with the photos already saved."""
        events = self.store.events(order.receipt)
        if any(event.kind == "order" for event in events):
            return
        transaction, listing = items[0]
        answers = self._download_answers(order.receipt, transaction, listing)
        status = (
            [] if any(e.kind == "status" for e in events) else [intake_event(order, at=self.at)]
        )
        ordered_at = self.store.require(order.receipt).ordered_at
        later = self._intake_events(order, items, answers, ordered_at)
        self.store.append(order.receipt, *status, *later)

    def _create(self, receipt: Receipt, items: Sequence[_Item]) -> bool:
        """An order is one receipt, so it designs the first custom item; the seller is
        warned about any other, which would otherwise be lost silently."""
        transaction, listing = items[0]
        answers = self._download_answers(receipt.receipt_id, transaction, listing)
        order = CustomPart(
            receipt=receipt.receipt_id,
            listing=listing.name,
            variant=_variant(transaction),
            quantity=max(transaction.quantity, 1),
            answers=answers.matched,
        )
        fields = ReceiptFields(
            receipt=receipt.receipt_id,
            ordered_at=_ordered_at(receipt, self.at),
            buyer_first_name=receipt.name.split()[0] if receipt.name.strip() else None,
            buyer_user_id=receipt.buyer_user_id,
        )
        events = self._intake_events(order, items, answers, fields.ordered_at)
        return transitions.intake(self.store, order, at=self.at, events=events, fields=fields)

    def _intake_events(
        self, order: CustomPart, items: Sequence[_Item], answers: _Answers, ordered_at: datetime
    ) -> list[Event]:
        """Order placed, and the warnings about answers and items this order doesn't
        design."""
        events = [_placed(order, answers.photos, ordered_at)]
        if answers.unmatched:
            title = "Answers that match none of the listing's questions"
            events.append(new_event(Warned(title=title, unmatched=[*answers.unmatched]), self.at))
        if others := items[1:]:
            title = "More custom items on this receipt than this order designs"
            extra: list[JsonValue] = [
                {"listing": item.name, "transaction": t.transaction_id} for t, item in others
            ]
            events.append(new_event(Warned(title=title, items=extra), self.at))
        return events

    def _download_answers(
        self, receipt: int, transaction: Transaction, listing: CustomListing
    ) -> _Answers:
        answers = _Answers()
        photo_dir = self.store.workspace.order_dir(receipt) / layout.ORDER_PHOTO_DIR
        for etsy_id, variations in _by_question(transaction).items():
            question = listing.question(etsy_id, [v.formatted_name for v in variations])
            for variation in variations:
                value = self._answer(photo_dir, answers, variation)
                if question is None:
                    answers.unmatched.append(f"{variation.formatted_name}: {value}")
                else:
                    answers.matched.setdefault(question, value)
        return answers

    def _answer(self, photo_dir: Path, answers: _Answers, variation: TransactionVariation) -> str:
        """A photo is saved and answered by its path. Photos are numbered in the
        receipt's order: Etsy's slot labels are the seller's words, not safe file names."""
        if variation.photo_url is None:
            return variation.formatted_value
        answers.photos += 1
        return self._save_photo(photo_dir, answers.photos, variation.photo_url)

    def _save_photo(self, photo_dir: Path, number: int, url: str) -> str:
        """Once: an order made again after a crash keeps the photos it already saved."""
        photo_dir.mkdir(parents=True, exist_ok=True)
        name = f"{number}{PHOTO_SUFFIX}"
        if not (photo_dir / name).is_file():
            (photo_dir / name).write_bytes(self.fetch_photo(url))
        return f"{layout.ORDER_PHOTO_DIR}/{name}"


@dataclass
class _Answers:
    matched: dict[str, str] = field(default_factory=dict)
    """Our question id → the text, or the first photo's path in the order folder."""
    unmatched: list[str] = field(default_factory=list)
    photos: int = 0


def _placed(order: CustomPart, photos: int, ordered_at: datetime) -> Event:
    """interactions.md, *Timeline*: Order placed shows the variant, photo count and answers."""
    placed = OrderPlaced(
        title="Order placed",
        colour=order.variant.colour,
        size=order.variant.size,
        photos=photos,
        answers=dict(order.answers),
    )
    return new_event(placed, ordered_at)


def _ordered_at(receipt: Receipt, fallback: datetime) -> datetime:
    stamp = receipt.created_timestamp
    return fallback if stamp is None else datetime.fromtimestamp(stamp, UTC)


def _by_question(transaction: Transaction) -> dict[int | None, list[TransactionVariation]]:
    """A photo question answers with one variation per upload slot, all under its id."""
    grouped: dict[int | None, list[TransactionVariation]] = {}
    for variation in transaction.personalization_answers:
        grouped.setdefault(variation.question_id, []).append(variation)
    return grouped


def _variant(transaction: Transaction) -> Variant:
    cell = receipt_cell(transaction)
    return Variant(colour=cell.colour, size=cell.size)
