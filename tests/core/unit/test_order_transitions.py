"""The order transition table (technical design, *Orders › Statuses*; design.md,
*Order states*, *Revise*, *Silence*; ADR-0063).

``TABLE`` below is the table written out by hand from design.md: each trigger,
the statuses it may leave, and where it goes. Every trigger is tried from
every status, so each refused transition is pinned too.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.orders import (
    STATUSES,
    BlockedReason,
    CustomPart,
    Deadlines,
    Order,
    OrderNotFoundError,
    OrderStore,
    Parcel,
    ProofSent,
    ReceiptFields,
    Status,
    Variant,
    Version,
    new_event,
    transitions,
)
from etsy_listings.core.orders.transitions import TransitionRefusedError
from etsy_listings.core.workspace.workspace import Workspace

RECEIPT = 4270811257
ORDERED = datetime(2026, 12, 1, 18, 38, tzinfo=UTC)
SENT = datetime(2026, 12, 2, 9, 12, tzinfo=UTC)
NOW = datetime(2026, 12, 5, 9, 0, tzinfo=UTC)
LATER = NOW + timedelta(days=2)
SETTINGS = CustomDesignsSettings()

Trigger = Callable[[OrderStore], CustomPart]

TRIGGERS: dict[str, Trigger] = {
    "run_requested photo-check": lambda s: transitions.run_requested(
        s, RECEIPT, job="photo-check", at=NOW
    ),
    "run_requested generate": lambda s: transitions.run_requested(
        s, RECEIPT, job="generate", at=NOW
    ),
    "run_requested edit": lambda s: transitions.run_requested(s, RECEIPT, job="edit", at=NOW),
    "photo_checked ok": lambda s: transitions.photo_checked(s, RECEIPT, problem=None, at=NOW),
    "photo_checked problem": lambda s: transitions.photo_checked(
        s, RECEIPT, problem="Half of her face is in shadow.", at=NOW
    ),
    "run_finished": lambda s: transitions.run_finished(s, RECEIPT, at=NOW),
    "blocked": lambda s: transitions.blocked(
        s, RECEIPT, cause="t3_not_running", detail="T3 Code isn't running", at=NOW
    ),
    "retried": lambda s: transitions.retried(s, RECEIPT, at=NOW),
    "version_picked": lambda s: transitions.version_picked(s, RECEIPT, version="r1", at=NOW),
    "proof_sent": lambda s: transitions.proof_sent(s, RECEIPT, at=NOW, settings=SETTINGS),
    "reminder_sent": lambda s: transitions.reminder_sent(s, RECEIPT, at=NOW),
    "reply_classified approval": lambda s: transitions.reply_classified(
        s, RECEIPT, classification="approval", at=NOW, settings=SETTINGS
    ),
    "reply_classified changes": lambda s: transitions.reply_classified(
        s, RECEIPT, classification="changes", at=NOW, settings=SETTINGS
    ),
    "reply_classified question": lambda s: transitions.reply_classified(
        s, RECEIPT, classification="question", at=NOW, settings=SETTINGS
    ),
    "question_answered": lambda s: transitions.question_answered(
        s, RECEIPT, at=NOW, settings=SETTINGS
    ),
    "deadline_passed reminder": lambda s: transitions.deadline_passed(
        s, RECEIPT, deadline="reminder", now=NOW
    ),
    "deadline_passed print_anyway": lambda s: transitions.deadline_passed(
        s, RECEIPT, deadline="print_anyway", now=NOW
    ),
    "print_file_ready": lambda s: transitions.print_file_ready(s, RECEIPT, at=NOW),
    "printify_status on_hold": lambda s: transitions.printify_status(
        s, RECEIPT, status="on_hold", printify_order_id="6748F2C1", at=NOW
    ),
    "printify_status in_production": lambda s: transitions.printify_status(
        s, RECEIPT, status="in_production", printify_order_id="6748F2C1", at=NOW
    ),
    "shipment": lambda s: transitions.shipment(
        s, RECEIPT, parcel=Parcel(number="1Z999AA10123456784", carrier="ups"), at=NOW
    ),
    "closed": lambda s: transitions.closed(s, RECEIPT, at=NOW),
    "cancelled": lambda s: transitions.cancelled(s, RECEIPT, at=NOW),
}

_WAITING_ON_BUYER: dict[Status, Status] = dict.fromkeys(
    ("proof_sent", "silent", "reminder_sent"), "approved"
)
_EDITABLE: tuple[Status, ...] = (
    "awaiting_review",
    "proof_ready",
    "changes_requested",
    "question",
    "awaiting_seller",
    "extra_revision_requested",
)
_ANSWERABLE: tuple[Status, ...] = ("question", "awaiting_seller", "extra_revision_requested")

TABLE: dict[str, dict[Status, Status]] = {
    "run_requested photo-check": {"paid": "photo_check", "needs_photo": "photo_check"},
    "run_requested generate": dict.fromkeys(("needs_photo", *_EDITABLE), "generating"),
    "run_requested edit": dict.fromkeys(_EDITABLE, "generating"),
    "photo_checked ok": {"photo_check": "generating"},
    "photo_checked problem": {"photo_check": "needs_photo"},
    "run_finished": {"generating": "awaiting_review"},
    "blocked": dict.fromkeys(("photo_check", "generating", "approved", "finishing"), "blocked"),
    # The blocked order in this table was blocked while generating.
    "retried": {"blocked": "generating"},
    "version_picked": {"awaiting_review": "proof_ready", "proof_ready": "proof_ready"},
    "proof_sent": {"awaiting_review": "proof_sent", "proof_ready": "proof_sent"},
    "reminder_sent": {"proof_sent": "reminder_sent", "silent": "reminder_sent"},
    "reply_classified approval": {**_WAITING_ON_BUYER, **dict.fromkeys(_ANSWERABLE, "approved")},
    # The order in this table has used no revisions, so a change request is made.
    "reply_classified changes": dict.fromkeys(
        ("proof_sent", "silent", "reminder_sent", *_ANSWERABLE), "changes_requested"
    ),
    "reply_classified question": dict.fromkeys(
        ("proof_sent", "silent", "reminder_sent", *_ANSWERABLE), "question"
    ),
    "question_answered": {"question": "proof_sent", "awaiting_seller": "proof_sent"},
    "deadline_passed reminder": {"proof_sent": "silent"},
    "deadline_passed print_anyway": _WAITING_ON_BUYER,
    "print_file_ready": {"approved": "finishing"},
    "printify_status on_hold": {"finishing": "on_hold_in_printify"},
    "printify_status in_production": {
        "finishing": "in_production",
        "on_hold_in_printify": "in_production",
    },
    # A later shipment of a shipped order records its tracking number and stays shipped.
    "shipment": dict.fromkeys(("on_hold_in_printify", "in_production", "shipped"), "shipped"),
    "closed": {"shipped": "closed"},
    "cancelled": {
        status: "cancelled"
        for status in STATUSES
        if status not in ("in_production", "shipped", "closed", "cancelled")
    },
}


@pytest.fixture
def store(workspace_root: Path) -> OrderStore:
    return OrderStore(Workspace.discover(root_override=workspace_root))


def _order(status: Status = "paid", **fields: object) -> CustomPart:
    """An order far enough along that every trigger's own preconditions hold: two versions,
    one proof sent, its deadlines passed, and a block that came from generating."""
    values: dict[str, object] = {
        "receipt": RECEIPT,
        "listing": "metal-pet-portrait-tee",
        "variant": Variant(colour="Crimson", size="M"),
        "status": status,
        "versions": [
            Version(id="r0", model="gpt-image-2", made_at=ORDERED, role="sent"),
            Version(id="r1", model="nano-banana-2", made_at=SENT),
        ],
        "current_version": "r1",
        "proofs_sent": [ProofSent(at=SENT, version="r0")],
        "deadlines": Deadlines(
            reminder=SENT + timedelta(hours=24), print_anyway=SENT + timedelta(hours=48)
        ),
        "blocked_reason": (
            BlockedReason(
                cause="t3_not_running", detail="T3 Code isn't running", resume="generating"
            )
            if status == "blocked"
            else None
        ),
    }
    return CustomPart.model_validate(values | fields)


def _at(store: OrderStore, status: Status, **fields: object) -> CustomPart:
    """``fields`` on the custom part, or on the order for the order's own (plan P2)."""
    shared = {k: v for k, v in fields.items() if k in ReceiptFields.model_fields}
    order = _order(status, **{k: v for k, v in fields.items() if k not in shared})
    receipt = {"receipt": RECEIPT, "ordered_at": ORDERED, "buyer_first_name": "Marco"}
    start = ReceiptFields.model_validate(receipt | shared)
    store.create_custom(
        order, new_event("status", ORDERED, to=status, trigger="test"), fields=start
    )
    return order


