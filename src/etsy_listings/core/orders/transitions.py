"""The one transition table that changes an order's status (technical design,
*Orders › Statuses*; design.md, *Order states*; ADR-0063).

``_RULES`` says which statuses each trigger may leave; one function per trigger
decides where the order goes. Each holds the order's lock, refuses a status
its rule doesn't list, writes the snapshot and appends a ``status`` event with
``from``, ``to`` and ``trigger``. Nothing else writes ``status``: the store
refuses a status change without its event. The same table answers questions
(:func:`allows`, :func:`after_shipping`, :func:`awaiting_photo`, :func:`finished` and the
rest), so no caller keeps its own copy of a status set or compares a status.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal

from pydantic import JsonValue

from etsy_listings.core.config.custom_designs import BuyerMessageKind, CustomDesignsSettings
from etsy_listings.core.errors import ConflictError
from etsy_listings.core.orders.events import Classification, StatusChanged
from etsy_listings.core.orders.model import (
    STATUSES,
    BlockCause,
    BlockedReason,
    CustomPart,
    Deadlines,
    Event,
    Order,
    Parcel,
    ProofSent,
    ReceiptFields,
    Status,
    Version,
    new_event,
)
from etsy_listings.core.orders.store import OrderStore

RunJob = Literal["photo-check", "generate", "edit"]
Deadline = Literal["reminder", "print_anyway"]
PrintifyStatus = Literal["on_hold", "in_production"]

_EDITABLE: Final[frozenset[Status]] = frozenset(
    {
        "awaiting_review",
        "proof_ready",
        "changes_requested",
        "question",
        "awaiting_seller",
        "extra_revision_requested",
    }
)
"""Where the seller, or a classified change request, can start a design run on the order's
versions. **Make it anyway** on an extra revision request is an edit run from here."""
_WAITING_ON_BUYER: Final[frozenset[Status]] = frozenset({"proof_sent", "silent", "reminder_sent"})
_REPLYABLE: Final[frozenset[Status]] = _WAITING_ON_BUYER | frozenset(
    {"question", "awaiting_seller", "extra_revision_requested"}
)
"""A buyer may write again while the seller has yet to answer: approve after all, or ask."""
_PAST_CANCELLING: Final[frozenset[Status]] = frozenset(
    {"in_production", "shipped", "closed", "cancelled"}
)
"""design.md, *Flow*: cancellation reaches any state before in production; an order already in
production is flagged to the seller instead."""

_SETTLED: Final[frozenset[Status]] = frozenset(
    {
        "approved",
        "finishing",
        "on_hold_in_printify",
        "in_production",
        "shipped",
        "closed",
        "cancelled",
    }
)
"""The buyer approved, or the order was cancelled: no design changes after this."""
_RUN_STEP: Final[dict[str, Status]] = {
    "photo-check": "photo_check",
    "generate": "generating",
    "edit": "generating",
}
"""The step an order is in while each job's run works on it."""
_AFTER_SHIPPING: Final[frozenset[Status]] = frozenset({"shipped", "closed"})
_ENDED: Final[frozenset[Status]] = frozenset({"closed", "cancelled"})

_RULES: Final[dict[str, frozenset[Status]]] = {
    "run_requested photo-check": frozenset({"paid", "needs_photo"}),
    "run_requested generate": _EDITABLE | {"needs_photo"},
    "run_requested edit": _EDITABLE,
    "photo_checked": frozenset({"photo_check"}),
    "photo_accepted": frozenset({"needs_photo"}),
    "run_finished": frozenset({"generating"}),
    # design.md: blocked can follow any generating step, the print file's included (plan PR 16).
    "blocked": frozenset({"photo_check", "generating", "approved", "finishing"}),
    "retried": frozenset({"blocked"}),
    "print_anyway": frozenset({"blocked"}),
    # interactions, *Design and versions*: the strip picks only while a proof is being chosen.
    "version_picked": frozenset({"awaiting_review", "proof_ready"}),
    "proof_sent": frozenset({"awaiting_review", "proof_ready"}),
    "reminder_sent": frozenset({"proof_sent", "silent"}),
    "reply_classified": _REPLYABLE,
    "question_answered": frozenset({"question", "awaiting_seller"}),
    "deadline_passed reminder": frozenset({"proof_sent"}),
    "deadline_passed print_anyway": _WAITING_ON_BUYER,
    "print_file_ready": frozenset({"approved"}),
    "printify_status on_hold": frozenset({"finishing"}),
    "printify_status in_production": frozenset({"finishing", "on_hold_in_printify"}),
    "shipment": frozenset({"on_hold_in_printify", "in_production", "shipped"}),
    "closed": frozenset({"shipped"}),
    "cancelled": frozenset(STATUSES) - _PAST_CANCELLING,
}
"""Trigger (and variant) → the statuses it may leave."""


