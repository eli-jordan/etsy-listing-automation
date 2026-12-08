"""``etsy-listings migrate conversations`` through ``conversation_migration`` on temp workspaces
built in the formats the app wrote before (``tests/support/old_records.py``): orders only,
follow-ups only, both records for one receipt, a second run, a dry run and the backup copy
(ADR-0069)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application import conversation_migration
from etsy_listings.core.application.conversation_migration import (
    UnmigratedWorkspaceError,
    follow_up_file,
    migrate,
    pending,
    refuse_unmigrated,
)
from etsy_listings.core.application.orders import buyer_replies
from etsy_listings.core.application.receipts import receipt as receipts
from etsy_listings.core.application.receipts.timeline import receipt_timeline
from etsy_listings.core.application.records_move import record_name
from etsy_listings.core.conversations import (
    CHECKOUT_NOTE,
    ConversationStore,
    CustomRead,
    FollowUpRead,
    Message,
)
from etsy_listings.core.follow_ups import FollowUp, replies
from etsy_listings.core.orders import CustomPart, OrderStore, ReceiptFields, Variant, transitions
from etsy_listings.core.orders.log import OrderLog
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import old_records as old
from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.follow_ups import FollowUps

RECEIPT = 4269902218
REGULAR = 4270000001
AT = datetime(2026, 11, 20, 9, 0, tzinfo=UTC)
NOW = datetime(2026, 12, 6, 12, 0, 5, tzinfo=UTC)
MODEL = "nano-banana-2.1"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}]})
    return Workspace.discover(root_override=workspace_root)


def _minutes(n: float) -> datetime:
    return AT + timedelta(minutes=n)


def _custom_order(workspace: Workspace) -> None:
    """A custom order whose log holds the lines every earlier version wrote."""
    store = OrderStore(workspace)
    order = CustomPart(
        receipt=RECEIPT,
        listing=FIXTURE_LISTING,
        variant=Variant(colour="Ivory", size="M"),
    )
    transitions.intake(
        store,
        order,
        at=AT,
        fields=ReceiptFields(receipt=RECEIPT, ordered_at=AT, buyer_first_name="Lena"),
    )
    events = workspace.order_events_file(RECEIPT)
    kept = events.read_bytes()
    old.write_log(
        workspace,
        RECEIPT,
        old.line("e1", AT, "order", title="Order placed", colour="Ivory", size="M", photos=1),
        old.line("e2", AT, "buyer_message", text="He's called Biscuit!", at_checkout=True),
        old.line(
            "e3",
            _minutes(60),
            "seller_message",
            message_id="s1",
            text="Here's your proof",
            message="proof",
            proof=1,
            versions=["v1"],
        ),
        old.line("e4", _minutes(120), "buyer_message", message_id="m1", text="Greener eyes?"),
        old.line(
            "e5",
            _minutes(121),
            "app",
            classified=["m1"],
            classification="changes",
            action="Revision 1 of 2 free: the design agent edits it",
            change_notes="Make the eyes greener",
        ),
        old.line(
            "e6",
            _minutes(122),
            "buyer_message",
            text="Greener?",
            classification="question",
            action="Waiting on your answer on Etsy",
        ),
        old.line(
            "e7",
            _minutes(130),
            "app",
            reclassified="e4",
            classification="note",
            previous="changes",
            note="Marked as Note, no reply needed.",
        ),
        old.line(
            "e8",
            _minutes(140),
            "buyer_message",
            message_id="m5",
            text="",
            attachments=["https://i.etsystatic.com/1.jpg"],
        ),
        old.line(
            "e9", _minutes(141), "app", title="Reminder drafted", detail="x", drafted="reminder"
        ),
    )
    events.write_bytes(kept + events.read_bytes())


def _regular_follow_up(workspace: Workspace) -> None:
    old.write_follow_up(
        workspace,
        old.follow_up(
            REGULAR,
            AT,
            shipped_at=_minutes(60 * 24 * 2).isoformat(),
            delivered_at=_minutes(60 * 24 * 5).isoformat(),
            messages={
                "shipped": old.sent(_minutes(60 * 24 * 2), text="On its way!", message_id="e10"),
                "delivered": old.sent(_minutes(60 * 24 * 6), text="Did it arrive safely?"),
            },
            replies=[
                old.reply(
                    "m20",
                    "Love it, thanks",
                    _minutes(60 * 24 * 6 + 30),
                    reading="happy",
                    read_by="ai",
                    note="says so",
                    read_attempts=1,
                    sent_at=_minutes(60 * 24 * 6 + 31).isoformat(),
                )
            ],
        ),
    )


def _bytes(workspace: Workspace) -> dict[str, bytes]:
    root = workspace.root
    folders = ("follow-ups", ".state")
    return {
        p.relative_to(root).as_posix(): p.read_bytes()
        for folder in folders
        for p in (root / folder).rglob("*")
        if p.is_file()
    }


def test_an_orders_only_workspace_moves_every_message_and_reading_out_of_the_log(
    workspace: Workspace,
) -> None:
    _custom_order(workspace)
    assert pending(workspace) == [RECEIPT]

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert (summary.receipts, summary.moved, summary.kept) == ([RECEIPT], 7, [])
    assert summary.changed == [f".state/orders/{RECEIPT}/events.jsonl"]
    assert summary.created == [f".state/conversations/{RECEIPT}.jsonl"]
    assert pending(workspace) == []
    kinds = [e.kind for e in OrderStore(workspace).events(RECEIPT)]
    assert "buyer_message" not in str(kinds)
    assert [e.id for e in OrderStore(workspace).events(RECEIPT) if e.kind != "status"] == [
        "e1",
        "e9",
    ]
    conversation = ConversationStore(workspace).load(RECEIPT)
    said = [(m.message_id, m.sender, m.text) for m in conversation.messages()]
    assert said == [
        (CHECKOUT_NOTE, "buyer", "He's called Biscuit!"),
        ("s1", "seller", "Here's your proof"),
        ("m1", "buyer", "Greener eyes?"),
        ("e6", "buyer", "Greener?"),
        ("m5", "buyer", ""),
    ]
    [proof] = conversation.sends()
    assert (proof.kind, proof.message_id, proof.proof, proof.versions) == ("proof", "s1", 1, ["v1"])
    reread = conversation.custom_reading("m1")
    assert reread is not None
    assert (reread.by, reread.value, reread.previous) == ("seller", "note", "changes")
    recorded = conversation.custom_reading("e6")
    assert recorded is not None
    assert (recorded.value, recorded.action) == ("question", "Waiting on your answer on Etsy")
    assert conversation.message("m5") == conversation.messages()[-1]
    assert conversation.messages()[-1].attachments == ["https://i.etsystatic.com/1.jpg"]
    assert buyer_replies.change_notes(conversation) == ""


def test_the_migrated_order_reads_as_it_did(workspace: Workspace) -> None:
    _custom_order(workspace)

    migrate(workspace, dry_run=False, now=NOW)

    found = receipts.load(workspace, RECEIPT)
    assert found is not None
    shown = [e for e in receipt_timeline(workspace, found) if not e.hidden]
    reread = next(e for e in shown if e.id == "m1")
    assert reread.reading is not None
    assert reread.reading.classification == "note"
    assert [e.title for e in shown if e.kind == "app"] == [
        "Marked as Note, no reply needed.",
        "Reminder drafted",
    ]
    log = OrderLog(OrderStore(workspace).events(RECEIPT))
    assert log.pending_draft("silent", found.conversation) is not None


def test_a_follow_ups_only_workspace_keeps_pointers_and_moves_the_words(
    workspace: Workspace,
) -> None:
    _regular_follow_up(workspace)

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert summary.receipts == [REGULAR]
    assert summary.changed == [f"follow-ups/{REGULAR}.json"]
    f = _migrated_follow_up(workspace, REGULAR)
    assert f.schema_version == 2
    assert [(t.message_id, t.read_attempts) for t in f.replies] == [("m20", 1)]
    assert f.message("shipped").message_id == "e10"
    conversation = ConversationStore(workspace).load(REGULAR)
    [reply] = replies(f, conversation)
    assert (reply.text, reply.reading, reply.read_by, reply.note) == (
        "Love it, thanks",
        "happy",
        "ai",
        "says so",
    )
    shipped, delivered = conversation.sends()
    assert (shipped.kind, shipped.message_id, shipped.how) == ("shipped", "e10", "extension")
    assert (delivered.kind, delivered.message_id, delivered.how, delivered.text) == (
        "delivered",
        None,
        "marked",
        "Did it arrive safely?",
    )
    raw = follow_up_file(workspace, REGULAR).read_bytes()
    assert b'"custom"' not in raw
    assert b"Love it" not in raw
    assert b"On its way" not in raw


def test_one_receipt_with_both_records_keeps_each_message_once(workspace: Workspace) -> None:
    """The order captured the check-in and the reply from Etsy, and the follow-up kept its own
    copies: the order page once matched them by their words."""
    _custom_order(workspace)
    checked_in = _minutes(60 * 24 * 6)
    replied = checked_in + timedelta(minutes=30)
    events = workspace.order_events_file(RECEIPT)
    captured = [
        old.line("c1", checked_in, "seller_message", message_id="s7", text="Did it arrive safely?"),
        old.line("c2", replied, "buyer_message", message_id="m9", text="It's perfect!"),
    ]
    old.write_log(workspace, 1, *captured)
    events.write_bytes(events.read_bytes() + workspace.order_events_file(1).read_bytes())
    for leftover in workspace.order_dir(1).iterdir():
        leftover.unlink()
    workspace.order_dir(1).rmdir()
    old.write_follow_up(
        workspace,
        old.follow_up(
            RECEIPT,
            AT,
            custom=True,
            delivered_at=_minutes(60 * 24 * 5).isoformat(),
            messages={"delivered": old.sent(checked_in, text="Did it  arrive safely?")},
            replies=[old.reply("m9", "It's perfect!", replied, reading="happy", read_by="seller")],
        ),
    )

    migrate(workspace, dry_run=False, now=NOW)

    conversation = ConversationStore(workspace).load(RECEIPT)
    ids = [m.message_id for m in conversation.messages()]
    assert (ids.count("s7"), ids.count("m9")) == (1, 1)
    [check_in] = [s for s in conversation.sends() if s.kind == "delivered"]
    assert (check_in.message_id, check_in.how) == ("s7", "marked")
    read = conversation.follow_up_reading("m9")
    assert read is not None
    assert (read.value, read.by) == ("happy", "seller")
    found = receipts.load(workspace, RECEIPT)
    assert found is not None
    tagged = [e for e in receipt_timeline(workspace, found) if e.tag == "Check-in"]
    assert [(e.id, e.message) for e in tagged] == [("s7", "Did it arrive safely?")]


def test_a_second_run_changes_nothing(workspace: Workspace) -> None:
    _custom_order(workspace)
    _regular_follow_up(workspace)
    migrate(workspace, dry_run=False, now=NOW)
    before = _bytes(workspace)

    again = migrate(workspace, dry_run=False, now=NOW + timedelta(hours=1))

    assert (again.receipts, again.backup) == ([], None)
    assert _bytes(workspace) == before


def test_two_buyer_messages_with_the_same_words_keep_their_etsy_ids(workspace: Workspace) -> None:
    old.write_log(
        workspace, RECEIPT, old.line("e1", AT, "buyer_message", message_id="m1", text="Hi")
    )
    old.write_follow_up(workspace, old.follow_up(RECEIPT, AT, replies=[old.reply("m2", "Hi", AT)]))

    migrate(workspace, dry_run=False, now=NOW)

    assert [m.message_id for m in ConversationStore(workspace).load(RECEIPT).messages()] == [
        "m1",
        "m2",
    ]
    assert _migrated_follow_up(workspace, RECEIPT).replies[0].message_id == "m2"


def test_retry_of_a_hand_marked_send_preserves_the_link_and_first_backup(
    workspace: Workspace,
) -> None:
    old.write_log(
        workspace, RECEIPT, old.line("e1", AT, "seller_message", message_id="s1", text="Hi")
    )
    old.write_follow_up(
        workspace, old.follow_up(RECEIPT, AT, messages={"delivered": old.sent(AT, text="Hi")})
    )
    first = migrate(workspace, dry_run=False, now=NOW)
    assert first.backup is not None
    follow_up = follow_up_file(workspace, RECEIPT)
    follow_up.write_bytes((first.backup / follow_up.relative_to(workspace.root)).read_bytes())
    original = workspace.conversation_file(RECEIPT).read_bytes()

    again = migrate(workspace, dry_run=False, now=NOW)

    assert again.backup != first.backup
    assert workspace.conversation_file(RECEIPT).read_bytes() == original


def test_a_run_cut_short_after_the_conversation_is_finished_by_the_next(
    workspace: Workspace,
) -> None:
    _custom_order(workspace)
    log = workspace.order_events_file(RECEIPT).read_bytes()
    migrate(workspace, dry_run=False, now=NOW)
    entries = ConversationStore(workspace).load(RECEIPT).entries
    workspace.order_events_file(RECEIPT).write_bytes(log)

    migrate(workspace, dry_run=False, now=NOW + timedelta(minutes=1))

    assert ConversationStore(workspace).load(RECEIPT).entries == entries
    assert pending(workspace) == []


def test_a_dry_run_writes_nothing_and_says_what_a_run_would(workspace: Workspace) -> None:
    _custom_order(workspace)
    _regular_follow_up(workspace)
    before = _bytes(workspace)

    dry = migrate(workspace, dry_run=True, now=NOW)

    assert _bytes(workspace) == before
    assert not workspace.conversations_dir().exists()
    assert dry.backup is None
    real = migrate(workspace, dry_run=False, now=NOW)
    assert (dry.receipts, dry.entries, dry.moved, dry.changed, dry.created) == (
        real.receipts,
        real.entries,
        real.moved,
        real.changed,
        real.created,
    )


def test_every_file_it_changes_is_copied_first_and_the_rewrites_stay_lf(
    workspace: Workspace,
) -> None:
    _custom_order(workspace)
    _regular_follow_up(workspace)
    before = _bytes(workspace)

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert summary.backup == workspace.migrations_dir() / "conversations-20261206T120005Z"
    copied = {
        p.relative_to(summary.backup).as_posix(): p.read_bytes()
        for p in summary.backup.rglob("*")
        if p.is_file()
    }
    # Named from .state/, as copies made before orders moved there were named from the root.
    assert copied == {
        record_name(workspace, workspace.root / path): before[path] for path in summary.changed
    }
    for path in [*summary.changed, *summary.created]:
        assert b"\r" not in (workspace.root / path).read_bytes(), path


def test_a_line_that_doesnt_convert_stays_in_its_log_and_is_reported(
    workspace: Workspace,
) -> None:
    old.write_log(
        workspace,
        RECEIPT,
        old.line("bad", AT, "app", classified=["m1"], classification="maybe"),
        old.line("ok", AT, "buyer_message", message_id="m1", text="Hi"),
    )

    summary = migrate(workspace, dry_run=False, now=NOW)

    assert len(summary.kept) == 1
    assert "line bad" in summary.kept[0]
    assert migrate(workspace, dry_run=True, now=NOW).kept == summary.kept
    assert [
        line["id"]
        for line in conversation_migration._raw_lines(workspace.order_events_file(RECEIPT))
    ] == ["bad"]


def test_the_app_refuses_a_workspace_still_in_the_old_format(workspace: Workspace) -> None:
    refuse_unmigrated(workspace)
    _regular_follow_up(workspace)

    with pytest.raises(UnmigratedWorkspaceError, match="migrate conversations"):
        refuse_unmigrated(workspace)
    assert FollowUps(workspace).load(REGULAR) is None

    migrate(workspace, dry_run=False, now=NOW)
    refuse_unmigrated(workspace)


def test_new_entries_are_typed_and_schema_versioned(workspace: Workspace) -> None:
    _custom_order(workspace)
    _regular_follow_up(workspace)

    migrate(workspace, dry_run=False, now=NOW)

    entries = [
        *ConversationStore(workspace).load(RECEIPT).entries,
        *ConversationStore(workspace).load(REGULAR).entries,
    ]
    assert {e.schema_version for e in entries} == {1}
    assert {type(e) for e in entries} >= {Message, CustomRead, FollowUpRead}


def _migrated_follow_up(workspace: Workspace, receipt: int) -> FollowUp:
    """The follow-up as this migration leaves it, before ``migrate orders`` moves it into its
    order (ADR-0070)."""
    return FollowUp.model_validate_json(follow_up_file(workspace, receipt).read_bytes())