@pytest.mark.parametrize("status", STATUSES)
@pytest.mark.parametrize("trigger", TRIGGERS)
def test_each_trigger_moves_only_from_its_source_states(
    store: OrderStore, trigger: str, status: Status
) -> None:
    before = _at(store, status)
    events_before = store.events(RECEIPT)
    target = TABLE[trigger].get(status)

    if target is None:
        with pytest.raises(TransitionRefusedError):
            TRIGGERS[trigger](store)
        assert store.require_custom(RECEIPT) == before
        assert store.events(RECEIPT) == events_before
        return

    after = TRIGGERS[trigger](store)
    assert after.status == target
    assert store.require_custom(RECEIPT) == after
    status_events = [e for e in store.events(RECEIPT)[len(events_before) :] if e.kind == "status"]
    if target == status:
        assert status_events == []
    else:
        assert [(e.payload["from"], e.payload["to"]) for e in status_events] == [(status, target)]
        assert status_events[0].payload["trigger"] == trigger.split()[0]


def test_intake_creates_a_paid_order_once(store: OrderStore) -> None:
    placed = _order(versions=[], current_version=None, proofs_sent=[], deadlines=None)

    assert transitions.intake(store, placed, at=ORDERED)
    assert not transitions.intake(store, placed.model_copy(update={"listing": "x"}), at=NOW)

    assert store.require_custom(RECEIPT).status == "paid"
    assert store.require_custom(RECEIPT).listing == "metal-pet-portrait-tee"
    assert [(e.kind, e.payload["to"]) for e in store.events(RECEIPT)] == [("status", "paid")]