class TransitionRefusedError(ConflictError, ValueError):
    """The order's status forbids the trigger: 409 over HTTP."""

    def __init__(self, receipt: int, trigger: str, status: Status, why: str = "") -> None:
        super().__init__(f"order {receipt}: {why or f'{trigger} cannot leave {status}'}")
        self.receipt = receipt
        self.trigger = trigger
        self.status = status


def _nothing_to_edit(order: CustomPart) -> str | None:
    return "nothing to edit" if order.current_version is None else None


def _no_failed_print_file(order: CustomPart) -> str | None:
    reason = order.blocked_reason
    if reason is None or reason.cause != "print_file" or not reason.problems:
        return "no print file failed its checks"
    return None


def proof_version(order: CustomPart) -> str | None:
    """The version a proof sent now carries: the current one, while the order has it."""
    current = order.current_version
    return current if current is not None and order.version(current) is not None else None


def _no_current_version(order: CustomPart) -> str | None:
    return "no current version" if proof_version(order) is None else None


_GUARDS: Final[dict[str, Callable[[CustomPart], str | None]]] = {
    "run_requested edit": _nothing_to_edit,
    "print_anyway": _no_failed_print_file,
    "proof_sent": _no_current_version,
}
"""Rules that also need something of the order beyond its status: why they refuse it."""


def require(order: CustomPart, rule: str, *, trigger: str | None = None) -> None:
    """Refuse the rule (a ``_RULES`` key) unless it may move ``order`` now. ``trigger`` names
    the action in the refusal when it isn't the rule's own trigger."""
    name = trigger or rule.split()[0]
    if order.status not in _RULES[rule]:
        raise TransitionRefusedError(order.receipt, name, order.status)
    guard = _GUARDS.get(rule)
    why = guard(order) if guard else None
    if why:
        raise TransitionRefusedError(order.receipt, name, order.status, why)


def allows(order: CustomPart, rule: str) -> bool:
    """Whether the rule (a ``_RULES`` key, such as ``"run_requested edit"``) may move ``order``
    now."""
    guard = _GUARDS.get(rule)
    return order.status in _RULES[rule] and (guard is None or guard(order) is None)


def blocked_on(order: CustomPart) -> BlockCause | None:
    """What a blocked order is blocked on; ``None`` when it isn't blocked."""
    reason = order.blocked_reason
    return reason.cause if order.status == "blocked" and reason is not None else None


def design_settled(order: CustomPart) -> bool:
    """The buyer approved the design, or the order was cancelled; an order blocked in a step
    after that (its print file, Printify) is settled too."""
    reason = order.blocked_reason
    resume = reason.resume if order.status == "blocked" and reason is not None else None
    return order.status in _SETTLED or resume in _SETTLED


def locks_mockup(order: CustomPart) -> bool:
    """interactions, *Design and versions* and *Blocked*: the Mockup dialog is locked once the
    buyer approved, and while the order is blocked."""
    return order.status in _SETTLED or order.status == "blocked"


def waiting_on_buyer(order: CustomPart) -> bool:
    """A proof is with the buyer and no reply has been read yet."""
    return order.status in _WAITING_ON_BUYER


def in_run_step(order: CustomPart, job: str) -> bool:
    """The order is in the step a ``job`` run works in: its photo check, or generating."""
    return _RUN_STEP.get(job) == order.status


def run_due(order: CustomPart) -> RunJob | None:
    """The job an order in a run's step needs when no run is in hand: after a crash between
    the transition and its run, or a photo the seller accepted."""
    if order.status == "photo_check":
        return "photo-check"
    return "generate" if order.status == "generating" else None


def versions_in_review(order: CustomPart) -> bool:
    """A run's versions wait on the seller's review, before any is picked for the proof."""
    return order.status == "awaiting_review"


