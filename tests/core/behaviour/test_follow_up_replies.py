"""Buyer replies to the delivered check-in: what a capture records, how the reader's answer or
failure lands, and the seller's actions over it."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from etsy_listings.core.ai.providers import FakeAiProvider
from etsy_listings.core.ai.reply_reading import ReplyReading
from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.follow_ups.actions import FollowUpRefusedError
from etsy_listings.core.application.follow_ups.replies import (
    AiReplyReader,
    NoReaderError,
    capture_replies,
    read_replies,
)
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.config.follow_ups import FollowUpsSettings
from etsy_listings.core.follow_ups import FollowUp, FollowUpStore, SentOrSkipped
from etsy_listings.core.follow_ups.progress import MAX_READ_ATTEMPTS
from etsy_listings.core.workspace.workspace import Workspace

RECEIPT = 4270000001
CHECKED_IN = datetime(2026, 12, 3, 10, 0, 30, tzinfo=UTC)
NOW = CHECKED_IN + timedelta(hours=3)


@dataclass
class ScriptedReader:
    answers: list[ReplyReading | Exception]
    asked: list[tuple[str, list[str]]] = field(default_factory=list)

    def read(self, check_in: str, replies: Sequence[str]) -> ReplyReading:
        self.asked.append((check_in, list(replies)))
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> FollowUpStore:
    store = FollowUpStore(workspace)
    store.save(
        FollowUp(
            receipt=RECEIPT,
            ordered_at=CHECKED_IN - timedelta(days=8),
            buyer_first_name="Sam",
            shipped_at=CHECKED_IN - timedelta(days=5),
            delivered_at=CHECKED_IN - timedelta(days=1),
            messages={"delivered": SentOrSkipped(sent_at=CHECKED_IN)},
        )
    )
    return store


def _message(
    message_id: str, text: str, at: datetime | None, sender: str = "buyer"
) -> CapturedMessage:
    return CapturedMessage.model_validate(
        {"id": message_id, "sender": sender, "text": text, "at": at}
    )


def test_buyer_messages_after_the_check_in_are_recorded_once(
    workspace: Workspace, store: FollowUpStore
) -> None:
    """Etsy shows minutes, so a reply in the check-in's own minute counts."""
    messages = [
        _message("old", "When will it ship?", CHECKED_IN - timedelta(days=4)),
        _message("ours", "How do you like it?", CHECKED_IN, sender="seller"),
        _message("same-minute", "Got it!", CHECKED_IN.replace(second=0)),
        _message("later", "Love it", None),
        _message("blank", "  ", CHECKED_IN + timedelta(hours=1)),
    ]

    first = capture_replies(workspace, RECEIPT, messages, at=NOW)
    again = capture_replies(workspace, RECEIPT, messages, at=NOW)

    assert (first, again) == (["same-minute", "later"], [])
    replies = store.require(RECEIPT).replies
    assert [(r.text, r.at) for r in replies] == [
        ("Got it!", CHECKED_IN.replace(second=0)),
        ("Love it", NOW),
    ]


def test_before_the_check_in_nothing_is_recorded(
    workspace: Workspace, store: FollowUpStore
) -> None:
    store.update(RECEIPT, lambda f: f.model_copy(update={"messages": {}}))

    assert capture_replies(workspace, RECEIPT, [_message("m1", "Hi", NOW)], at=NOW) == []


def test_a_receipt_not_followed_up_is_none(workspace: Workspace) -> None:
    assert capture_replies(workspace, 1, [_message("m1", "Hi", NOW)], at=NOW) is None


def test_the_reader_reads_every_reply_against_the_check_in(
    workspace: Workspace, store: FollowUpStore
) -> None:
    capture_replies(
        workspace,
        RECEIPT,
        [_message("m1", "Arrived!", NOW), _message("m2", "Fits great", NOW)],
        at=NOW,
    )
    reader = ScriptedReader([ReplyReading("happy", "loves the fit")])

    assert read_replies(workspace, reader, FollowUpsSettings()) == 1

    [(check_in, replies)] = reader.asked
    assert check_in.startswith("Hi Sam,")
    assert replies == ["Arrived!", "Fits great"]
    latest = store.require(RECEIPT).replies[-1]
    assert (latest.reading, latest.read_by, latest.note) == ("happy", "ai", "loves the fit")
    assert read_replies(workspace, reader, FollowUpsSettings()) == 0


