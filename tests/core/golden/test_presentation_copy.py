"""The words the seller reads, against YAML golden files in ``presentation/``: how each custom
order status presents (interactions, *Order statuses* and *The order page › Next card*), where
an order's follow-ups stand, and how an order's log reads on its timeline (*Timeline*).

Each family is a table of named scenarios, each one call to the subject; the golden holds every
field it answered (defaults left out). The rules ``present`` keeps are
``tests/core/unit/test_order_presentation.py``'s.

Regenerate with ``--update-goldens`` after reading the diff.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

from pydantic import JsonValue, TypeAdapter

from etsy_listings.core.config.custom_designs import BuyerMessageKind, CustomDesignsSettings
from etsy_listings.core.config.follow_ups import (
    DELIVERY_WAIT,
    REPLY_WAIT,
    DeliveredMessage,
    FollowUpMessage,
    FollowUpsSettings,
)
from etsy_listings.core.follow_ups import (
    FollowUp,
    Progress,
    Reply,
    ReplyTurn,
    Review,
    SentOrSkipped,
    progress,
)
from etsy_listings.core.follow_ups.progress import MAX_READ_ATTEMPTS
from etsy_listings.core.orders import (
    STATUSES,
    BlockCause,
    BlockedReason,
    CustomPart,
    Deadlines,
    Event,
    Parcel,
    ProofSent,
    ReceiptFields,
    Status,
    Variant,
    Version,
)
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.orders.presentation import present
from etsy_listings.core.orders.timeline import TimelineEntry, timeline

from tests.support.goldens import check_scenarios
from tests.support.orders import LENA, PRESENTED_AT, SETTINGS, custom_part

GOLDENS = Path(__file__).parent / "presentation"
Scenarios = dict[str, Callable[[], Any]]


def _check(name: str, scenarios: Scenarios, *, update: bool) -> None:
    actual = {scenario: run() for scenario, run in scenarios.items()}
    check_scenarios(GOLDENS / f"{name}.yaml", actual, update=update)


# ------------------------------------------------------------------------- order statuses

SENT = PRESENTED_AT
_T3_DOWN = BlockedReason(
    cause="t3_not_running", detail="T3 Code isn't running.", resume="generating"
)


def _show(
    status: Status,
    settings: CustomDesignsSettings = SETTINGS,
    currency: str = "NOK",
    asked: BuyerMessageKind | None = None,
    **fields: object,
) -> dict[str, Any]:
    """``fields`` on the custom part, or on the order for the order's own (plan P2)."""
    shared = {k: v for k, v in fields.items() if k in ReceiptFields.model_fields}
    order = LENA.model_copy(update=shared)
    custom = {k: v for k, v in fields.items() if k not in shared}
    part = custom_part(status, **custom)
    shown = present(part, settings, shop_currency=currency, shared=order, asked=asked)
    return shown.model_dump(mode="json", exclude_defaults=True)


def _blocked(cause: BlockCause, detail: str, resume: Status, **reason: Any) -> dict[str, Any]:
    blocked = BlockedReason(cause=cause, detail=detail, resume=resume, **reason)
    return _show("blocked", blocked_reason=blocked)


def _sent_proofs(n: int) -> list[ProofSent]:
    return [ProofSent(at=SENT, version="a")] * n


_SENT_V1 = {
    "versions": [
        Version(id="v1", model="gpt-image-2", made_at=SENT - timedelta(hours=2), role="sent"),
        Version(id="v2", model="gpt-image-2", made_at=SENT + timedelta(hours=1)),
    ],
    "current_version": "v2",
    "proofs_sent": [ProofSent(at=SENT - timedelta(hours=1), version="v1")],
}
_THREE_VERSIONS = [
    Version(id=f"v{n}", model="gpt-image-2", made_at=SENT + timedelta(hours=hours))
    for n, hours in ((1, -3), (2, -2), (3, 1))
]
_DEADLINES = Deadlines(reminder=SENT + timedelta(hours=12), print_anyway=SENT + timedelta(hours=36))


