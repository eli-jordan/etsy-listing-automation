"""Sending from the order's timeline (ADR-0080): the seller approves the drafted message on the
order page, the extension's poll picks it up, claims it once, sends it on Etsy and reports what
it read back. Nothing here talks to Etsy: the tests play the extension."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.application.follow_ups import actions
from etsy_listings.core.application.receipts import send_watch
from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.follow_ups import FollowUp
from etsy_listings.core.orders.model import Order, PrintifyShip, ReceiptFields, Status
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.follow_ups import FollowUps
from tests.support.orders import custom_part

RECEIPT = 4270000001
NOW = datetime.now(UTC).replace(microsecond=0)
BUILD = "1db59937-20261202200230"
PAGE = f"/api/orders/{RECEIPT}"
OUTBOX = f"/api/extension/outbox/{RECEIPT}"
EDITED = "Hi Sam, your shirt is on its way! Tracking to follow. Thanks so much."


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def client(workspace: Workspace, tmp_path: Path) -> TestClient:
    folder = tmp_path / "chrome"
    folder.mkdir()
    (folder / "build.json").write_bytes(json.dumps({"version": BUILD}).encode())
    app = create_app(workspace, extension_dir=folder)
    return TestClient(app, headers={"X-Extension-Version": BUILD})


@pytest.fixture
def shipped(workspace: Workspace) -> FollowUp:
    """Sam's order shipped two hours ago: the shipped note is due."""
    found = FollowUp(
        receipt=RECEIPT,
        ordered_at=NOW - timedelta(days=3),
        buyer_first_name="Sam",
        shipped_at=NOW - timedelta(hours=2),
    )
    FollowUps(workspace).save(found)
    return found


def _approve(client: TestClient, **body: object) -> Any:
    answer = client.post(f"{PAGE}/outbox", json={"kind": "shipped", "text": EDITED, **body})
    assert answer.status_code == 200, answer.text
    return answer.json()


def _poll(client: TestClient) -> list[dict[str, object]]:
    return list(client.get("/api/extension/send-watch").json()["outbox"])


def _claim(client: TestClient) -> str:
    answer = client.post(f"{OUTBOX}/claim")
    assert answer.status_code == 200, answer.text
    return str(answer.json()["claim"])


def _report(client: TestClient, how: str, **body: object) -> None:
    """The extension claims the approved message, then says how the send went."""
    answer = client.post(f"{OUTBOX}/{how}", json={"claim": _claim(client), **body})
    assert answer.status_code == 204, answer.text


def _step(page: dict[str, object], kind: str) -> dict[str, object]:
    follow_up = page["follow_up"]
    assert isinstance(follow_up, dict)
    return next(s for s in follow_up["steps"] if s["kind"] == kind)


@pytest.mark.usefixtures("shipped")
def test_the_due_message_waits_at_the_end_of_the_timeline_as_a_draft(client: TestClient) -> None:
    page = client.get(PAGE).json()

    draft = page["draft"]
    assert (draft["kind"], draft["tag"], draft["attachments"]) == ("shipped", "Shipped note", [])
    assert draft["text"] == page["follow_up"]["message"]
    assert page["outgoing"] is None
    assert page["extension"] == {"online": False, "seen_at": None}


@pytest.mark.usefixtures("shipped")
def test_an_approved_message_is_sent_once_and_moves_the_order_as_its_kind(
    client: TestClient,
) -> None:
    approved = _approve(client)

    assert approved["draft"] is None
    outgoing = approved["outgoing"]
    assert (outgoing["state"], outgoing["text"], outgoing["tag"]) == (
        "approved",
        EDITED,
        "Shipped note",
    )
    [send] = _poll(client)
    assert abs(send.pop("since") - datetime.now(UTC).timestamp()) < 60
    assert send == {
        "receipt": RECEIPT,
        "kind": "shipped",
        "text": EDITED,
        "conversation_id": None,
        "ship_by_to": None,
        "attachments": [],
    }
    assert client.get(PAGE).json()["extension"]["online"]

    claim = _claim(client)
    assert client.post(f"{OUTBOX}/claim").status_code == 409
    assert _poll(client) == []
    assert client.get(PAGE).json()["outgoing"]["state"] == "sending"
    assert _row_says(client) == "Sending…"

    read_back = {"claim": claim, "message_id": "13021991700", "text": EDITED, "at": NOW.isoformat()}
    assert client.post(f"{OUTBOX}/sent", json=read_back).status_code == 204

    page = client.get(PAGE).json()
    assert page["outgoing"] is None
    assert _step(page, "shipped")["state"] == "done"
    [delivered] = page["delivered"]
    assert delivered["message_id"] == "13021991700"
    sent = next(e for e in page["entries"] if e["id"] == "13021991700")
    assert (sent["message"], sent["tag"]) == (EDITED, "Shipped note")
    assert _row_says(client) is None