def awaiting_photo(order: CustomPart) -> bool:
    """The photo check asked the buyer for a new photo, and none has been accepted yet."""
    return order.status == "needs_photo"


def extra_revision_waiting(order: CustomPart) -> bool:
    """The buyer asked for a change past the free revisions, and the seller has yet to price
    it or make it anyway."""
    return order.status == "extra_revision_requested"


def edit_due(order: CustomPart) -> bool:
    """The buyer's change request is one the revisions allow, so its edit run is due."""
    return order.status == "changes_requested"


def after_shipping(order: CustomPart) -> bool:
    """The custom part has shipped, and may have closed since: the receipt's follow-up owns
    it from here."""
    return order.status in _AFTER_SHIPPING


def was_cancelled(order: CustomPart) -> bool:
    return order.status == "cancelled"


def part_ended(order: CustomPart) -> bool:
    """Nothing more happens to the custom part: delivered (closed) or cancelled. The order's
    follow-up may still carry on; :func:`finished` says when the whole order is done."""
    return order.status in _ENDED


def finished(order: Order) -> bool:
    """Nothing more happens to the order, either part: it was cancelled, on Etsy or as a custom
    order. A delivered custom order is not finished, because its follow-up carries on."""
    return order.cancelled_at is not None or (
        order.custom is not None and was_cancelled(order.custom)
    )


def deadline_due(order: CustomPart, now: datetime) -> Deadline | None:
    """The reply-clock deadline that has passed on an order waiting on the buyer. Print anyway
    wins: a reminder after it would say there is still time when there isn't (a server down
    past both times)."""
    clock = order.deadlines
    if clock is None:
        return None
    if now >= clock.print_anyway and allows(order, "deadline_passed print_anyway"):
        return "print_anyway"
    if now >= clock.reminder and allows(order, "deadline_passed reminder"):
        return "reminder"
    return None


@dataclass(frozen=True)
class Revisions:
    """The buyer's revisions (design.md, *Revise*): ``used`` revised proofs already sent,
    against ``free``. The next revised proof is revision :attr:`next`."""

    used: int
    free: int

    @property
    def next(self) -> int:
        return self.used + 1

    @property
    def next_is_free(self) -> bool:
        return self.next <= self.free

    @property
    def next_is_first_extra(self) -> bool:
        """The next revised proof is the first past the free ones, which its message says comes
        at no additional cost."""
        return self.next == self.free + 1

    @property
    def change_is_made(self) -> bool:
        """Whether the buyer's next change request starts an edit on its own: every free
        revision, and the first past them."""
        return self.next_is_free or self.next_is_first_extra

    def free_left(self, *, sending: bool) -> int:
        """Free revisions left once the proof being sent (a revised one uses one) is out."""
        return max(self.free - self.used - (1 if sending else 0), 0)


def revisions(order: CustomPart, settings: CustomDesignsSettings) -> Revisions:
    return Revisions(used=order.revisions_used, free=settings.free_revisions)


def proof_kind(order: CustomPart, settings: CustomDesignsSettings) -> BuyerMessageKind:
    """The message the next proof goes in: the first, a revision, or the first revision past
    the free ones."""
    if not order.proofs_sent:
        return "proof"
    return (
        "extra-revised-proof" if revisions(order, settings).next_is_first_extra else "revised-proof"
    )


def message_allowed(order: CustomPart, settings: CustomDesignsSettings) -> BuyerMessageKind | None:
    """The custom message the order's status lets the seller send now. The statuses each one
    leaves are apart, so there is at most one."""
    if awaiting_photo(order):
        return "photo-request"
    if allows(order, "proof_sent"):
        return proof_kind(order, settings)
    if allows(order, "reminder_sent"):
        return "reminder"
    if extra_revision_waiting(order):
        return "extra-revision-price"
    return None


def intake(
    store: OrderStore,
    order: CustomPart,
    *,
    at: datetime,
    events: Sequence[Event] = (),
    fields: ReceiptFields | None = None,
) -> bool:
    """A paid receipt on a custom listing becomes an order, once: ``False`` when its folder
    already exists (*Idempotency*). ``events`` (Order placed and its warnings) are written
    with its status event. ``fields`` start the order when the receipts job has not taken the
    receipt in yet (:meth:`OrderStore.create_custom`)."""
    if order.status != "paid":
        raise TransitionRefusedError(order.receipt, "intake", order.status)
    return store.create_custom(order, intake_event(order, at=at), events, fields=fields)