def _extra_revision(price: Decimal | None, currency: str) -> Callable[[], Any]:
    settings = CustomDesignsSettings(extra_revision_price=price)
    return lambda: _show("extra_revision_requested", settings, currency, revisions_used=3)


ORDER_STATUSES: Scenarios = {
    **{
        f"{status}": lambda status=status: _show(
            status, blocked_reason=_T3_DOWN if status == "blocked" else None
        )
        for status in STATUSES
    },
    "review revision": lambda: _show(
        "awaiting_review",
        proofs_sent=_sent_proofs(1),
        versions=[
            Version(id="a", model="gpt-image-2", made_at=SENT, role="sent"),
            Version(id="b", model="nano-banana-2", made_at=SENT),
        ],
        current_version="b",
    ),
    "the first revision past the free ones": lambda: _show(
        "proof_ready", proofs_sent=_sent_proofs(3), revisions_used=2
    ),
    "a later extra revision": lambda: _show(
        "proof_ready", proofs_sent=_sent_proofs(4), revisions_used=3
    ),
    "one free revision set": lambda: _show(
        "proof_ready",
        CustomDesignsSettings(free_revisions=1),
        proofs_sent=_sent_proofs(2),
        revisions_used=1,
    ),
    "no version picked": lambda: _show("awaiting_review", current_version=None),
    "an extra revision at the default price in NOK": _extra_revision(Decimal("5.50"), "NOK"),
    "an extra revision in USD": _extra_revision(Decimal("5.50"), "USD"),
    "an extra revision at $8 in NOK": _extra_revision(Decimal(8), "NOK"),
    "an extra revision in EUR": _extra_revision(Decimal("5.50"), "EUR"),
    "an extra revision with no price set": _extra_revision(None, "NOK"),
    "proof sent with its deadlines from settings": lambda: _show(
        "proof_sent",
        CustomDesignsSettings(reply_within_hours=12, print_anyway_after_hours=36),
        deadlines=_DEADLINES,
        proofs_sent=_sent_proofs(1),
    ),
    "a photo too dark to use": lambda: _show(
        "needs_photo", photo_problem="Half of Maple's face is in shadow."
    ),
    "a new photo asked for": lambda: _show("needs_photo", asked="photo-request"),
    "an extra revision priced": lambda: _show(
        "extra_revision_requested", asked="extra-revision-price", revisions_used=3
    ),
    "generating a revision": lambda: _show("generating", proofs_sent=_sent_proofs(1)),
    "blocked on the print file while finishing": lambda: _blocked(
        "print_file", "The print file is too small.", "finishing"
    ),
    "blocked on the provider": lambda: _blocked("provider", "Kie is out of credits.", "generating"),
    "blocked on the print file while generating": lambda: _blocked(
        "print_file", "Kie is out of credits.", "generating"
    ),
    "a failed design run": lambda: _blocked("run_failed", "Kie: 402.", "generating"),
    "an approved order blocked on its print file": lambda: _blocked(
        "print_file", "Too small.", "approved", problems=["Too small."]
    ),
    "on hold in a numbered Printify order": lambda: _show(
        "on_hold_in_printify",
        printify_order_id="6b0f4ef6771a6333bd0cad52",
        printify_order_label="28877318.6",
    ),
    "on hold before Printify numbers the order": lambda: _show(
        "on_hold_in_printify", printify_order_id="6748F2C1"
    ),
    "shipped with UPS": lambda: _show(
        "shipped", parcels=[Parcel(number="1Z999AA10123456784", carrier="UPS")]
    ),
    "a buyer without a first name": lambda: _show("awaiting_review", buyer_first_name=None),
    "free until the first proof": lambda: _show(
        "awaiting_review", **(_SENT_V1 | {"proofs_sent": []})
    ),
    **{
        f"{used} revisions used": lambda used=used: _show(
            "awaiting_review", **(_SENT_V1 | {"revisions_used": used})
        )
        for used in range(4)
    },
    "no version to edit": lambda: _show("proof_ready", versions=[], current_version=None),
    "candidates before the first proof": lambda: _show(
        "proof_ready", versions=_THREE_VERSIONS, current_version="v3"
    ),
    "revisions after the first proof": lambda: _show(
        "proof_ready",
        versions=_THREE_VERSIONS,
        current_version="v3",
        proofs_sent=[ProofSent(at=SENT - timedelta(hours=1), version="v2")],
    ),
}