def _row_says(client: TestClient) -> str | None:
    """What the Orders row says about the order's approved message, if anything."""
    message = client.get("/api/orders").json()["orders"][0]["next_step"]["message"]
    return message["says"] if message else None


def _row(client: TestClient) -> dict[str, Any]:
    return next(o for o in client.get("/api/orders").json()["orders"] if o["receipt"] == RECEIPT)


@pytest.mark.usefixtures("shipped")
def test_an_approved_message_is_no_longer_asked_for_while_it_goes(client: TestClient) -> None:
    assert client.get(PAGE).json()["next_step"]["title"] == "Send Sam the shipped note"

    _approve(client)

    page = client.get(PAGE).json()
    step = page["next_step"]
    assert (step["kind"], step["title"], step["primary"]) == (
        "on_its_way",
        "Shipped note on its way to Sam",
        None,
    )
    assert step["body"] == "Approved. Chrome sends it on Etsy."
    row = _row(client)
    assert (row["group"], row["label"], row["next"]) == (
        "waiting",
        "Shipped note on its way",
        "Shipped note on its way to Sam",
    )
    claim = _claim(client)
    assert client.get(PAGE).json()["next_step"]["body"] == "Chrome is sending it on Etsy now."
    client.post(f"{OUTBOX}/failed", json={"claim": claim, "error": "No Send button"})
    assert client.get(PAGE).json()["next_step"]["body"] == (
        "Etsy didn't take it yet. Chrome tries again soon."
    )


@pytest.mark.usefixtures("shipped")
def test_the_page_and_its_row_say_how_the_steps_message_is_going(client: TestClient) -> None:
    review = {"does": "review", "kind": "shipped", "review": "Review the note"}
    waiting = {"does": "wait", "kind": "shipped", "says": "Approved, sending soon"}
    settle = {
        "does": "settle",
        "kind": "shipped",
        "review": "Review the note",
        "says": "Not sent: open the order",
        "error": "Not sent: Etsy said no.",
    }
    nothing = {"review": None, "says": None, "error": None}

    def message() -> tuple[object, object]:
        return client.get(PAGE).json()["next_step"]["message"], _row(client)["next_step"]["message"]

    assert message() == (nothing | review, nothing | review)
    _approve(client)
    assert message() == (nothing | waiting, nothing | waiting)
    claim = _claim(client)
    failed = {"claim": claim, "error": "Etsy said no", "maybe_sent": True}
    assert client.post(f"{OUTBOX}/failed", json=failed).status_code == 204
    assert (
        message()
        == (nothing | settle | {"error": "Couldn't confirm it went: check the conversation."},) * 2
    )


@pytest.mark.usefixtures("shipped")
def test_a_send_etsy_hasnt_shown_yet_isnt_asked_for_again(client: TestClient) -> None:
    _approve(client)
    _report(client, "sent")

    step = client.get(PAGE).json()["next_step"]

    assert (step["kind"], step["body"]) == (
        "on_its_way",
        "Sent. The app is checking Etsy's conversation for it.",
    )
    assert _row(client)["group"] == "waiting"


@pytest.mark.usefixtures("shipped")
def test_a_send_that_failed_for_good_asks_for_the_seller_again(client: TestClient) -> None:
    _approve(client)
    _report(client, "failed", error="Etsy said: no", maybe_sent=True)

    assert client.get(PAGE).json()["next_step"]["kind"] == "due_message"
    assert _row(client)["group"] == "needs_you"


@pytest.mark.usefixtures("shipped")
def test_a_failure_waits_for_the_seller_who_can_put_it_aside(client: TestClient) -> None:
    _approve(client)

    _report(client, "failed", error="Etsy said: message not sent", maybe_sent=True)

    outgoing = client.get(PAGE).json()["outgoing"]
    assert (outgoing["state"], outgoing["error"], outgoing["maybe_sent"]) == (
        "failed",
        "Etsy said: message not sent",
        True,
    )
    assert _poll(client) == []
    cancelled = client.delete(f"{PAGE}/outbox").json()
    assert cancelled["outgoing"] is None
    assert cancelled["draft"]["kind"] == "shipped"