def test_intake_refuses_an_order_past_paid(store: OrderStore) -> None:
    with pytest.raises(TransitionRefusedError):
        transitions.intake(store, _order("generating"), at=ORDERED)
    assert store.load_custom(RECEIPT) is None


def test_a_failed_photo_check_keeps_its_sentence_and_a_passing_one_clears_it(
    store: OrderStore,
) -> None:
    _at(store, "photo_check")
    failed = transitions.photo_checked(store, RECEIPT, problem="Too dark.", at=NOW)
    assert failed.photo_problem == "Too dark."

    transitions.run_requested(store, RECEIPT, job="photo-check", at=NOW)
    assert transitions.photo_checked(store, RECEIPT, problem=None, at=NOW).photo_problem is None


def test_an_edit_needs_a_version_to_edit(store: OrderStore) -> None:
    _at(store, "awaiting_review", versions=[], current_version=None, proofs_sent=[])

    with pytest.raises(TransitionRefusedError):
        transitions.run_requested(store, RECEIPT, job="edit", at=NOW)
    assert transitions.run_requested(store, RECEIPT, job="generate", at=NOW).status == "generating"


def test_picking_a_version_the_order_does_not_have_is_refused(store: OrderStore) -> None:
    _at(store, "awaiting_review")

    with pytest.raises(TransitionRefusedError):
        transitions.version_picked(store, RECEIPT, version="nope", at=NOW)
    assert transitions.version_picked(store, RECEIPT, version="r0", at=NOW).current_version == "r0"


