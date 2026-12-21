"""The outbox's clock (ADR-0079): a claim nobody reports on reads as *couldn't confirm* after
five minutes, and the extension reads as online while its last poll is under three minutes
old."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.application.receipts import outbox
from etsy_listings.core.application.receipts.sent import SellerMessage
from etsy_listings.core.follow_ups import FollowUp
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
    assert outbox.state(workspace, now=NOW + timedelta(minutes=5)) == {RECEIPT: "failed"}


def test_a_stuck_claim_may_be_put_aside_and_a_late_report_still_counts(
    workspace: Workspace,
) -> None:
    outbox.approve(workspace, RECEIPT, "shipped", TEXT, now=NOW)
    outbox.claim(workspace, RECEIPT, now=NOW)
    later = NOW + timedelta(minutes=6)

    outbox.report_failed(workspace, RECEIPT, "The tab closed", maybe_sent=True, now=later)
    outbox.report_sent(
        workspace,
        RECEIPT,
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
    outbox.claim(workspace, RECEIPT, now=NOW)
    said = SellerMessage(message_id="1302", text=TEXT, at=NOW)
    outbox.report_sent(workspace, RECEIPT, said, now=NOW)
    later = NOW + outbox.KEEP_SENT

    outbox.approve(workspace, RECEIPT, "delivered", TEXT, now=later)

    assert outbox.delivered(workspace, RECEIPT) == []