def test_each_order_status_reads_as_the_golden(*, update_goldens: bool) -> None:
    _check("order_statuses", ORDER_STATUSES, update=update_goldens)


# ------------------------------------------------------------------------------ follow-ups

ORDERED = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)
SHIPPED = ORDERED + timedelta(days=3)
DELIVERED = SHIPPED + timedelta(days=4)
CHECKED_IN = DELIVERED + timedelta(days=1, hours=2)
REPLIED = CHECKED_IN + timedelta(hours=5)
_FOLLOW_UPS = FollowUpsSettings()
_PROGRESS = TypeAdapter(Progress)


def _order(**fields: object) -> FollowUp:
    return FollowUp(receipt=4270000001, ordered_at=ORDERED, buyer_first_name="Sam", **fields)


def _sent(at: datetime) -> SentOrSkipped:
    return SentOrSkipped(sent_at=at)


@dataclass(frozen=True)
class _Case:
    """A follow-up and its replies as the conversation holds them."""

    follow_up: FollowUp
    replies: list[Reply] = field(default_factory=list)

    def but(self, *replies: Reply, **fields: object) -> _Case:
        said = [*self.replies, *replies]
        turns = [ReplyTurn(message_id=r.message_id) for r in said]
        f = self.follow_up.model_copy(update={"replies": turns, **fields})
        return _Case(f, said)


def _checked_in(*replies: Reply, **fields: object) -> _Case:
    f = _order(
        shipped_at=SHIPPED,
        delivered_at=DELIVERED,
        messages={"shipped": _sent(SHIPPED), "delivered": _sent(CHECKED_IN)},
        **fields,
    )
    return _Case(f).but(*replies)


def _reply(text: str = "Love it!", **fields: Any) -> Reply:
    said = Reply(
        message_id="m1",
        text=text,
        at=REPLIED,
        reading=None,
        read_by=None,
        note=None,
        read_attempts=0,
        read_error=None,
        sent_at=None,
    )
    return replace(said, **fields)


def _progress(
    case: _Case | FollowUp, now: datetime, settings: FollowUpsSettings = _FOLLOW_UPS
) -> Callable[[], Any]:
    found = case if isinstance(case, _Case) else _Case(case)

    def run() -> dict[str, Any]:
        shown = progress(found.follow_up, found.replies, settings, now)
        derived = {"group": shown.group, "tone": shown.tone, "reply_action": shown.reply_action}
        dumped: dict[str, Any] = _PROGRESS.dump_python(shown, mode="json", exclude_defaults=True)
        return dumped | derived

    return run


_SHIPPED_SENT = {"shipped_at": SHIPPED, "messages": {"shipped": _sent(SHIPPED)}}
_HAPPY = _checked_in(_reply(reading="happy"))
_UNREAD = _reply(read_attempts=MAX_READ_ATTEMPTS, read_error="no provider")

