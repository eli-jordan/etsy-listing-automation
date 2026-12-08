"""How each order status reads to the seller (interactions, *Order statuses* and
*The order page › Next card*; technical design, *Orders › Statuses*).

The expected labels, groups, stages and Next cards are copied from
interactions.md's tables and the prototype's cards (``_order.ts``), not from
the code.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.orders import (
    STATUSES,
    BlockCause,
    BlockedReason,
    CustomPart,
    Deadlines,
    Parcel,
    ProofSent,
    ReceiptFields,
    Status,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.presentation import (
    STAGES,
    NextAction,
    NextTool,
    Presentation,
    present,
)

SENT = datetime(2026, 12, 2, 9, 41, tzinfo=UTC)
SETTINGS = CustomDesignsSettings()


def _order(status: Status, **fields: object) -> CustomPart:
    values: dict[str, object] = {
        "receipt": 4269902218,
        "listing": "western-pet-portrait-tee",
        "variant": Variant(colour="Ivory", size="M"),
        "status": status,
        "versions": [Version(id="a", model="gpt-image-2", made_at=SENT)],
        "current_version": "a",
    }
    return CustomPart.model_validate(values | fields)


LENA = ReceiptFields(
    receipt=4269902218, ordered_at=SENT - timedelta(days=2), buyer_first_name="Lena"
)


def _show(status: Status, **fields: object) -> Presentation:
    """``fields`` on the custom part, or on the order for the order's own (plan P2)."""
    shared = {k: v for k, v in fields.items() if k in ReceiptFields.model_fields}
    order = LENA.model_copy(update=shared)
    custom = {k: v for k, v in fields.items() if k not in shared}
    return present(_order(status, **custom), SETTINGS, shop_currency="NOK", shared=order)


# Status → (label, group, stage, stage marked as a warning). interactions, *Order statuses*;
# the stage is the prototype's STAGE_OF, with design.md's internal states folded in.
EXPECTED: dict[Status, tuple[str, str, str, bool]] = {
    "paid": ("Generating", "waiting", "Photo", False),
    "photo_check": ("Generating", "waiting", "Photo", False),
    "needs_photo": ("Needs a clearer photo", "needs_you", "Photo", True),
    "generating": ("Generating", "waiting", "Proof", False),
    "awaiting_review": ("Pick a proof", "needs_you", "Proof", False),
    "proof_ready": ("Pick a proof", "needs_you", "Proof", False),
    "changes_requested": ("Generating", "waiting", "Proof", False),
    "proof_sent": ("Proof sent", "waiting", "Buyer approval", False),
    "silent": ("Proof sent", "waiting", "Buyer approval", False),
    "reminder_sent": ("Proof sent", "waiting", "Buyer approval", False),
    "question": ("Buyer asked a question", "needs_you", "Buyer approval", False),
    "awaiting_seller": ("Buyer asked a question", "needs_you", "Buyer approval", False),
    "extra_revision_requested": ("Extra revision requested", "needs_you", "Buyer approval", False),
    "approved": ("Preparing print", "waiting", "Printing", False),
    "finishing": ("Preparing print", "waiting", "Printing", False),
    "on_hold_in_printify": ("Approve in Printify", "needs_you", "Printing", False),
    "in_production": ("In production", "waiting", "Printing", False),
    "shipped": ("Shipped", "done", "Shipped", False),
    "closed": ("Shipped", "done", "Shipped", False),
    "cancelled": ("Cancelled", "done", "Photo", False),
    "blocked": ("Blocked", "needs_you", "Proof", True),
}


def test_every_status_is_presented() -> None:
    assert set(EXPECTED) == set(STATUSES)
    assert STAGES == ("Photo", "Proof", "Buyer approval", "Printing", "Shipped")


@pytest.mark.parametrize("status", STATUSES)
def test_each_status_has_its_label_group_and_stage(status: Status) -> None:
    blocked = BlockedReason(cause="t3_not_running", detail="T3 isn't running", resume="generating")
    shown = _show(status, blocked_reason=blocked if status == "blocked" else None)

    label, group, stage, warning = EXPECTED[status]
    assert (shown.label, shown.group, STAGES[shown.stage], shown.stage_warning) == (
        label,
        group,
        stage,
        warning,
    )