def test_a_failed_reading_is_tried_again_then_left_to_the_seller(
    workspace: Workspace, store: FollowUpStore
) -> None:
    capture_replies(workspace, RECEIPT, [_message("m1", "ok", NOW)], at=NOW)
    reader = ScriptedReader(
        [NoReaderError("no AI provider is turned on")] * (MAX_READ_ATTEMPTS + 1)
    )

    for _ in range(MAX_READ_ATTEMPTS + 1):
        read_replies(workspace, reader, FollowUpsSettings())

    reply = store.require(RECEIPT).replies[-1]
    assert len(reader.asked) == MAX_READ_ATTEMPTS
    assert (reply.reading, reply.read_attempts, reply.read_error) == (
        None,
        MAX_READ_ATTEMPTS,
        "no AI provider is turned on",
    )


def test_the_ai_reader_asks_the_turned_on_providers() -> None:
    provider = FakeAiProvider("claude", responses=['{"reading": "unhappy", "note": "too small"}'])
    reader = AiReplyReader(lambda: [provider])

    assert reader.read("How do you like it?", ["It's too small"]) == ReplyReading(
        "unhappy", "too small"
    )
    assert provider.tasks[0].design_image is None


def test_the_ai_reader_without_providers_says_so() -> None:
    with pytest.raises(NoReaderError, match="no AI provider"):
        AiReplyReader(list).read("How do you like it?", ["Love it"])


def test_the_sellers_reading_wins_over_the_ais(workspace: Workspace, store: FollowUpStore) -> None:
    capture_replies(workspace, RECEIPT, [_message("m1", "Hmm, ok", NOW)], at=NOW)
    read_replies(
        workspace, ScriptedReader([ReplyReading("unclear", "too short")]), FollowUpsSettings()
    )

    actions.read_as(workspace, RECEIPT, "happy")
    read_replies(workspace, ScriptedReader([]), FollowUpsSettings())

    reply = store.require(RECEIPT).replies[-1]
    assert (reply.reading, reply.read_by) == ("happy", "seller")


def test_reading_or_handling_without_a_reply_is_refused(
    workspace: Workspace, store: FollowUpStore
) -> None:
    with pytest.raises(FollowUpRefusedError):
        actions.read_as(workspace, RECEIPT, "happy")
    with pytest.raises(FollowUpRefusedError):
        actions.handled(workspace, RECEIPT, at=NOW)


def test_a_message_is_marked_sent_once(workspace: Workspace, store: FollowUpStore) -> None:
    actions.mark_sent(workspace, RECEIPT, "shipped", at=NOW, message_id="e1")
    actions.mark_sent(workspace, RECEIPT, "shipped", at=NOW + timedelta(hours=1), message_id="e2")

    assert store.require(RECEIPT).message("shipped") == SentOrSkipped(sent_at=NOW, message_id="e1")


def test_a_skip_can_be_undone_but_a_sent_message_cant_be_skipped(
    workspace: Workspace, store: FollowUpStore
) -> None:
    actions.skip(workspace, RECEIPT, "review-request")
    assert store.require(RECEIPT).message("review-request").skipped == "seller"

    actions.unskip(workspace, RECEIPT, "review-request")
    assert store.require(RECEIPT).message("review-request") == SentOrSkipped()

    with pytest.raises(FollowUpRefusedError, match="already sent"):
        actions.skip(workspace, RECEIPT, "delivered")


def test_undoing_leaves_a_message_skipped_as_too_late(
    workspace: Workspace, store: FollowUpStore
) -> None:
    store.update(RECEIPT, lambda f: f.with_message("shipped", SentOrSkipped(skipped="late")))

    actions.unskip(workspace, RECEIPT, "shipped")

    assert store.require(RECEIPT).message("shipped").skipped == "late"