FOLLOW_UPS: Scenarios = {
    "not shipped": _progress(_order(), SHIPPED),
    "not shipped with a ship-by date": _progress(_order(ship_by=SHIPPED), ORDERED),
    "shipped": _progress(_order(shipped_at=SHIPPED), SHIPPED + timedelta(hours=1)),
    "on the way": _progress(_order(**_SHIPPED_SENT), SHIPPED + timedelta(days=1)),
    "arrived before the shipped message": _progress(
        _order(shipped_at=SHIPPED, delivered_at=DELIVERED), DELIVERED + timedelta(hours=1)
    ),
    "delivered, check-in scheduled": _progress(
        _order(delivered_at=DELIVERED, **_SHIPPED_SENT), DELIVERED + timedelta(hours=23)
    ),
    "delivered, check-in due": _progress(
        _order(delivered_at=DELIVERED, **_SHIPPED_SENT), DELIVERED + timedelta(days=1)
    ),
    "check-in set to send at once": _progress(
        _order(shipped_at=SHIPPED, delivered_at=DELIVERED),
        DELIVERED,
        FollowUpsSettings(delivered=DeliveredMessage(after_days=0)),
    ),
    "waiting for a reply": _progress(_checked_in(), CHECKED_IN + timedelta(days=2)),
    "no reply": _progress(_checked_in(), CHECKED_IN + REPLY_WAIT + timedelta(minutes=1)),
    "a reply being read": _progress(_checked_in(_reply()), REPLIED),
    "a reply the reader couldn't read": _progress(_checked_in(_UNREAD), REPLIED),
    "a long reply the reader couldn't read": _progress(
        _checked_in(_reply("x " * 80, read_attempts=MAX_READ_ATTEMPTS)), REPLIED
    ),
    "a happy reply": _progress(_HAPPY, REPLIED),
    "a review request prepared early": _progress(
        _checked_in(review_request_queued_at=CHECKED_IN + timedelta(days=1)),
        CHECKED_IN + timedelta(days=1),
    ),
    **{
        f"a reply read as {reading}": _progress(_checked_in(_reply(reading=reading)), REPLIED)
        for reading in ("unhappy", "question", "unclear")
    },
    "a closed order whose buyer writes happily again": _progress(
        _checked_in(_reply(reading="unhappy")).but(
            _reply(
                "Sorted, love it", message_id="m2", at=REPLIED + timedelta(hours=2), reading="happy"
            )
        ),
        REPLIED + timedelta(hours=2),
    ),
    "a handled reply": _progress(
        _checked_in(_reply(reading="unhappy"), handled_at=REPLIED + timedelta(hours=1)),
        REPLIED + timedelta(hours=1),
    ),
    "a handled reply the buyer writes after": _progress(
        _checked_in(_reply(reading="unhappy"), handled_at=REPLIED + timedelta(hours=1)).but(
            _reply("Still wrong", message_id="m2", at=REPLIED + timedelta(hours=2))
        ),
        REPLIED + timedelta(hours=2),
    ),
    "review requested": _progress(
        _HAPPY.but(messages={**_HAPPY.follow_up.messages, "review-request": _sent(REPLIED)}),
        REPLIED,
    ),
    "already reviewed": _progress(
        _checked_in(_reply(reading="happy"), review=Review(rating=5, text="Great tee", at=REPLIED)),
        REPLIED,
    ),
    "reviewed before any reply": _progress(
        _checked_in(review=Review(rating=5, at=REPLIED)), REPLIED
    ),
    "reviewed before the check-in": _progress(
        _order(shipped_at=SHIPPED, delivered_at=DELIVERED, review=Review(rating=4, at=DELIVERED)),
        DELIVERED + timedelta(days=2),
    ),
    "the shipped message turned off": _progress(
        _order(shipped_at=SHIPPED),
        SHIPPED,
        FollowUpsSettings(shipped=FollowUpMessage(send=False)),
    ),
    "the review request turned off": _progress(
        _HAPPY, REPLIED, FollowUpsSettings(review_request=FollowUpMessage(send=False))
    ),
    "skipped as too late": _progress(
        _order(shipped_at=SHIPPED, messages={"shipped": SentOrSkipped(skipped="late")}),
        SHIPPED + timedelta(days=5),
    ),
    "skipped by the seller": _progress(
        _order(shipped_at=SHIPPED, messages={"shipped": SentOrSkipped(skipped="seller")}),
        SHIPPED + timedelta(hours=1),
    ),
    "never reported delivered": _progress(
        _order(**_SHIPPED_SENT), SHIPPED + DELIVERY_WAIT + timedelta(days=1)
    ),
    "delivered with no shipped message, check-in due": _progress(
        _order(shipped_at=SHIPPED, delivered_at=DELIVERED), CHECKED_IN
    ),
    "cancelled before shipping": _progress(_order(cancelled_at=SHIPPED), SHIPPED),
    "cancelled after shipping": _progress(
        _order(shipped_at=SHIPPED, cancelled_at=SHIPPED), SHIPPED
    ),
    "a buyer named with an s": _progress(
        _checked_in(_reply(read_attempts=MAX_READ_ATTEMPTS)).but(buyer_first_name="James"),
        REPLIED,
    ),
}