def test_a_revision_waiting_to_be_sent_reads_review_revision() -> None:
    shown = _show(
        "awaiting_review",
        proofs_sent=[ProofSent(at=SENT, version="a")],
        versions=[
            Version(id="a", model="gpt-image-2", made_at=SENT, role="sent"),
            Version(id="b", model="nano-banana-2", made_at=SENT),
        ],
        current_version="b",
    )

    assert shown.label == "Review revision"
    assert shown.next.title == "Check revision 1, then send it to Lena"
    assert shown.next.body.endswith("Sending it uses 1 of Lena's 2 free revisions.")
    assert shown.next.primary == NextAction(
        label="Send revision 1 for approval", does="etsy", message="revised-proof"
    )
    assert shown.next.secondary == [
        NextTool(label="Edit again", tool="design"),
        NextTool(label="Adjust mockup", tool="mockup"),
    ]


def test_the_first_revision_past_the_free_ones_sends_the_no_additional_cost_proof() -> None:
    shown = _show(
        "proof_ready",
        proofs_sent=[ProofSent(at=SENT, version="a")] * 3,
        revisions_used=2,
    )

    assert shown.next.title == "Check revision 3, then send it to Lena"
    assert shown.next.body.endswith(
        "Lena has used the 2 free revisions. The message says this one comes at no additional "
        "cost, but further revisions will cost extra."
    )
    assert shown.next.primary == NextAction(
        label="Send revision 3 for approval", does="etsy", message="extra-revised-proof"
    )


def test_a_later_extra_revision_sends_the_usual_revised_proof() -> None:
    shown = _show(
        "proof_ready",
        proofs_sent=[ProofSent(at=SENT, version="a")] * 4,
        revisions_used=3,
    )

    assert shown.next.body.endswith("Lena has used the 2 free revisions, so this one is extra.")
    assert shown.next.primary == NextAction(
        label="Send revision 4 for approval", does="etsy", message="revised-proof"
    )


def test_the_first_extra_revision_follows_the_free_revisions_setting() -> None:
    order = _order(
        "proof_ready", proofs_sent=[ProofSent(at=SENT, version="a")] * 2, revisions_used=1
    )

    card = present(
        order, CustomDesignsSettings(free_revisions=1), shop_currency="NOK", shared=LENA
    ).next

    assert card.primary is not None
    assert card.primary.message == "extra-revised-proof"


def test_the_proof_button_fills_no_message_until_a_version_is_picked() -> None:
    """The extension's panel can't attach a proof with no version, so the hand-off names
    none."""
    shown = _show("awaiting_review", current_version=None)

    assert shown.next.primary == NextAction(label="Send proof for approval", does="etsy")


def test_an_extra_revision_request_offers_reply_with_price_and_make_it_anyway() -> None:
    card = _show("extra_revision_requested", revisions_used=3).next

    assert card.title == "Lena asked for an extra revision"
    assert card.body == (
        "Lena has had 3 revisions, past the 2 free ones and the extra one at no cost, and asked "
        "for another change. Reply with the price, then create a custom order in the "
        "conversation for $5.50 (Etsy prices it in the shop's currency, about NOK 55), with "
        "free shipping. Once Lena has paid, press Make it anyway."
    )
    assert card.primary == NextAction(
        label="Reply with price", does="etsy", message="extra-revision-price"
    )
    assert card.make_anyway
    assert card.secondary == []


@pytest.mark.parametrize(
    ("price", "currency", "says"),
    [
        (Decimal("5.50"), "USD", "conversation for $5.50, with free shipping"),
        (Decimal(8), "NOK", "for $8.00 (Etsy prices it in the shop's currency, about NOK 80)"),
        (Decimal("5.50"), "EUR", "for $5.50 (Etsy prices it in the shop's currency), with"),
        (None, "NOK", "for your extra revision fee (Etsy prices it in NOK), with free shipping"),
    ],
)
def test_the_custom_order_reminder_follows_the_price_and_the_shop_s_currency(
    price: Decimal | None, currency: str, says: str
) -> None:
    order = _order("extra_revision_requested", revisions_used=3)

    settings = CustomDesignsSettings(extra_revision_price=price)
    card = present(order, settings, shop_currency=currency, shared=LENA).next

    assert says in card.body