def test_the_first_proof_starts_the_reply_clock_from_settings_and_uses_no_revision(
    store: OrderStore,
) -> None:
    _at(store, "proof_ready", proofs_sent=[], deadlines=None, current_version="r0")
    settings = CustomDesignsSettings(reply_within_hours=12, print_anyway_after_hours=36)

    sent = transitions.proof_sent(store, RECEIPT, at=SENT, settings=settings)

    assert sent.deadlines == Deadlines(
        reminder=datetime(2026, 12, 2, 21, 12, tzinfo=UTC),
        print_anyway=datetime(2026, 12, 3, 21, 12, tzinfo=UTC),
    )
    assert sent.proofs_sent == [ProofSent(at=SENT, version="r0")]
    assert sent.revisions_used == 0
    version = sent.version("r0")
    assert version is not None
    assert version.role == "sent"


def test_each_revision_restarts_the_clock_and_counts_against_the_free_ones(
    store: OrderStore,
) -> None:
    _at(store, "awaiting_review", current_version="r1")
    later = SENT + timedelta(days=1)

    sent = transitions.proof_sent(store, RECEIPT, at=later, settings=SETTINGS)

    assert sent.revisions_used == 1
    assert sent.deadlines == Deadlines(
        reminder=later + timedelta(hours=24), print_anyway=later + timedelta(hours=48)
    )
    assert [p.version for p in sent.proofs_sent] == ["r0", "r1"]


def test_a_proof_needs_a_current_version(store: OrderStore) -> None:
    _at(store, "awaiting_review", current_version=None)

    with pytest.raises(TransitionRefusedError):
        transitions.proof_sent(store, RECEIPT, at=NOW, settings=SETTINGS)


@pytest.mark.parametrize(
    ("free", "used", "target"),
    [
        (2, 0, "changes_requested"),
        (2, 2, "changes_requested"),
        (2, 3, "extra_revision_requested"),
        (2, 4, "extra_revision_requested"),
        (0, 0, "changes_requested"),
        (0, 1, "extra_revision_requested"),
        (5, 5, "changes_requested"),
        (5, 6, "extra_revision_requested"),
    ],
)
def test_the_free_revisions_and_the_first_extra_one_are_made_and_later_ones_wait_on_the_seller(
    store: OrderStore, free: int, used: int, target: Status
) -> None:
    _at(store, "proof_sent", revisions_used=used)

    asked = transitions.reply_classified(
        store,
        RECEIPT,
        classification="changes",
        at=NOW,
        settings=CustomDesignsSettings(free_revisions=free),
    )

    assert asked.status == target
    assert asked.deadlines is None


def test_another_change_request_on_an_extra_revision_request_leaves_it_waiting(
    store: OrderStore,
) -> None:
    _at(store, "extra_revision_requested", revisions_used=3, deadlines=None)
    before = store.events(RECEIPT)

    asked = transitions.reply_classified(
        store, RECEIPT, classification="changes", at=NOW, settings=SETTINGS
    )

    assert asked.status == "extra_revision_requested"
    assert store.events(RECEIPT) == before


def test_make_it_anyway_runs_the_edit_on_an_extra_revision_request(store: OrderStore) -> None:
    _at(store, "extra_revision_requested", revisions_used=3, deadlines=None)

    made = transitions.run_requested(store, RECEIPT, job="edit", at=NOW)

    assert made.status == "generating"
    assert made.revisions_used == 3


def test_only_the_revision_after_the_free_ones_is_the_first_extra_one() -> None:
    first_extra = [
        used
        for used in range(5)
        if transitions.revisions(
            _order("awaiting_review", revisions_used=used), SETTINGS
        ).next_is_first_extra
    ]

    assert first_extra == [SETTINGS.free_revisions]