@pytest.mark.usefixtures("shipped")
def test_a_failure_before_the_press_is_retried_in_a_minute(client: TestClient) -> None:
    _approve(client)

    _report(client, "failed", error="No Send button")

    outgoing = client.get(PAGE).json()["outgoing"]
    assert (outgoing["state"], outgoing["error"]) == ("retrying", "No Send button")
    assert outgoing["retry_at"] is not None
    assert _row_says(client) == "Not sent yet, trying again"
    assert _poll(client) == []


@pytest.mark.usefixtures("shipped")
def test_trying_again_approves_it_anew(client: TestClient) -> None:
    _approve(client)
    _report(client, "failed", error="No Send button")

    again = _approve(client)

    assert again["outgoing"]["state"] == "approved"
    assert len(_poll(client)) == 1


@pytest.mark.usefixtures("shipped")
def test_a_message_being_sent_cant_be_changed_or_cancelled(client: TestClient) -> None:
    _approve(client)
    client.post(f"{OUTBOX}/claim")

    assert client.post(f"{PAGE}/outbox", json={"kind": "shipped", "text": "x"}).status_code == 409
    assert client.delete(f"{PAGE}/outbox").status_code == 409


@pytest.mark.usefixtures("shipped")
def test_an_approval_may_be_cancelled_before_the_extension_claims_it(client: TestClient) -> None:
    _approve(client)

    assert client.delete(f"{PAGE}/outbox").json()["outgoing"] is None
    assert _poll(client) == []
    assert client.post(f"{OUTBOX}/claim").status_code == 409


@pytest.mark.usefixtures("shipped")
@pytest.mark.parametrize(
    "body",
    [
        pytest.param({"kind": "review-request", "text": "Leave a review?"}, id="not due"),
        pytest.param({"kind": "shipped", "text": "   "}, id="empty"),
        pytest.param({"kind": "ship-by-extended", "text": "New date"}, id="no date"),
    ],
)
def test_only_a_message_the_order_could_send_is_approved(
    client: TestClient, body: dict[str, object]
) -> None:
    answer = client.post(f"{PAGE}/outbox", json=body)

    assert answer.status_code == 422
    assert _poll(client) == []


@pytest.mark.usefixtures("shipped")
def test_the_extension_reports_only_what_it_claimed(client: TestClient) -> None:
    _approve(client)

    unclaimed = {"claim": "made-up", "error": "x"}
    assert client.post(f"{OUTBOX}/failed", json=unclaimed).status_code == 409
    sent = client.post(
        f"{OUTBOX}/sent", json={"claim": "made-up", "message_id": "1", "text": EDITED}
    )
    assert sent.status_code == 409


@pytest.mark.usefixtures("shipped")
def test_a_send_with_nothing_read_back_waits_for_the_conversations_read(
    client: TestClient, workspace: Workspace
) -> None:
    """A first message started from the order: the tab never showed the conversation."""
    _approve(client)

    _report(client, "sent")

    page = client.get(PAGE).json()
    assert page["outgoing"]["state"] == "sent"
    assert _step(page, "shipped")["state"] != "done"
    assert send_watch.watching(workspace, now=datetime.now(UTC)).new_conversation
    assert _row_says(client) == "Sent, checking Etsy"
    assert page["delivered"] == []


@pytest.mark.usefixtures("shipped")
def test_a_send_read_back_later_says_when_it_was_approved_and_sent(
    client: TestClient, workspace: Workspace
) -> None:
    _approve(client)
    _report(client, "sent")
    read = datetime.now(UTC)
    ConversationStore(workspace).append(
        RECEIPT,
        Message(message_id="older", sender="seller", text="Hi", at=NOW, recorded_at=NOW),
        Message(message_id="1302", sender="seller", text=EDITED, at=read, recorded_at=read),
    )

    page = client.get(PAGE).json()

    assert page["outgoing"] is None
    [delivered] = page["delivered"]
    assert delivered["message_id"] == "1302"
    assert _row_says(client) is None


REWRITTEN = "Good news Sam: the parcel left this morning, so look out for the postman on Friday!"