def intake_event(order: CustomPart, *, at: datetime) -> Event:
    """The status event an order is created with."""
    return _status_event(at, None, order, "intake", {})


def run_requested(store: OrderStore, receipt: int, *, job: RunJob, at: datetime) -> CustomPart:
    """A design run is queued: the photo check after intake or a new photo, or a generate or
    edit run the seller (or a change request) asked for. ``generating`` covers queued and
    running alike. A run asked for on an order that needed a photo goes ahead on the photo it
    has, so the photo request's sentence goes with it."""

    def decide(order: CustomPart) -> CustomPart:
        return _to(order, _RUN_STEP[job], photo_problem=None)

    return _move(store, receipt, f"run_requested {job}", at, decide, job=job)


def photo_checked(
    store: OrderStore, receipt: int, *, problem: str | None, at: datetime
) -> CustomPart:
    """The photo check finished: on to the first design run, or ``needs_photo`` with the
    sentence the photo request quotes."""
    target: Status = "generating" if problem is None else "needs_photo"
    return _move(
        store, receipt, "photo_checked", at, lambda o: _to(o, target, photo_problem=problem)
    )


def photo_accepted(store: OrderStore, receipt: int, *, at: datetime) -> CustomPart:
    """The seller overrode a photo check that asked for a new photo: designing goes ahead on
    the buyer's photo, as if the check had passed."""
    return _move(
        store, receipt, "photo_accepted", at, lambda o: _to(o, "generating", photo_problem=None)
    )


def run_finished(
    store: OrderStore, receipt: int, *, at: datetime, current: str | None = None
) -> CustomPart:
    """The run's versions are ready to review; ``current``, the first it saved, is the one the
    page shows and the proof uses until the seller picks another."""

    def decide(order: CustomPart) -> CustomPart:
        shown = current if current is not None else order.current_version
        return _to(order, "awaiting_review", current_version=shown)

    return _move(store, receipt, "run_finished", at, decide)


def blocked(  # noqa: PLR0913 -- the order, and why it is blocked
    store: OrderStore,
    receipt: int,
    *,
    cause: BlockCause,
    detail: str,
    at: datetime,
    problems: list[str] | None = None,
) -> CustomPart:
    def decide(order: CustomPart) -> CustomPart:
        reason = BlockedReason(
            cause=cause, detail=detail, resume=order.status, problems=problems or []
        )
        return _to(order, "blocked", blocked_reason=reason)

    return _move(store, receipt, "blocked", at, decide, cause=cause)


def retried(store: OrderStore, receipt: int, *, at: datetime) -> CustomPart:
    """**Retry now**, or the hourly retry: back to the step the order was blocked in."""

    def decide(order: CustomPart) -> CustomPart:
        resume = order.blocked_reason.resume if order.blocked_reason else "generating"
        return _to(order, resume, blocked_reason=None)

    return _move(store, receipt, "retried", at, decide)


def print_anyway(store: OrderStore, receipt: int, *, at: datetime) -> CustomPart:
    """**Print anyway** on an order whose print file failed its checks: the file goes to
    Printify as it is, so the order moves on to ``finishing``."""

    return _move(
        store, receipt, "print_anyway", at, lambda o: _to(o, "finishing", blocked_reason=None)
    )


def version_picked(store: OrderStore, receipt: int, *, version: str, at: datetime) -> CustomPart:
    """The seller makes a version current; the proof uses it."""

    def decide(order: CustomPart) -> CustomPart:
        if order.version(version) is None:
            raise TransitionRefusedError(
                receipt, "version_picked", order.status, f"no version {version!r}"
            )
        return _to(order, "proof_ready", current_version=version)

    return _move(store, receipt, "version_picked", at, decide, version=version)


def proof_sent(
    store: OrderStore, receipt: int, *, at: datetime, settings: CustomDesignsSettings
) -> CustomPart:
    """The extension saw the proof sent. Each proof restarts the reply clock (design.md,
    *Buyer messages*), and every proof after the first uses a revision."""

    def decide(order: CustomPart) -> CustomPart:
        current = order.current_version
        assert current is not None, "refused by the proof_sent guard"
        return _to(
            order,
            "proof_sent",
            versions=_with_role(order, current, "sent"),
            proofs_sent=[*order.proofs_sent, ProofSent(at=at, version=current)],
            revisions_used=order.revisions_used + (1 if order.proofs_sent else 0),
            deadlines=_reply_clock(at, settings),
        )

    return _move(store, receipt, "proof_sent", at, decide)


