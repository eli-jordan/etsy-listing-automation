"""A receipt's one timeline and stepper, built in core from its custom order's log, its follow-up
and its conversation (ADR-0069): each message once by its id, with the send it was and how it
reads, so the pages only lay it out. The cases include the ones the order page once merged by
comparing words."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups.views import view
from etsy_listings.core.application.orders import buyer_replies
from etsy_listings.core.application.orders.buyer_replies import AgentReading, CapturedMessage
from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.application.receipts import reports
from etsy_listings.core.application.receipts.reports import SentReport
from etsy_listings.core.application.receipts.stages import (
    carried_on,
    custom_stages,
    follow_up_stages,
)
from etsy_listings.core.application.receipts.timeline import REDACTED, receipt_timeline
from etsy_listings.core.config.follow_ups import FollowUpsSettings
from etsy_listings.core.conversations import ConversationStore, FollowUpRead, Message
from etsy_listings.core.follow_ups import FollowUp, ReplyTurn, Review, SentOrSkipped
from etsy_listings.core.follow_ups.model import Parcel
from etsy_listings.core.follow_ups.replies import replies
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    ReceiptFields,
    Variant,
    Version,
    new_event,
    transitions,
)
from etsy_listings.core.orders.events import AppNote
from etsy_listings.core.orders.presentation import present
from etsy_listings.core.orders.runs import AgentThread, save_order_thread
from etsy_listings.core.orders.timeline import BuyerReading, TimelineEntry
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing, set_follow_up_message
from tests.support.follow_ups import FollowUps

RECEIPT = 4269902218
NOW = datetime(2026, 12, 6, 12, 0, tzinfo=UTC)
ORDERED = NOW - timedelta(days=8)
MODEL = "nano-banana-2.1"


class NoRuns:
    def edit(self, receipt: int, *, notes: str, at: datetime) -> None:
        return None


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    messages = {"proof": {"text": "Here's your proof"}}
    edit_listing(
        workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}], "messages": messages}
    )
    set_follow_up_message(workspace_root, "shipped", "It's on its way")
    set_follow_up_message(workspace_root, "delivered", "Did it arrive?")
    set_follow_up_message(workspace_root, "review-request", "Would you leave a review?")
    return Workspace.discover(root_override=workspace_root)


def _custom(workspace: Workspace, *, buyer: str | None = "Lena") -> OrderStore:
    store = OrderStore(workspace)
    order = CustomPart(
        receipt=RECEIPT,
        listing=FIXTURE_LISTING,
        variant=Variant(colour="Ivory", size="M"),
    )
    transitions.intake(
        store,
        order,
        at=ORDERED,
        fields=ReceiptFields(receipt=RECEIPT, ordered_at=ORDERED, buyer_first_name=buyer),
    )
    transitions.run_requested(store, RECEIPT, job="photo-check", at=ORDERED)
    transitions.photo_checked(store, RECEIPT, problem=None, at=ORDERED)
    versions = [Version(id="v1", model=MODEL, made_at=ORDERED)]
    store.update_custom(RECEIPT, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, RECEIPT, at=ORDERED, current="v1")
    return store


def _ship(workspace: Workspace, store: OrderStore) -> None:
    settings = workspace.capture_settings().custom_designs
    at = NOW - timedelta(days=5)
    transitions.proof_sent(store, RECEIPT, at=ORDERED, settings=settings)
    transitions.reply_classified(
        store, RECEIPT, classification="approval", at=at, settings=settings
    )
    transitions.print_file_ready(store, RECEIPT, at=at)
    transitions.printify_status(store, RECEIPT, status="on_hold", printify_order_id="p1", at=at)
    transitions.shipment(store, RECEIPT, parcel=Parcel(carrier="USPS", number="9400"), at=at)


def _follow_up(workspace: Workspace, **fields: object) -> FollowUp:
    found = FollowUp(
        receipt=RECEIPT,
        ordered_at=ORDERED,
        shipped_at=NOW - timedelta(days=5),
        delivered_at=NOW - timedelta(days=3),
        **fields,
    )
    FollowUps(workspace).save(found)
    return found


def _said(message_id: str, text: str, sender: str, at: datetime | None) -> CapturedMessage:
    return CapturedMessage.model_validate(
        {"id": message_id, "sender": sender, "text": text, "at": at}
    )


def _timeline(workspace: Workspace) -> list[TimelineEntry]:
    found = receipts.load(workspace, RECEIPT)
    assert found is not None
    return [e for e in receipt_timeline(workspace, found) if not e.hidden]


def _messages(workspace: Workspace) -> list[tuple[str, str | None, str | None]]:
    return [
        (e.kind, e.message, e.tag)
        for e in _timeline(workspace)
        if e.kind in ("buyer_message", "seller_message")
    ]


@pytest.mark.parametrize(
    ("parcel_url", "expected"),
    [
        (None, "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400"),
        (
            "https://easyordertracking.aftership.com/9400",
            "https://easyordertracking.aftership.com/9400",
        ),
    ],
)
def test_a_saved_tracking_note_links_to_its_parcel(
    workspace: Workspace, parcel_url: str | None, expected: str
) -> None:
    store = _custom(workspace)
    _ship(workspace, store)
    _follow_up(workspace, parcels=[Parcel(number="9400", carrier="USPS", url=parcel_url)])
    title = "Sent tracking 9400 (USPS) to Etsy, which emailed the buyer."
    event = new_event(AppNote(note=title), NOW)
    store.append(RECEIPT, event)

    [entry] = [entry for entry in _timeline(workspace) if entry.id == event.id]
    assert (entry.title, entry.title_link) == (title, expected)


def test_an_undated_opening_message_stays_before_the_dated_check_in(workspace: Workspace) -> None:
    _follow_up(workspace)
    check_in = NOW - timedelta(days=2)
    reports.record_sent(
        workspace,
        SentReport(
            receipt=RECEIPT, message_id="s1", kind="delivered", text="Did it arrive?", at=check_in
        ),
        now=NOW,
    )
    captured = [
        _said("m1", "Thanks!", "buyer", None),
        _said("s1", "Did it arrive?", "seller", check_in),
    ]

    reports.record_captured(workspace, RECEIPT, captured, at=NOW)

    assert _messages(workspace) == [
        ("buyer_message", "Thanks!", None),
        ("seller_message", "Did it arrive?", "Check-in"),
    ]
    assert not FollowUps(workspace).require(RECEIPT).replies


def test_a_late_capture_inserts_older_messages_and_keeps_the_etsy_sequence(
    workspace: Workspace,
) -> None:
    _follow_up(workspace)
    shipped = _said("shipped", "On its way", "seller", NOW - timedelta(days=4))
    delivered = _said("delivered", "Did it arrive?", "seller", NOW - timedelta(days=1))
    thanks = _said("early", "Thanks!", "buyer", None)
    later = _said("late", "It fits", "buyer", None)
    reports.record_captured(workspace, RECEIPT, [shipped, delivered, later], at=NOW)

    for _ in range(2):
        reports.record_captured(workspace, RECEIPT, [thanks, shipped], at=NOW)

    correspondence = [entry for entry in _timeline(workspace) if entry.message]
    assert [entry.id for entry in correspondence] == ["early", "shipped", "delivered", "late"]
    assert [entry.time_known for entry in correspondence] == [False, True, True, False]


def test_backfill_repairs_a_reply_assigned_to_the_wrong_side_of_the_check_in(
    workspace: Workspace,
) -> None:
    _follow_up(workspace, replies=[ReplyTurn(message_id="early")], handled_at=NOW)
    sent = NOW - timedelta(days=1)
    reports.record_sent(
        workspace,
        SentReport(
            receipt=RECEIPT, message_id="s1", kind="delivered", text="Did it arrive?", at=sent
        ),
        now=sent,
    )
    observed = [
        _said("early", "Thanks for shipping", "buyer", None),
        _said("s1", "Did it arrive?", "seller", sent),
        _said("late", "It fits!", "buyer", None),
    ]

    result = reports.record_captured(workspace, RECEIPT, observed, at=NOW, history_complete=True)

    assert result is not None
    assert result.history_verified is True
    follow_up = FollowUps(workspace).require(RECEIPT)
    assert [turn.message_id for turn in follow_up.replies] == ["late"]
    assert follow_up.handled_at is None


def test_a_capture_without_overlap_cannot_verify_saved_history(workspace: Workspace) -> None:
    _follow_up(workspace)
    original = _said("m1", "The first message", "buyer", ORDERED)
    later = _said("m2", "A later message", "buyer", NOW)
    reports.record_captured(workspace, RECEIPT, [original], at=NOW)

    result = reports.record_captured(workspace, RECEIPT, [later], at=NOW, history_complete=True)

    assert result is not None
    assert result.history_verified is False
    assert [entry.id for entry in _timeline(workspace) if entry.message] == ["m1", "m2"]


def test_a_backfilled_check_in_reply_does_not_replace_the_latest_reply(
    workspace: Workspace,
) -> None:
    _follow_up(workspace)
    sent = NOW - timedelta(days=1)
    check_in = _said("s1", "Did it arrive?", "seller", sent)
    reports.record_sent(
        workspace,
        SentReport(receipt=RECEIPT, message_id="s1", kind="delivered", text=check_in.text, at=sent),
        now=sent,
    )
    late = _said("late", "It shrank after the wash", "buyer", None)
    early = _said("early", "It arrived", "buyer", None)
    reports.record_captured(workspace, RECEIPT, [check_in, late], at=NOW)
    reports.record_captured(workspace, RECEIPT, [check_in, early, late], at=NOW)

    follow_up = FollowUps(workspace).require(RECEIPT)
    conversation = ConversationStore(workspace).load(RECEIPT)
    assert [reply.message_id for reply in replies(follow_up, conversation)] == ["early", "late"]


def test_a_custom_order_shows_its_log_and_its_conversation_in_time_order(
    workspace: Workspace,
) -> None:
    store = _custom(workspace)
    proof = SentReport(
        receipt=RECEIPT, message_id="s1", kind="proof", text="Here's your proof", at=ORDERED
    )
    reports.record_sent(workspace, proof, now=ORDERED + timedelta(minutes=1))
    asked = _said("m1", "Could his collar be red?", "buyer", ORDERED + timedelta(hours=1))
    reports.record_captured(workspace, RECEIPT, [asked], at=ORDERED + timedelta(hours=1))
    reading = AgentReading(["m1"], "changes", "Make it red", "Wants red")
    buyer_replies.apply_reading(
        workspace, RECEIPT, reading, NoRuns(), at=ORDERED + timedelta(hours=2)
    )

    shown = _timeline(workspace)

    sent, reply = [e for e in shown if e.kind in ("buyer_message", "seller_message")]
    assert (sent.id, sent.who, sent.message, sent.versions) == (
        "s1",
        "You",
        "Here's your proof",
        ["v1"],
    )
    assert (reply.id, reply.who, reply.message) == ("m1", "Lena", "Could his collar be red?")
    assert reply.reading == BuyerReading(
        classification="changes", action="Revision 1 of 2 free: the design agent edits it"
    )
    assert [e.at for e in shown] == sorted(e.at for e in shown)
    assert store.require_custom(RECEIPT).status == "changes_requested"


def test_the_sellers_rerun_is_a_line_and_the_message_reads_as_it_now(
    workspace: Workspace,
) -> None:
    _custom(workspace, buyer=None)
    settings = workspace.capture_settings().custom_designs
    transitions.proof_sent(OrderStore(workspace), RECEIPT, at=ORDERED, settings=settings)
    asked = _said("m1", "Is it red?", "buyer", ORDERED + timedelta(hours=1))
    reports.record_captured(workspace, RECEIPT, [asked], at=ORDERED + timedelta(hours=1))
    buyer_replies.apply_reading(
        workspace, RECEIPT, AgentReading(["m1"], "note", "", None), NoRuns(), at=NOW
    )
    rerun = buyer_replies.SellerReading("m1", "question")
    buyer_replies.apply_reading(workspace, RECEIPT, rerun, NoRuns(), at=NOW + timedelta(minutes=1))

    shown = _timeline(workspace)

    [message] = [e for e in shown if e.kind == "buyer_message"]
    assert (message.who, message.reading) == (
        "The buyer",
        BuyerReading(classification="question", action=None),
    )
    assert shown[-1].title == "Re-run as Question."


def test_a_message_edited_on_etsy_shows_once(workspace: Workspace) -> None:
    """The extension read the message again after the buyer edited it: one Etsy id, one entry."""
    _custom(workspace)
    first = _said("m1", "Can his ears stay floppy?", "buyer", NOW)
    edited = _said("m1", "Can his ears stay floppy please?", "buyer", NOW)
    reports.record_captured(workspace, RECEIPT, [first], at=NOW)
    reports.record_captured(workspace, RECEIPT, [edited], at=NOW + timedelta(hours=1))

    assert _messages(workspace) == [("buyer_message", "Can his ears stay floppy?", None)]


def test_two_messages_with_the_same_words_both_show(workspace: Workspace) -> None:
    _custom(workspace)
    said = [
        _said("m1", "Thank you!", "buyer", NOW),
        _said("m2", "Thank you!", "buyer", NOW + timedelta(days=1)),
    ]
    reports.record_captured(workspace, RECEIPT, said, at=NOW + timedelta(days=1))

    assert [e.id for e in _timeline(workspace) if e.kind == "buyer_message"] == ["m1", "m2"]


def test_a_shipped_custom_order_carries_on_with_its_follow_up(workspace: Workspace) -> None:
    store = _custom(workspace)
    _ship(workspace, store)
    save_order_thread(workspace, RECEIPT, AgentThread(thread_id="t1", link="http://t3/t1"))
    _follow_up(
        workspace,
        messages={"shipped": SentOrSkipped(skipped="seller")},
        review=Review(rating=5, text="Lovely", at=NOW),
    )
    check_in = SentReport(
        receipt=RECEIPT,
        message_id="s7",
        kind="delivered",
        text="Did it arrive?",
        at=NOW - timedelta(days=1),
    )
    reports.record_sent(workspace, check_in, now=NOW - timedelta(days=1))
    reply = _said("m8", "It's perfect", "buyer", NOW - timedelta(hours=20))
    reports.record_captured(workspace, RECEIPT, [reply], at=NOW - timedelta(hours=20))
    read = FollowUpRead(
        at=NOW, recorded_at=NOW, messages=["m8"], by="ai", value="happy", note="loves it"
    )
    ConversationStore(workspace).append(RECEIPT, read)

    shown = _timeline(workspace)

    assert _messages(workspace) == [
        ("seller_message", "Did it arrive?", "Check-in"),
        ("buyer_message", "It's perfect", None),
        ("buyer_message", None, None),
    ]
    [reply_entry] = [e for e in shown if e.id == "m8"]
    assert (reply_entry.reply_reading, reply_entry.detail, reply_entry.link) == (
        "happy",
        "loves it",
        "http://t3/t1",
    )
    facts = [e.title for e in shown if e.id.startswith("follow-up-")]
    assert facts == ["Delivered", "Left a review ★★★★★"]


def test_a_check_in_marked_sent_shows_its_draft_until_the_extension_reads_it(
    workspace: Workspace,
) -> None:
    _follow_up(workspace)
    drafted = "Hi Sam, did your tee arrive safely?"
    actions.mark_sent_by_hand(workspace, RECEIPT, "delivered", text=drafted, at=NOW)

    assert _messages(workspace) == [("seller_message", drafted, "Check-in")]

    seen = _said("s9", "Hi Sam, did your tee arrive safely? x", "seller", NOW)
    reports.record_captured(workspace, RECEIPT, [seen], at=NOW + timedelta(hours=1))

    assert _messages(workspace) == [
        ("seller_message", "Hi Sam, did your tee arrive safely? x", "Check-in")
    ]


def test_a_regular_order_shows_every_follow_up_fact(workspace: Workspace) -> None:
    _follow_up(workspace, cancelled_at=NOW)

    shown = [(e.id, e.who, e.kind, e.title) for e in _timeline(workspace)]

    assert shown == [
        ("follow-up-ordered", f"Order #{RECEIPT}", "order", "Ordered"),
        ("follow-up-shipped", "App", "status", "Shipped"),
        ("follow-up-delivered", "App", "status", "Delivered"),
        ("follow-up-cancelled", "App", "status", "Cancelled on Etsy"),
    ]


def test_a_redacted_conversation_says_its_words_were_deleted(workspace: Workspace) -> None:
    _follow_up(workspace)
    said = Message(message_id="m1", sender="buyer", text="Hello", at=NOW, recorded_at=NOW)
    conversations = ConversationStore(workspace)
    conversations.append(RECEIPT, said)
    conversations.redact(RECEIPT, at=NOW)

    [entry] = [e for e in _timeline(workspace) if e.kind == "buyer_message"]
    assert (entry.message, entry.title) == (None, REDACTED)


def test_the_stepper_carries_a_shipped_order_on_from_delivered(workspace: Workspace) -> None:
    store = _custom(workspace)
    _ship(workspace, store)
    f = _follow_up(workspace, messages={"delivered": SentOrSkipped(sent_at=NOW)})
    found = receipts.load(workspace, RECEIPT)
    assert found is not None
    order = store.require_custom(RECEIPT)
    settings = workspace.capture_settings().custom_designs
    shared = store.require(RECEIPT)
    own = custom_stages(order, present(order, settings, shop_currency="USD", shared=shared), shared)
    shown = view(workspace, f, found.conversation, FollowUpsSettings(), NOW)

    stages = carried_on(own, follow_up_stages(f, shown.progress))

    assert [(s.name, s.state) for s in stages] == [
        ("Photo", "done"),
        ("Proof", "done"),
        ("Buyer approval", "done"),
        ("Printing", "done"),
        ("Shipped", "done"),
        ("Delivered", "done"),
        ("Check-in", "done"),
        ("Review", "todo"),
    ]


def test_a_shipped_order_s_stages_say_what_happened_and_when(workspace: Workspace) -> None:
    store = _custom(workspace)
    _ship(workspace, store)
    order = store.require_custom(RECEIPT).model_copy(update={"printify_create_started": NOW})
    shared = store.require(RECEIPT)
    settings = workspace.capture_settings().custom_designs

    stages = custom_stages(
        order, present(order, settings, shop_currency="USD", shared=shared), shared
    )

    notes = {s.name: (s.note, s.at) for s in stages}
    assert notes["Proof"] == ("Proof 1 sent", ORDERED)
    assert notes["Printing"] == ("Sent to Printify", NOW)
    assert notes["Shipped"][0] == "USPS"
    assert notes["Photo"] == (None, None)


def test_a_reviewed_order_s_review_stage_shows_its_stars(workspace: Workspace) -> None:
    review = Review(rating=4, at=NOW)
    f = _follow_up(workspace, review=review)
    shown = view(workspace, f, ConversationStore(workspace).load(RECEIPT), FollowUpsSettings(), NOW)

    last = follow_up_stages(f, shown.progress)[-1]

    assert (last.name, last.state, last.note, last.at) == ("Review", "done", "★★★★", NOW)


def test_a_cancelled_order_s_stepper_stops_where_it_was(workspace: Workspace) -> None:
    f = FollowUp(receipt=RECEIPT, ordered_at=ORDERED, cancelled_at=NOW)
    replies = [ReplyTurn(message_id="none")]
    found = f.model_copy(update={"replies": replies})
    shown = view(
        workspace, found, ConversationStore(workspace).load(RECEIPT), FollowUpsSettings(), NOW
    )

    assert [s.state for s in follow_up_stages(found, shown.progress)] == [
        "done",
        "todo",
        "todo",
        "todo",
        "todo",
    ]