@pytest.mark.parametrize("status", ["approved", "finishing"])
def test_preparing_print_waits_with_a_disabled_button(status: Status) -> None:
    card = _show(status).next

    assert card.title == "Approved: making the print file"
    assert card.body.startswith("Lena approved the proof. ")
    assert card.primary == NextAction(label="Preparing print…", does="wait")
    assert card.secondary == []
    assert not card.make_anyway


def test_pick_a_proof_sends_the_proof_and_offers_both_tools() -> None:
    card = _show("awaiting_review").next

    assert card.title == "Pick the design for Lena's proof"
    assert card.primary == NextAction(label="Send proof for approval", does="etsy", message="proof")
    assert card.secondary == [
        NextTool(label="Refine design", tool="design"),
        NextTool(label="Adjust mockup", tool="mockup"),
    ]


def test_proof_sent_gives_the_reminder_and_print_anyway_times_from_settings() -> None:
    deadlines = Deadlines(
        reminder=SENT + timedelta(hours=12), print_anyway=SENT + timedelta(hours=36)
    )
    order = _order("proof_sent", deadlines=deadlines, proofs_sent=[ProofSent(at=SENT, version="a")])
    settings = CustomDesignsSettings(reply_within_hours=12, print_anyway_after_hours=36)

    card = present(order, settings, shop_currency="NOK", shared=LENA).next

    assert card.title == "Waiting for Lena to reply"
    assert card.body == (
        "If Lena hasn't replied within 12 hours, the app drafts a reminder. After 36 hours the "
        "proof counts as approved and prints, and the app drafts a printing notice, as the "
        "listing says."
    )
    assert card.primary == NextAction(label="Send a reminder now", does="etsy", message="reminder")
    assert (card.reminder_at, card.print_anyway_at) == (deadlines.reminder, deadlines.print_anyway)


def test_proof_sent_uses_the_default_24_and_48_hours() -> None:
    body = _show("proof_sent").next.body

    assert "within 24 hours" in body
    assert "After 48 hours" in body


def test_a_silent_buyer_has_a_reminder_drafted_and_a_sent_one_has_none_left_to_send() -> None:
    silent = _show("silent").next
    assert silent.title == "No reply from Lena yet"
    assert silent.primary == NextAction(label="Send the reminder", does="etsy", message="reminder")

    reminded = _show("reminder_sent").next
    assert reminded.title == "Reminder sent to Lena"
    assert reminded.primary is None
    assert "After 48 hours" in reminded.body


def test_needs_a_clearer_photo_quotes_the_photo_check() -> None:
    card = _show("needs_photo", photo_problem="Half of Maple's face is in shadow.").next

    assert card.title == "Ask Lena for a new photo"
    assert card.body.startswith("Half of Maple's face is in shadow. Nothing was generated.")
    assert card.primary == NextAction(
        label="Ask for a new photo", does="etsy", message="photo-request"
    )
    assert card.secondary == [NextTool(label="Generate anyway", tool="design")]


@pytest.mark.parametrize("status", ["paid", "photo_check", "generating", "changes_requested"])
def test_generating_waits_with_a_disabled_button(status: Status) -> None:
    card = _show(status).next

    assert card.primary == NextAction(label="Generating…", does="wait")
    assert card.secondary == []


def test_the_design_agent_card_says_where_the_order_goes_next() -> None:
    first = _show("generating").next
    assert first.title == "The design agent is working"
    assert "moves to Pick a proof" in first.body

    revising = _show("generating", proofs_sent=[ProofSent(at=SENT, version="a")]).next
    assert "moves to Review revision" in revising.body