@pytest.mark.usefixtures("shipped")
@pytest.mark.parametrize(
    ("how", "body"),
    [("sent", {}), ("failed", {"error": "Etsy said nothing", "maybe_sent": True})],
)
def test_a_rewritten_message_read_later_is_the_kind_approved(
    client: TestClient, how: str, body: dict[str, object]
) -> None:
    _approve(client, text=REWRITTEN)
    _report(client, how, **body)

    read = {"id": "1302", "sender": "seller", "text": REWRITTEN, "at": _now()}
    client.post(
        "/api/extension/messages", json={"receipt": RECEIPT, "messages": [read]}
    ).raise_for_status()

    page = client.get(PAGE).json()
    assert page["outgoing"] is None
    assert _step(page, "shipped")["state"] == "done", "the words are nothing like the app's draft"
    assert page["draft"] is None


@pytest.mark.usefixtures("shipped")
def test_another_message_read_while_a_send_is_unconfirmed_isnt_taken_for_it(
    client: TestClient,
) -> None:
    _approve(client, text=REWRITTEN)
    _report(client, "failed", error="Etsy said nothing", maybe_sent=True)

    read = {"id": "1303", "sender": "seller", "text": "Which size was it again?", "at": _now()}
    client.post(
        "/api/extension/messages", json={"receipt": RECEIPT, "messages": [read]}
    ).raise_for_status()

    assert client.get(PAGE).json()["outgoing"]["state"] == "failed"


def _now() -> str:
    return datetime.now(UTC).isoformat()


def test_an_unknown_order_has_nothing_to_approve(client: TestClient) -> None:
    assert client.post(f"{PAGE}/outbox", json={"kind": "shipped", "text": "x"}).status_code == 404
    assert client.delete(f"{PAGE}/outbox").status_code == 404


def _judys_suggested_date(client: TestClient, workspace: Workspace) -> datetime:
    """Judy's order ships after its ship-by date: the page suggests a later one."""
    FollowUps(workspace).save(
        FollowUp(
            receipt=RECEIPT,
            ordered_at=NOW - timedelta(days=5),
            buyer_first_name="Judy",
            ship_by=NOW + timedelta(hours=20),
            printify_ship=PrintifyShip(status="in-production", ships_at=NOW + timedelta(days=4)),
        )
    )
    return datetime.fromisoformat(client.get(PAGE).json()["ship_by"]["suggested"])


def test_a_new_ship_by_date_goes_with_its_note(client: TestClient, workspace: Workspace) -> None:
    to = _judys_suggested_date(client, workspace)
    note = client.get(f"{PAGE}/ship-by/note", params={"to": to.isoformat()}).json()["note"]

    approved = _approve(client, kind="ship-by-extended", text=note, ship_by_to=to.isoformat())

    assert approved["outgoing"]["ship_by_to"] is not None
    [send] = _poll(client)
    assert (send["kind"], send["text"], send["ship_by_to"]) == (
        "ship-by-extended",
        note,
        int(to.timestamp()),
    )
    _report(client, "sent")

    page = client.get(PAGE).json()
    assert datetime.fromisoformat(page["ship_by"]["due"]) == to
    assert page["outgoing"]["state"] == "sent"
    watching = send_watch.watching(workspace, now=datetime.now(UTC))
    assert watching.new_conversation


def test_a_new_ship_by_date_on_its_way_takes_the_order_off_needs_you(
    client: TestClient, workspace: Workspace
) -> None:
    to = _judys_suggested_date(client, workspace)
    assert _row(client)["group"] == "needs_you"

    _approve(client, kind="ship-by-extended", text="", ship_by_to=to.isoformat())

    row = _row(client)
    assert (row["group"], row["next_step"]["kind"], row["next_step"]["title"]) == (
        "waiting",
        "on_its_way",
        "New ship-by date on its way to Judy",
    )


def test_a_new_ship_by_date_on_its_way_holds_the_date_picker(
    client: TestClient, workspace: Workspace
) -> None:
    to = _judys_suggested_date(client, workspace)
    assert client.get(PAGE).json()["ship_by"]["held"] is None

    _approve(client, kind="ship-by-extended", text="", ship_by_to=to.isoformat())

    assert client.get(PAGE).json()["ship_by"]["held"] == (
        "The new date and its note are on their way: the timeline shows how it went."
    )


def test_a_ship_by_date_etsy_wouldnt_take_is_refused(
    client: TestClient, workspace: Workspace
) -> None:
    due = NOW + timedelta(hours=20)
    FollowUps(workspace).save(
        FollowUp(receipt=RECEIPT, ordered_at=NOW - timedelta(days=5), ship_by=due)
    )
    too_late = (due + timedelta(days=60)).isoformat()

    answer = client.post(
        f"{PAGE}/outbox", json={"kind": "ship-by-extended", "text": "", "ship_by_to": too_late}
    )

    assert answer.status_code == 422