def test_an_approval_approves_the_proof_the_buyer_saw_and_stops_the_clock(
    store: OrderStore,
) -> None:
    _at(store, "proof_sent")

    approved = transitions.reply_classified(
        store, RECEIPT, classification="approval", at=NOW, settings=SETTINGS
    )

    assert approved.current_version == "r0"
    assert [(v.id, v.role) for v in approved.versions] == [("r0", "approved"), ("r1", "candidate")]
    assert approved.deadlines is None


def test_a_note_changes_nothing(store: OrderStore) -> None:
    before = _at(store, "proof_sent")
    events = store.events(RECEIPT)

    after = transitions.reply_classified(
        store, RECEIPT, classification="note", at=NOW, settings=SETTINGS
    )

    assert after == before
    assert store.events(RECEIPT) == events


def test_answering_a_question_restarts_the_reply_clock(store: OrderStore) -> None:
    _at(store, "question", deadlines=None)

    answered = transitions.question_answered(store, RECEIPT, at=NOW, settings=SETTINGS)

    assert answered.deadlines == Deadlines(
        reminder=NOW + timedelta(hours=24), print_anyway=NOW + timedelta(hours=48)
    )


@pytest.mark.parametrize("deadline", ["reminder", "print_anyway"])
def test_a_deadline_not_yet_due_is_refused(store: OrderStore, deadline: str) -> None:
    _at(store, "proof_sent")
    early = SENT + timedelta(hours=23)

    with pytest.raises(TransitionRefusedError):
        transitions.deadline_passed(store, RECEIPT, deadline=deadline, now=early)  # type: ignore[arg-type]  # -- the parametrised literal
    assert store.require_custom(RECEIPT).status == "proof_sent"


def test_print_anyway_approves_the_latest_proof(store: OrderStore) -> None:
    _at(store, "reminder_sent")

    printed = transitions.deadline_passed(store, RECEIPT, deadline="print_anyway", now=NOW)

    assert printed.status == "approved"
    assert printed.current_version == "r0"
    version = printed.version("r0")
    assert version is not None
    assert version.role == "approved"
    assert store.events(RECEIPT)[-1].payload["deadline"] == "print_anyway"


@pytest.mark.parametrize("source", ["photo_check", "generating", "approved", "finishing"])
def test_a_retry_returns_a_blocked_order_where_it_was(store: OrderStore, source: Status) -> None:
    _at(store, source)

    blocked = transitions.blocked(
        store, RECEIPT, cause="t3_not_running", detail="T3 Code isn't running", at=NOW
    )
    assert blocked.blocked_reason == BlockedReason(
        cause="t3_not_running", detail="T3 Code isn't running", resume=source
    )

    retried = transitions.retried(store, RECEIPT, at=NOW)
    assert retried.status == source
    assert retried.blocked_reason is None


def test_printify_on_hold_records_the_printify_order(store: OrderStore) -> None:
    _at(store, "finishing")

    transitions.printify_status(
        store, RECEIPT, status="on_hold", printify_order_id="6748F2C1", label="28877318.6", at=NOW
    )

    order = store.require(RECEIPT)
    assert (order.printify_order_id, order.printify_order_label) == ("6748F2C1", "28877318.6")


def test_each_parcel_is_recorded_once_on_the_order(store: OrderStore) -> None:
    _at(store, "in_production", printify_approval_url="https://printify.example/1")
    first = Parcel(number="1Z999AA10123456784", carrier="ups", pushed_at=NOW)
    second = Parcel(number="9400111899223197428490", carrier="usps", pushed_at=LATER)

    transitions.shipment(store, RECEIPT, parcel=first, at=NOW)
    transitions.shipment(store, RECEIPT, parcel=first, at=LATER)
    shipped = transitions.shipment(store, RECEIPT, parcel=second, at=LATER)

    assert shipped.status == "shipped"
    order = store.require(RECEIPT)
    assert order.parcels == [first, second]
    assert (order.shipped_at, order.printify_approval_url) == (NOW, None)
    assert [e.payload["to"] for e in store.events(RECEIPT) if e.kind == "status"] == [
        "in_production",
        "shipped",
    ]