def test_blocked_because_t3_is_not_running_asks_to_start_it() -> None:
    reason = BlockedReason(cause="t3_not_running", detail="T3 isn't running", resume="generating")

    card = _show("blocked", blocked_reason=reason).next

    assert card.title == "Start T3 Code"
    assert card.body == (
        "The design agent runs through T3 Code, and T3 isn't running on this computer. Open T3 "
        "Code and the app retries at the next hourly sync, or retry now."
    )
    assert card.primary == NextAction(label="Retry now", does="retry")


def test_blocked_for_another_reason_shows_it_on_the_stage_it_stopped() -> None:
    reason = BlockedReason(
        cause="print_file", detail="The print file is too small.", resume="finishing"
    )

    shown = _show("blocked", blocked_reason=reason)

    assert STAGES[shown.stage] == "Printing"
    assert shown.next.title == "The order is blocked"
    assert shown.next.body.startswith("The print file is too small.")
    assert shown.next.primary == NextAction(label="Retry now", does="retry")


@pytest.mark.parametrize("cause", ["provider", "print_file"])
def test_a_block_nothing_retries_by_itself_asks_for_retry_now(cause: BlockCause) -> None:
    """Only T3 Code being down is retried hourly (``blocked_retry``, ADR-0065)."""
    reason = BlockedReason(cause=cause, detail="Kie is out of credits.", resume="generating")

    card = _show("blocked", blocked_reason=reason).next

    assert card.body == "Kie is out of credits. Fix that, then retry now."
    assert "hourly" not in card.body
    assert card.primary == NextAction(label="Retry now", does="retry")


def test_a_failed_design_run_points_at_its_agent_session_and_waits_for_a_retry() -> None:
    reason = BlockedReason(cause="run_failed", detail="Kie: 402.", resume="generating")

    card = _show("blocked", blocked_reason=reason).next

    assert card.title == "The design run failed"
    assert card.body == (
        "Kie: 402. Open the agent session from the timeline to see what happened, then retry."
    )
    assert card.primary == NextAction(label="Retry now", does="retry")


def test_approve_in_printify_opens_the_on_hold_order_in_its_store_s_order_list() -> None:
    """Printify's order number is ``<store id>.<n>`` (spike 3's ``28877318.6`` in store
    28877318), and its order list searches by it: the link opens that one order's row."""
    card = _show(
        "on_hold_in_printify",
        printify_order_id="6b0f4ef6771a6333bd0cad52",
        printify_order_label="28877318.6",
    ).next

    assert card.title == "Approve the order in Printify"
    assert "Printify order 28877318.6 is on hold" in card.body
    assert card.primary == NextAction(
        label="Approve in Printify",
        does="printify",
        url="https://printify.com/app/store/28877318/orders/1?sort=-created_at&searchKey=28877318.6",
    )


def test_approve_in_printify_opens_the_order_list_before_printify_numbers_the_order() -> None:
    card = _show("on_hold_in_printify", printify_order_id="6748F2C1").next

    assert "Printify order 6748F2C1 is on hold" in card.body
    assert card.primary == NextAction(
        label="Approve in Printify", does="printify", url="https://printify.com/app/orders"
    )


def test_shipped_tracks_with_the_carrier() -> None:
    card = _show("shipped", parcels=[Parcel(number="1Z999AA10123456784", carrier="UPS")]).next

    assert card.title == "Shipped"
    assert card.primary == NextAction(label="Track on UPS", does="track")


@pytest.mark.parametrize("status", ["question", "awaiting_seller"])
def test_a_question_is_answered_on_etsy(status: Status) -> None:
    card = _show(status).next

    assert card.primary == NextAction(label="Answer on Etsy", does="etsy")
    assert card.secondary == [NextTool(label="Edit again", tool="design")]


@pytest.mark.parametrize("status", ["in_production", "closed", "cancelled"])
def test_nothing_to_do_has_no_button(status: Status) -> None:
    assert _show(status).next.primary is None


def test_a_buyer_without_a_first_name_is_the_buyer() -> None:
    assert _show("awaiting_review", buyer_first_name=None).next.title == (
        "Pick the design for the buyer's proof"
    )