@pytest.mark.usefixtures("shipped")
@pytest.mark.parametrize("route", ["sent", "skip"])
def test_a_message_the_seller_settles_by_hand_is_never_sent_after(
    client: TestClient, route: str
) -> None:
    _approve(client)

    page = client.post(f"/api/follow-ups/{RECEIPT}/{route}", json={"kind": "shipped"}).json()

    assert page["outgoing"] is None
    assert _poll(client) == []
    assert client.post(f"{OUTBOX}/claim").status_code == 409


@pytest.mark.usefixtures("shipped")
def test_an_approval_the_order_no_longer_sends_is_dropped_when_claimed(
    client: TestClient, workspace: Workspace
) -> None:
    _approve(client)
    actions.mark_sent_by_hand(workspace, RECEIPT, "shipped", text=EDITED, at=NOW)

    assert client.post(f"{OUTBOX}/claim").status_code == 409

    assert client.get(PAGE).json()["outgoing"] is None
    assert _poll(client) == []


def test_a_ship_by_date_moved_on_etsy_by_hand_isnt_moved_again(
    client: TestClient, workspace: Workspace
) -> None:
    to = _judys_suggested_date(client, workspace)
    _approve(client, kind="ship-by-extended", text="", ship_by_to=to.isoformat())

    page = client.post(f"{PAGE}/ship-by", json={"to": to.isoformat()}).json()

    assert page["outgoing"] is None
    assert _poll(client) == []


@pytest.mark.usefixtures("shipped")
def test_the_claim_answers_the_words_approved_since_the_poll(client: TestClient) -> None:
    _approve(client)
    _poll(client)
    _approve(client, text="Hi Sam, it shipped today.")

    claimed = client.post(f"{OUTBOX}/claim").json()

    assert claimed["send"]["text"] == "Hi Sam, it shipped today."


@pytest.mark.usefixtures("shipped")
def test_a_send_is_reported_though_the_app_was_updated_meanwhile(client: TestClient) -> None:
    _approve(client)
    claim = _claim(client)
    old = {"X-Extension-Version": "an-older-build"}

    assert client.post(f"{OUTBOX}/claim", headers=old).json()["detail"]["expected"] == BUILD
    sent = client.post(f"{OUTBOX}/sent", json={"claim": claim}, headers=old)

    assert sent.status_code == 204


def _custom_order(workspace: Workspace, status: Status) -> None:
    """Sam's custom order where the seller owes the buyer a message that leaves its status."""
    order = custom_part(status, receipt=RECEIPT, revisions_used=3)
    fields = ReceiptFields(receipt=RECEIPT, ordered_at=NOW, buyer_first_name="Sam")
    OrderStore(workspace).save(Order(**fields.model_dump(), custom=order))


ASKED = [
    ("needs_photo", "photo-request", ("Waiting for Sam's new photo", "waiting")),
    (
        "extra_revision_requested",
        "extra-revision-price",
        ("Create Sam's custom order", "needs_you"),
    ),
]


@pytest.mark.parametrize(("status", "kind", "then"), ASKED)
def test_a_message_that_leaves_the_status_isnt_asked_for_again_until_the_buyer_writes(
    client: TestClient, workspace: Workspace, status: Status, kind: str, then: tuple[str, str]
) -> None:
    _custom_order(workspace, status)
    before = client.get(PAGE).json()
    assert (before["draft"]["kind"], before["group"]) == (kind, "needs_you")
    said = {"message_id": "13021991700", "text": EDITED, "at": NOW.isoformat()}

    _approve(client, kind=kind)
    _report(client, "sent", **said)

    page = client.get(PAGE).json()
    assert (page["next_step"]["title"], page["group"]) == then
    assert (page["next_step"]["message"], page["draft"]) == (None, None)
    assert (_row(client)["next_step"]["title"], _row(client)["group"]) == then
    again = client.post(f"{PAGE}/outbox", json={"kind": kind, "text": EDITED})
    assert again.status_code == 422, again.text

    ConversationStore(workspace).append(
        RECEIPT, Message(message_id="b1", sender="buyer", text="Why?", at=NOW, recorded_at=NOW)
    )

    page = client.get(PAGE).json()
    assert page["next_step"]["title"] == before["next_step"]["title"]
    assert (page["draft"]["kind"], page["group"]) == (kind, "needs_you")