def test_a_cancelled_order_stops_its_clock(store: OrderStore) -> None:
    _at(store, "proof_sent")

    assert transitions.cancelled(store, RECEIPT, at=NOW).deadlines is None


@pytest.mark.parametrize(
    ("status", "fields", "needed"),
    [
        pytest.param("on_hold_in_printify", {"printify_order_id": "65f1c0de"}, True, id="on-hold"),
        # A create that timed out may have made one; PR 17 looks it up by external_id.
        pytest.param("finishing", {"printify_order_id": None}, True, id="finishing"),
        pytest.param("blocked", {"printify_create_started": NOW}, True, id="blocked-mid-create"),
        pytest.param("approved", {}, False, id="approved"),
        pytest.param("proof_sent", {}, False, id="proof-sent"),
    ],
)
def test_cancelling_records_whether_printify_may_hold_an_order_to_cancel(
    store: OrderStore, status: Status, fields: dict[str, object], *, needed: bool
) -> None:
    _at(store, status, **fields)

    assert transitions.cancelled(store, RECEIPT, at=NOW).printify_cancel_needed is needed


def test_a_transition_on_a_missing_order_is_refused(store: OrderStore) -> None:
    with pytest.raises(OrderNotFoundError):
        transitions.run_finished(store, RECEIPT, at=NOW)


QUESTIONS: dict[str, tuple[Callable[[CustomPart], bool], frozenset[Status]]] = {
    "after_shipping": (transitions.after_shipping, frozenset({"shipped", "closed"})),
    "awaiting_photo": (transitions.awaiting_photo, frozenset({"needs_photo"})),
    "extra_revision_waiting": (
        transitions.extra_revision_waiting,
        frozenset({"extra_revision_requested"}),
    ),
    "edit_due": (transitions.edit_due, frozenset({"changes_requested"})),
    "versions_in_review": (transitions.versions_in_review, frozenset({"awaiting_review"})),
    "was_cancelled": (transitions.was_cancelled, frozenset({"cancelled"})),
    "part_ended": (transitions.part_ended, frozenset({"closed", "cancelled"})),
}
"""Each lifecycle question the table answers, and the statuses it answers yes for."""


@pytest.mark.parametrize("status", STATUSES)
@pytest.mark.parametrize("question", QUESTIONS)
def test_each_lifecycle_question_says_yes_only_for_its_statuses(
    question: str, status: Status
) -> None:
    ask, yes = QUESTIONS[question]

    assert ask(_order(status)) is (status in yes)


@pytest.mark.parametrize("status", STATUSES)
def test_a_custom_order_is_finished_only_once_cancelled(status: Status) -> None:
    """A delivered custom order is not finished: its follow-up carries on."""
    fields = ReceiptFields(receipt=RECEIPT, ordered_at=ORDERED)
    order = Order(**dict(fields), custom=_order(status))

    assert transitions.finished(order) is (status == "cancelled")


@pytest.mark.parametrize(
    ("cancelled_at", "finished"), [(None, False), (NOW, True)], ids=["open", "cancelled"]
)
def test_a_regular_order_is_finished_once_cancelled_on_etsy(
    cancelled_at: datetime | None, *, finished: bool
) -> None:
    order = Order(receipt=RECEIPT, ordered_at=ORDERED, delivered_at=NOW, cancelled_at=cancelled_at)

    assert transitions.finished(order) is finished


@pytest.mark.parametrize("status", STATUSES)
def test_an_order_in_a_run_s_step_is_due_that_run(status: Status) -> None:
    due = {"photo_check": "photo-check", "generating": "generate"}.get(status)
    order = _order(status)

    assert transitions.run_due(order) == due
    assert [
        j for j in ("photo-check", "generate", "edit") if transitions.in_run_step(order, j)
    ] == ([] if due is None else ["photo-check"] if due == "photo-check" else ["generate", "edit"])