_T3_DOWN = BlockedReason(
    cause="t3_not_running", detail="T3 Code isn't running.", resume="generating"
)
_SENT_V1 = {
    "versions": [
        Version(id="v1", model="gpt-image-2", made_at=SENT - timedelta(hours=2), role="sent"),
        Version(id="v2", model="gpt-image-2", made_at=SENT + timedelta(hours=1)),
    ],
    "current_version": "v2",
    "proofs_sent": [ProofSent(at=SENT - timedelta(hours=1), version="v1")],
}


@pytest.mark.parametrize(
    ("fields", "line"),
    [
        ({"proofs_sent": []}, "Free until the first proof is sent."),
        ({}, "Sending the result uses revision 1 of 2 free."),
        ({"revisions_used": 1}, "Sending the result uses revision 2 of 2 free."),
        (
            {"revisions_used": 2},
            "Sending the result uses revision 3, the first past the 2 free, at no extra cost.",
        ),
        ({"revisions_used": 3}, "Sending the result uses revision 4, past the 2 free."),
    ],
)
def test_the_design_editor_counts_revisions_in_its_footer(
    fields: dict[str, object], line: str
) -> None:
    assert _show("awaiting_review", **(_SENT_V1 | fields)).tools.revision_line == line


@pytest.mark.parametrize(
    ("status", "reason"),
    [
        (
            "blocked",
            "T3 Code isn't running, so the design agent can't start. Start T3 Code, then retry "
            "the order.",
        ),
        ("proof_sent", "The proof is with the buyer. The editor opens again when they reply."),
        ("photo_check", "The photo check hasn't finished yet."),
        ("cancelled", "Locked: the order was cancelled."),
        (
            "approved",
            "Locked: the buyer approved this design. A new design would need a new approval.",
        ),
    ],
)
def test_the_design_editor_is_locked_with_its_reason(status: Status, reason: str) -> None:
    tools = _show(status, blocked_reason=_T3_DOWN if status == "blocked" else None).tools

    assert (tools.design_lock, tools.can_edit, tools.can_generate) == (reason, False, False)


def test_a_block_with_another_cause_names_it_in_the_design_editor() -> None:
    reason = BlockedReason(cause="provider", detail="Kie has no credits.", resume="generating")

    assert _show("blocked", blocked_reason=reason).tools.design_lock == (
        "The order is blocked: Kie has no credits. Retry the order first."
    )


@pytest.mark.parametrize(
    ("status", "starts"),
    [
        ("proof_ready", ("edit", "generate")),
        ("question", ("edit", "generate")),
        ("extra_revision_requested", ("edit", "generate")),
        ("needs_photo", ("generate",)),
        ("generating", ()),
    ],
)
def test_the_design_editor_starts_what_the_transition_table_allows(
    status: Status, starts: tuple[str, ...]
) -> None:
    tools = _show(status).tools

    assert tools.design_lock is None
    assert (tools.can_edit, tools.can_generate) == ("edit" in starts, "generate" in starts)


def test_an_order_without_a_version_has_nothing_to_edit() -> None:
    tools = _show("proof_ready", versions=[], current_version=None).tools

    assert (tools.can_edit, tools.can_generate) == (False, True)


@pytest.mark.parametrize(
    ("status", "reason"),
    [
        ("blocked", "Locked while the order is blocked: start T3 Code, then retry the order."),
        ("approved", "Locked: the buyer approved this design."),
        ("cancelled", "Locked: the order was cancelled."),
        ("proof_sent", None),
    ],
)
def test_the_mockup_dialog_is_locked_with_its_reason(status: Status, reason: str | None) -> None:
    shown = _show(status, blocked_reason=_T3_DOWN if status == "blocked" else None)

    assert shown.tools.mockup_lock == reason


def test_the_edit_pills_go_once_the_buyer_approved_and_stay_while_blocked() -> None:
    assert not _show("on_hold_in_printify").tools.edit_pills
    assert _show("blocked", blocked_reason=_T3_DOWN).tools.edit_pills