def reminder_sent(store: OrderStore, receipt: int, *, at: datetime) -> CustomPart:
    return _move(store, receipt, "reminder_sent", at, lambda o: _to(o, "reminder_sent"))


def reply_classified(
    store: OrderStore,
    receipt: int,
    *,
    classification: Classification,
    at: datetime,
    settings: CustomDesignsSettings,
) -> CustomPart:
    """A buyer reply as the design agent classified it; a note changes nothing. A change request
    is made while :attr:`Revisions.change_is_made` says so; a later one waits on the seller as
    an extra revision request (design.md, *Revise*)."""
    if classification == "note":
        return store.require_custom(receipt)

    def decide(order: CustomPart) -> CustomPart:
        if classification == "approval":
            return _approve_latest_proof(order)
        if classification == "question":
            return _to(order, "question", deadlines=None)
        made = revisions(order, settings).change_is_made
        return _to(
            order, "changes_requested" if made else "extra_revision_requested", deadlines=None
        )

    return _move(store, receipt, "reply_classified", at, decide, classification=classification)


def question_answered(
    store: OrderStore, receipt: int, *, at: datetime, settings: CustomDesignsSettings
) -> CustomPart:
    """The seller answered on Etsy, so the order waits on the buyer again. The reply clock
    restarts from the answer, so a late question cannot run straight into print anyway."""
    return _move(
        store,
        receipt,
        "question_answered",
        at,
        lambda o: _to(o, "proof_sent", deadlines=_reply_clock(at, settings)),
    )


def deadline_passed(
    store: OrderStore, receipt: int, *, deadline: Deadline, now: datetime
) -> CustomPart:
    """design.md, *Silence* (P5): at the stated reply time the order falls silent and a reminder
    is drafted; at the print-anyway time the latest proof counts as approved."""

    def decide(order: CustomPart) -> CustomPart:
        due = getattr(order.deadlines, deadline) if order.deadlines else None
        if due is None or now < due:
            raise TransitionRefusedError(
                receipt, "deadline_passed", order.status, f"{deadline} is not due"
            )
        return _to(order, "silent") if deadline == "reminder" else _approve_latest_proof(order)

    return _move(store, receipt, f"deadline_passed {deadline}", now, decide, deadline=deadline)


def print_file_ready(store: OrderStore, receipt: int, *, at: datetime) -> CustomPart:
    """The print file passed its gates; ``finishing`` uploads it and creates the Printify order
    on hold."""
    return _move(store, receipt, "print_file_ready", at, lambda o: _to(o, "finishing"))


def printify_status(  # noqa: PLR0913 -- the order, the status and Printify's two ids for it
    store: OrderStore,
    receipt: int,
    *,
    status: PrintifyStatus,
    printify_order_id: str,
    at: datetime,
    label: str | None = None,
) -> CustomPart:
    """The Printify order is on hold (created, or found by its external id) or in production
    (the seller approved it in Printify). ``label`` is Printify's own number for it."""
    target: Status = "on_hold_in_printify" if status == "on_hold" else "in_production"

    def ids(order: Order) -> dict[str, object]:
        """On the order, which a regular order's Printify order uses too (plan P2)."""
        return {
            "printify_order_id": printify_order_id,
            "printify_order_label": label or order.printify_order_label,
        }

    return _move(
        store,
        receipt,
        f"printify_status {status}",
        at,
        lambda o: _to(o, target),
        shared=ids,
        printify_order_id=printify_order_id,
    )


def shipment(store: OrderStore, receipt: int, *, parcel: Parcel, at: datetime) -> CustomPart:
    """A parcel shipped: the order records it once (*Idempotency*), with ``pushed_at`` when the
    app posted it to Etsy, and is shipped from ``at`` with no Printify approval left to make. A
    parcel the order already has gains a ``pushed_at`` it lacked. A later shipment of a shipped
    order records its parcel and stays shipped."""

    def shipped(order: Order) -> dict[str, object]:
        return {
            "parcels": _with_parcel(order.parcels, parcel),
            "shipped_at": order.shipped_at or at,
            "printify_approval_url": None,
        }

    return _move(
        store,
        receipt,
        "shipment",
        at,
        lambda o: _to(o, "shipped"),
        shared=shipped,
        tracking=parcel.number,
    )