def test_each_follow_up_standing_reads_as_the_golden(*, update_goldens: bool) -> None:
    _check("follow_ups", FOLLOW_UPS, update=update_goldens)


# -------------------------------------------------------------------------------- timeline

AT = datetime(2026, 12, 2, 14, 0, tzinfo=UTC)
RUN = "4271093384-1"


def _timeline_order(**fields: object) -> CustomPart:
    values: dict[str, object] = {
        "receipt": 4271093384,
        "listing": "western-pet-portrait-tee",
        "variant": Variant(colour="Ivory", size="L"),
    }
    return CustomPart.model_validate(values | fields)


def _event(kind: str, n: int = 0, **payload: JsonValue) -> Event:
    return Event.model_validate(
        {"id": f"{kind}-{n}", "at": AT + timedelta(minutes=n), "kind": kind, "payload": payload}
    )


def _entries(*events: Event, order: CustomPart | None = None) -> Callable[[], Any]:
    """Every entry, hidden ones included."""

    def run() -> list[dict[str, Any]]:
        entries: list[TimelineEntry] = timeline(order or _timeline_order(), OrderLog(events))
        return [e.model_dump(mode="json", exclude_defaults=True) for e in entries]

    return run


def _run(n: int = 0, **payload: JsonValue) -> Event:
    return _event("agent_run", n, run=RUN, **payload)


PLACED = _event("order", 0, title="Order placed", colour="Ivory", size="L", photos=1)
RAN = _run(
    2,
    job="generate",
    outcome="finished",
    link="https://t3.example/thread/abc",
    summary="Two versions; one regenerated for stray text.",
    spend=0.11,
    versions=["v1", "v2"],
)
STEP = _event("app", 1, run=RUN, step="Checking likeness")
SENT_PHOTO = _event(
    "app",
    0,
    note="The buyer sent a new photo in Etsy Messages; the photo check runs again.",
    photo="photo/message-1.jpg",
    replaced="photo/1.jpg",
)

_OUTCOMES: list[tuple[str, str, dict[str, JsonValue]]] = [
    ("edit", "asking", {}),
    ("classify", "completed", {}),
    ("classify", "failed", {}),
    ("edit", "timed_out", {}),
    ("edit", "completed", {"versions": ["v3"]}),
    ("session", "completed", {"versions": ["v4", "v5"]}),
    ("edit", "failed", {"error": "It stopped."}),
]

TIMELINE: Scenarios = {
    "the app's steps": _entries(PLACED, RAN),
    "status and silent changes": _entries(
        _event("status", 0, to="paid", trigger="intake"),
        _event("changed", 1, what="mockup"),
        _event("changed", 2, what="run", run=RUN),
    ),
    "a run's progress line": _entries(STEP),
    "a finished run's progress line": _entries(STEP, RAN),
    "a session's progress lines": _entries(
        _run(0, job="edit", outcome="interactive", thread="t"),
        _event("app", 1, run=RUN, step="Saved version v3.", version="v3"),
    ),
    **{
        f"{job} run {outcome}": _entries(_run(0, job=job, outcome=outcome, **payload))
        for job, outcome, payload in _OUTCOMES
    },
    "the photo the buyer sent": _entries(SENT_PHOTO),
    "warnings, drafts and notes": _entries(
        _event("warning", 0, title="T3 Code isn't running", detail="Nothing was generated."),
        _event(
            "app", 1, title="Reminder drafted", detail="Send it.", drafted="reminder", text="Hi"
        ),
        _event("app", 2, note="Closed: no delivery was reported."),
        _event("app", 3, title="Print file ready", detail="Upscaled"),
    ),
    "an unreadable line": _entries(_run(0, title="Something")),
    "an order cleared by retention": _entries(
        RAN,
        _event("app", 1, note="Sent.", photo="photo/message-1.jpg"),
        order=_timeline_order(buyer_data_deleted_at=AT),
    ),
}


def test_each_timeline_entry_reads_as_the_golden(*, update_goldens: bool) -> None:
    _check("timeline", TIMELINE, update=update_goldens)