def test_an_order_blocked_on_its_print_file_is_settled() -> None:
    reason = BlockedReason(
        cause="print_file", detail="Too small.", resume="approved", problems=["Too small."]
    )
    tools = _show("blocked", blocked_reason=reason).tools

    assert not tools.edit_pills
    assert tools.design_lock == (
        "Locked: the buyer approved this design. A new design would need a new approval."
    )
    assert tools.mockup_lock == "Locked: the buyer approved this design."


def test_versions_are_candidates_until_the_first_proof_then_revisions() -> None:
    made = [SENT - timedelta(hours=3), SENT - timedelta(hours=2), SENT + timedelta(hours=1)]
    versions = [
        Version(id=f"v{n}", model="gpt-image-2", made_at=at) for n, at in enumerate(made, 1)
    ]
    sent = [ProofSent(at=SENT - timedelta(hours=1), version="v2")]

    assert _show("proof_ready", versions=versions, current_version="v3").version_labels == {
        "v1": "Candidate A",
        "v2": "Candidate B",
        "v3": "Candidate C",
    }
    shown = _show("proof_ready", versions=versions, current_version="v3", proofs_sent=sent)
    assert shown.version_labels == {"v1": "Candidate A", "v2": "Revision 0", "v3": "Revision 1"}


@pytest.mark.parametrize(
    ("status", "tone"),
    [
        ("generating", "busy"),
        ("needs_photo", "warn"),
        ("proof_ready", "accent"),
        ("proof_sent", "neutral"),
        ("shipped", "ok"),
        ("blocked", "error"),
    ],
)
def test_each_status_has_its_tag_tone(status: Status, tone: str) -> None:
    assert _show(status).tone == tone


_SENDS: dict[str | None, str] = {
    "proof": "proof_sent",
    "revised-proof": "proof_sent",
    "extra-revised-proof": "proof_sent",
    "reminder": "reminder_sent",
    None: "question_answered",
}
"""What the Next card's Etsy button moves once the extension sees it sent; the other messages
(photo request, price, printing notice) move nothing."""


def _offered(shown: Presentation) -> set[str]:
    """The transition-table rules each control ``present`` offers would run."""
    card, tools = shown.next, shown.tools
    rules: set[str] = set()
    primary = card.primary
    if primary is not None and primary.does == "retry":
        rules.add("retried")
    if primary is not None and primary.does == "etsy" and primary.message in _SENDS:
        rules.add(_SENDS[primary.message])
    if card.make_anyway:
        rules.add("run_requested edit")
    if card.print_file is not None and card.print_file.problems:
        rules.add("print_anyway")
    rules |= {"run_requested edit"} if tools.can_edit else set()
    rules |= {"run_requested generate"} if tools.can_generate else set()
    return rules


def _blocked(cause: BlockCause, resume: Status, problems: list[str] | None = None) -> CustomPart:
    reason = BlockedReason(
        cause=cause, detail="It stopped.", resume=resume, problems=problems or []
    )
    return _order("blocked", blocked_reason=reason)


_EVERY_ORDER: list[CustomPart] = [
    *(_order(status) for status in STATUSES if status != "blocked"),
    *(_order(status, **_SENT_V1) for status in ("awaiting_review", "proof_ready")),
    _order("extra_revision_requested", revisions_used=3),
    _blocked("t3_not_running", "generating"),
    _blocked("run_failed", "photo_check"),
    _blocked("provider", "generating"),
    _blocked("print_file", "approved"),
    _blocked("print_file", "approved", ["Too small."]),
    _blocked("printify", "finishing"),
]


@pytest.mark.parametrize("order", _EVERY_ORDER, ids=lambda o: o.status)
def test_every_action_present_offers_is_one_the_transition_table_allows(order: CustomPart) -> None:
    shown = present(order, SETTINGS, shop_currency="USD", shared=LENA)

    refused = {rule for rule in _offered(shown) if not transitions.allows(order, rule)}

    assert refused == set()
    assert all(
        tool.tool != "design" or shown.tools.can_edit or shown.tools.can_generate
        for tool in shown.next.secondary
    )
    assert all(
        tool.tool != "mockup" or shown.tools.mockup_lock is None for tool in shown.next.secondary
    )