def _with_parcel(parcels: list[Parcel], parcel: Parcel) -> list[Parcel]:
    known = next((p for p in parcels if p.number == parcel.number), None)
    if known is None:
        return [*parcels, parcel]
    merged = known.model_copy(
        update={
            "carrier": known.carrier or parcel.carrier,
            "url": known.url or parcel.url,
            "pushed_at": known.pushed_at or parcel.pushed_at,
        }
    )
    return [merged if p.number == parcel.number else p for p in parcels]


def closed(
    store: OrderStore, receipt: int, *, at: datetime, unreported: bool = False
) -> CustomPart:
    """Printify reported every package delivered, or (``unreported``) no delivery was reported
    long after the last shipment and the order closes on its own."""
    if unreported:
        return _move(store, receipt, "closed", at, lambda o: _to(o, "closed"), unreported=True)
    return _move(store, receipt, "closed", at, lambda o: _to(o, "closed"))


def cancelled(store: OrderStore, receipt: int, *, at: datetime) -> CustomPart:
    """Cancelled on Etsy. An order with a Printify order, ``finishing``, or one whose create
    was ever started (a create that timed out may have made one, even if the order was blocked
    since), records that Printify's needs cancelling."""

    def decide(order: CustomPart) -> CustomPart:
        in_printify = (
            store.require(receipt).printify_order_id is not None
            or order.printify_create_started is not None
            or order.status == "finishing"
        )
        return _to(order, "cancelled", deadlines=None, printify_cancel_needed=in_printify)

    return _move(store, receipt, "cancelled", at, decide)


def _approve_latest_proof(order: CustomPart) -> CustomPart:
    """The proof the buyer last saw is the design that prints."""
    approved = order.proofs_sent[-1].version if order.proofs_sent else order.current_version
    return _to(
        order,
        "approved",
        versions=_with_role(order, approved, "approved"),
        current_version=approved,
        deadlines=None,
    )


def _with_role(
    order: CustomPart, version: str | None, role: Literal["sent", "approved"]
) -> list[Version]:
    return [v.model_copy(update={"role": role}) if v.id == version else v for v in order.versions]


def _reply_clock(at: datetime, settings: CustomDesignsSettings) -> Deadlines:
    return Deadlines(
        reminder=at + timedelta(hours=settings.reply_within_hours),
        print_anyway=at + timedelta(hours=settings.print_anyway_after_hours),
    )


def _to(order: CustomPart, status: Status, **changes: object) -> CustomPart:
    return order.model_copy(update={"status": status, **changes})


def _move(  # noqa: PLR0913 -- the order, the rule, and what it changes on both parts
    store: OrderStore,
    receipt: int,
    rule: str,
    at: datetime,
    decide: Callable[[CustomPart], CustomPart],
    *,
    shared: Callable[[Order], Mapping[str, object]] | None = None,
    **detail: JsonValue,
) -> CustomPart:
    """``decide`` moves the custom part; ``shared`` names the order's own fields the move
    changes with it (plan P2), written in the same snapshot."""
    trigger = rule.split()[0]
    with store.lock(receipt):
        before = store.require_custom(receipt)
        require(before, rule)
        # Revalidated: model_copy(update=...) skips validation.
        after = CustomPart.model_validate(decide(before).model_dump(by_alias=True))
        updates = _changed(store.require(receipt), shared)
        if after.status == before.status:
            if after == before and not updates:
                return before
            return store.update_custom(receipt, lambda _: after, shared=updates)
        store.commit_custom(
            after, _status_event(at, before.status, after, trigger, detail), shared=updates
        )
        return after


def _changed(
    order: Order, shared: Callable[[Order], Mapping[str, object]] | None
) -> dict[str, object]:
    if shared is None:
        return {}
    return {name: value for name, value in shared(order).items() if getattr(order, name) != value}


def _status_event(
    at: datetime,
    source: Status | None,
    order: CustomPart,
    trigger: str,
    detail: dict[str, JsonValue],
) -> Event:
    changed = {"from": source, "to": order.status, "trigger": trigger, **detail}
    return new_event(StatusChanged.model_validate(changed), at)
