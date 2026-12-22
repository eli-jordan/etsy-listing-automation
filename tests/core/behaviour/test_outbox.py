"""The outbox's clock (ADR-0080): a claim nobody reports on reads as *couldn't confirm* after
five minutes, and the extension reads as online while its last poll is under three minutes
old."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.receipts import outbox, send_watch
from etsy_listings.core.application.receipts.sent import SellerMessage
from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.errors import ConflictError
from etsy_listings.core.follow_ups import FollowUp
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.follow_ups import FollowUps

RECEIPT = 4270000001
NOW = datetime.now(UTC).replace(microsecond=0)
TEXT = "Hi Sam, your shirt is on its way!"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    found = Workspace.discover(root_override=workspace_root)
    FollowUps(found).save(
        FollowUp(
            receipt=RECEIPT,
            ordered_at=NOW - timedelta(days=3),
            buyer_first_name="Sam",
            shipped_at=NOW - timedelta(hours=2),
        )
    )
    return found


def _claim(workspace: Workspace, at: datetime = NOW) -> str:
    claim = outbox.claim(workspace, RECEIPT, now=at).claim
    assert claim is not None
    return claim


def _state(workspace: Workspace, at: datetime) -> str | None:
    found = outbox.all_outgoing(workspace, now=at).get(RECEIPT)
    return found.state if found else None


def test_a_claim_with_no_report_reads_as_couldnt_confirm_after_five_minutes(
    workspace: Workspace,
) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    outbox.claim(workspace, RECEIPT, now=NOW)

    sending = outbox.outgoing(workspace, RECEIPT, now=NOW + timedelta(minutes=4))
    stuck = outbox.outgoing(workspace, RECEIPT, now=NOW + timedelta(minutes=5))

    assert sending is not None
    assert sending.state == "sending"
    assert stuck is not None
    assert (stuck.state, stuck.maybe_sent, stuck.error) == ("failed", True, outbox.UNCONFIRMED)
    assert _state(workspace, NOW + timedelta(minutes=5)) == "failed"


def test_a_stuck_claim_may_be_put_aside_and_a_late_report_still_counts(
    workspace: Workspace,
) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    claim = _claim(workspace)
    later = NOW + timedelta(minutes=6)

    outbox.report_failed(workspace, RECEIPT, claim, "The tab closed", maybe_sent=True, now=later)
    outbox.report_sent(
        workspace,
        RECEIPT,
        claim,
        SellerMessage(message_id="1302", text=TEXT, at=later),
        now=later,
    )

    assert outbox.outgoing(workspace, RECEIPT, now=later) is None
    [delivered] = outbox.delivered(workspace, RECEIPT)
    assert (delivered.approved_at, delivered.sent_at) == (NOW, later)


def test_the_extension_is_online_while_it_polled_in_the_last_three_minutes(
    workspace: Workspace,
) -> None:
    assert not outbox.online(workspace, now=NOW)

    outbox.seen(workspace, now=NOW)

    assert outbox.online(workspace, now=NOW + timedelta(minutes=2, seconds=59))
    assert not outbox.online(workspace, now=NOW + timedelta(minutes=3))


def test_sent_messages_are_forgotten_after_thirty_days(workspace: Workspace) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    said = SellerMessage(message_id="1302", text=TEXT, at=NOW)
    outbox.report_sent(workspace, RECEIPT, _claim(workspace), said, now=NOW)
    later = NOW + outbox.KEEP_SENT

    OrderStore(workspace).update(RECEIPT, lambda o: o.model_copy(update={"delivered_at": later}))
    after = later + timedelta(days=5)

    outbox.approve(workspace, RECEIPT, "delivered", TEXT, now=after)

    assert outbox.delivered(workspace, RECEIPT) == []


def _fail_at(workspace: Workspace, minutes: int, *, maybe_sent: bool = False) -> outbox.Outgoing:
    at = NOW + timedelta(minutes=minutes)
    claim = _claim(workspace, at)
    return outbox.report_failed(
        workspace, RECEIPT, claim, "Etsy didn't load", maybe_sent=maybe_sent, now=at
    )


def test_a_failed_send_is_tried_again_with_doubling_gaps_for_half_an_hour(
    workspace: Workspace,
) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    tries = [0, 1, 3, 7, 15]

    retries = [_fail_at(workspace, minutes).retry_at for minutes in tries]

    assert retries == [NOW + timedelta(minutes=m) for m in (1, 3, 7, 15, 30)]
    assert _state(workspace, NOW + timedelta(minutes=16)) == "retrying"
    gave_up = _fail_at(workspace, 30)
    assert (gave_up.state, gave_up.retry_at, gave_up.attempts) == ("failed", None, 6)
    assert _state(workspace, NOW + timedelta(minutes=30)) == "failed"
    assert outbox.approved(workspace, now=NOW + timedelta(hours=1)) == []


def test_a_retry_goes_back_to_the_extension_only_once_it_is_due(workspace: Workspace) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    _fail_at(workspace, 0)
    early = NOW + timedelta(seconds=59)

    assert outbox.approved(workspace, now=early) == []
    with pytest.raises(ConflictError):
        outbox.claim(workspace, RECEIPT, now=early)
    [due] = outbox.approved(workspace, now=NOW + timedelta(minutes=1))
    assert due.receipt == RECEIPT
    assert outbox.claim(workspace, RECEIPT, now=NOW + timedelta(minutes=1)).attempts == 1


def test_a_send_that_may_have_gone_is_never_tried_again(workspace: Workspace) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)

    failed = _fail_at(workspace, 0, maybe_sent=True)

    assert (failed.state, failed.retry_at) == ("failed", None)
    assert outbox.approved(workspace, now=NOW + timedelta(hours=1)) == []


def test_only_a_send_that_may_have_gone_has_its_conversation_checked(workspace: Workspace) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)

    _fail_at(workspace, 0)
    assert not send_watch.watching(workspace, now=NOW).new_conversation, "Etsy never had it"

    _fail_at(workspace, 1, maybe_sent=True)
    checked = NOW + timedelta(minutes=2)
    assert send_watch.watching(workspace, now=checked).new_conversation


def test_a_retry_may_be_cancelled_and_try_again_starts_the_count_afresh(
    workspace: Workspace,
) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    _fail_at(workspace, 0)

    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW + timedelta(seconds=30))
    fresh = outbox.outgoing(workspace, RECEIPT, now=NOW + timedelta(seconds=30))
    outbox.cancel(workspace, RECEIPT, now=NOW + timedelta(seconds=40))

    assert fresh is not None
    assert (fresh.state, fresh.attempts, fresh.first_failed_at) == ("approved", 0, None)
    assert outbox.outgoing(workspace, RECEIPT, now=NOW + timedelta(seconds=40)) is None


def _sent_unseen(workspace: Workspace) -> None:
    """A send the tab couldn't read back, such as a buyer's first message."""
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    outbox.report_sent(workspace, RECEIPT, _claim(workspace), None, now=NOW)


def test_a_send_never_read_back_asks_the_seller_to_check_it_after_an_hour(
    workspace: Workspace,
) -> None:
    _sent_unseen(workspace)
    hour = NOW + outbox.CONFIRM_WITHIN

    waiting = outbox.outgoing(workspace, RECEIPT, now=hour - timedelta(seconds=1))
    unseen = outbox.outgoing(workspace, RECEIPT, now=hour)

    assert waiting is not None
    assert waiting.state == "sent"
    assert unseen is not None
    assert (unseen.state, unseen.maybe_sent, unseen.error) == ("failed", True, outbox.UNSEEN)
    assert _state(workspace, hour) == "failed"


def test_a_send_never_read_back_may_be_put_aside(workspace: Workspace) -> None:
    _sent_unseen(workspace)
    hour = NOW + outbox.CONFIRM_WITHIN

    outbox.cancel(workspace, RECEIPT, now=hour)

    assert outbox.outgoing(workspace, RECEIPT, now=hour) is None
    assert _state(workspace, hour) is None


def test_trying_a_send_never_read_back_again_approves_it_anew(workspace: Workspace) -> None:
    _sent_unseen(workspace)
    hour = NOW + outbox.CONFIRM_WITHIN

    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=hour)

    again = outbox.outgoing(workspace, RECEIPT, now=hour)
    assert again is not None
    assert again.state == "approved"


def _read_on_etsy(workspace: Workspace, text: str, at: datetime) -> None:
    said = Message(message_id=f"read-{at}", sender="seller", text=text, at=at, recorded_at=at)
    ConversationStore(workspace).append(RECEIPT, said)


def test_a_send_that_may_have_gone_settles_once_the_conversation_shows_it(
    workspace: Workspace,
) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    outbox.claim(workspace, RECEIPT, now=NOW)
    later = NOW + timedelta(minutes=30)

    _read_on_etsy(workspace, TEXT, later)

    assert outbox.outgoing(workspace, RECEIPT, now=later) is None


def test_trying_a_send_that_may_have_gone_again_looks_for_it_since_the_first_approval(
    workspace: Workspace,
) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    _fail_at(workspace, 1, maybe_sent=True)
    later = NOW + timedelta(minutes=9)

    again = outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=later)
    edited = outbox.approve(workspace, RECEIPT, "shipped", "Other words", now=later)

    assert (again.approved_at, again.looked_for_since) == (later, NOW)
    assert edited.looked_for_since == later


def test_a_chrome_whose_claim_timed_out_cant_report_on_the_next_one(workspace: Workspace) -> None:
    """The PC slept mid-send; the seller tried again and another Chrome is sending it."""
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    slept = _claim(workspace)
    later = NOW + timedelta(minutes=10)
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=later)
    _claim(workspace, later)

    with pytest.raises(ConflictError):
        outbox.report_failed(workspace, RECEIPT, slept, "Never loaded", maybe_sent=False, now=later)
    with pytest.raises(ConflictError):
        outbox.report_sent(workspace, RECEIPT, slept, None, now=later)

    assert _state(workspace, later) == "sending"


def test_a_ship_by_date_etsy_took_counts_though_the_order_shipped_meanwhile(
    workspace: Workspace,
) -> None:
    due = NOW + timedelta(days=1)
    order = FollowUp(receipt=RECEIPT, ordered_at=NOW - timedelta(days=3), ship_by=due)
    FollowUps(workspace).save(order)
    to = due + timedelta(days=3)
    outbox.approve(workspace, RECEIPT, "ship-by-extended", "", ship_by_to=to, now=NOW)
    claim = _claim(workspace)
    OrderStore(workspace).update(RECEIPT, lambda o: o.model_copy(update={"shipped_at": NOW}))

    outbox.report_sent(workspace, RECEIPT, claim, None, now=NOW)

    assert _state(workspace, NOW) == "sent"


def test_another_message_read_after_a_send_isnt_taken_for_it(workspace: Workspace) -> None:
    _sent_unseen(workspace)
    later = NOW + timedelta(minutes=30)

    _read_on_etsy(workspace, "Yes, we also print it in blue.", later)

    waiting = outbox.outgoing(workspace, RECEIPT, now=later)
    assert waiting is not None
    assert waiting.state == "sent"
    assert outbox.delivered(workspace, RECEIPT) == []


def test_a_shipped_note_isnt_sent_once_the_parcel_is_delivered(workspace: Workspace) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    FollowUps(workspace).save(
        FollowUp(
            receipt=RECEIPT,
            ordered_at=NOW - timedelta(days=3),
            shipped_at=NOW - timedelta(hours=2),
            delivered_at=NOW + timedelta(hours=1),
        )
    )

    with pytest.raises(ConflictError):
        outbox.claim(workspace, RECEIPT, now=NOW + timedelta(hours=2))
    assert outbox.outgoing(workspace, RECEIPT, now=NOW + timedelta(hours=2)) is None
