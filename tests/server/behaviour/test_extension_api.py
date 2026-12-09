"""The Chrome extension's API, ``/api/extension`` (technical design, *Chrome extension*;
extension-updates.md; plan PR 14). The extension reports what it sees on Etsy Messages and
the app applies it through the transition table; nothing here sends on Etsy.

The built extension's folder is a temp dir: tests never read the seller's install."""

from __future__ import annotations

import io
import itertools
import json
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version
from etsy_listings.core.application.orders.deadlines import check_deadlines
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.application.receipts.readings import send_readings
from etsy_listings.core.clients.t3 import T3Client, ThreadRun, ThreadStart
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.conversations import Conversation, ConversationStore, CustomRead, Message
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    ReceiptFields,
    Variant,
    Version,
    transitions,
)
from etsy_listings.core.orders.runs import order_runs
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients
from tests.support.t3 import DesignAgent, Turn, key_design, turn_finished

RECEIPT = 4270811257
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
SETTINGS = CustomDesignsSettings()
MODEL = "nano-banana-2.1"
BUILD = "1db59937-20261202200230"
"""``scripts/build_extension.py``'s stamp: ``<commit>[-dirty]-<UTC stamp>``."""
EXTENSION_ID = "gldimlijihppolajjcnaokplbapnimfj"
"""Pinned by the manifest's ``key`` (the skeleton's README)."""
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={
            "questions": [PHOTO],
            "proofs": [{"model": MODEL}],
            "proof_mockup": {"template": "flat-lay-01"},
        },
    )
    _settings(workspace_root, design_runs={"t3_project": "shop-workspace"})
    return Workspace.discover(root_override=workspace_root)


def _settings(root: Path, **custom_designs: object) -> None:
    """Merges ``custom_designs`` keys into the workspace's ``settings.yaml``."""
    path = root / "settings.yaml"
    document = (yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None) or {}
    document.setdefault("custom_designs", {}).update(custom_designs)
    path.write_bytes(yaml.safe_dump(document).encode())


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    return OrderStore(workspace)


def _picked(store: OrderStore, receipt: int = RECEIPT) -> None:
    """An order at Pick a proof with two candidates and ``v1`` picked."""
    order = CustomPart(
        receipt=receipt,
        listing=LISTING,
        variant=Variant(colour="Black", size="L"),
        answers={"photo": "photo/1.jpg"},
    )
    transitions.intake(
        store,
        order,
        at=NOW,
        fields=ReceiptFields(receipt=receipt, ordered_at=NOW, buyer_first_name="Marco"),
    )
    transitions.run_requested(store, receipt, job="photo-check", at=NOW)
    transitions.photo_checked(store, receipt, problem=None, at=NOW)
    versions = [Version(id=f"v{n}", model=MODEL, made_at=NOW) for n in (1, 2)]
    store.update_custom(receipt, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, receipt, at=NOW)
    transitions.version_picked(store, receipt, version="v1", at=NOW)


def _proof_sent(store: OrderStore, receipt: int = RECEIPT) -> None:
    _picked(store, receipt)
    transitions.proof_sent(store, receipt, at=NOW, settings=SETTINGS)


def _built(folder: Path, version: str = BUILD) -> Path:
    """The install folder as the build leaves it: the manifest stamped, and ``build.json``."""
    folder.mkdir(parents=True, exist_ok=True)
    manifest = {"manifest_version": 3, "version": "0.0.1", "version_name": version}
    (folder / "manifest.json").write_bytes(json.dumps(manifest).encode())
    (folder / "build.json").write_bytes(json.dumps({"version": version}).encode())
    return folder


@pytest.fixture
def extension_dir(tmp_path: Path) -> Path:
    return _built(tmp_path / "browser-extension" / "chrome")


@pytest.fixture
def client(workspace: Workspace, extension_dir: Path) -> TestClient:
    app = create_app(workspace, clients=FakeClients().factories(), extension_dir=extension_dir)
    return TestClient(app, headers={"X-Extension-Version": BUILD})


def test_the_version_is_the_built_extensions_not_the_apps(
    client: TestClient, extension_dir: Path
) -> None:
    assert client.get("/api/extension/version").json() == {"version": BUILD}

    _built(extension_dir, "8ca9eb41-dirty-20261203090000")

    assert client.get("/api/extension/version").json() == {
        "version": "8ca9eb41-dirty-20261203090000"
    }


def test_the_version_falls_back_to_build_json_and_is_null_before_any_build(
    workspace: Workspace, tmp_path: Path
) -> None:
    folder = _built(tmp_path / "half")
    (folder / "manifest.json").unlink()
    missing = tmp_path / "never-built"

    half = TestClient(create_app(workspace, extension_dir=folder))
    none = TestClient(create_app(workspace, extension_dir=missing))

    assert half.get("/api/extension/version").json() == {"version": BUILD}
    assert none.get("/api/extension/version").json() == {"version": None}


def _health(**report: object) -> dict[str, object]:
    return {"page": "conversation", "messages": 3, "conversations": None, **report}


def test_a_request_from_another_build_is_refused_with_409(client: TestClient) -> None:
    """extension-updates.md, *No silent drift*: the extension reloads itself on a 409."""
    stale = client.post(
        "/api/extension/health",
        json=_health(),
        headers={"X-Extension-Version": "0443f52e-20261201080000"},
    )
    unstamped = TestClient(client.app).post("/api/extension/health", json=_health())

    assert stale.status_code == 409
    assert stale.json()["detail"] == {
        "message": "Extension out of date, reloading",
        "expected": BUILD,
        "got": "0443f52e-20261201080000",
    }
    assert unstamped.status_code == 409
    assert client.post("/api/extension/health", json=_health()).status_code == 200


def test_the_version_is_asked_without_the_header(client: TestClient) -> None:
    """The extension learns the version to reload to from this one call."""
    assert TestClient(client.app).get("/api/extension/version").status_code == 200


def test_the_pinned_extensions_origin_is_allowed_and_others_are_not(client: TestClient) -> None:
    def preflight(origin: str) -> dict[str, str]:
        return dict(
            client.options(
                "/api/extension/messages",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type,x-extension-version",
                },
            ).headers
        )

    allowed = preflight(f"chrome-extension://{EXTENSION_ID}")
    other = preflight("chrome-extension://aaaabbbbccccddddeeeeffffgggghhhh")

    assert allowed["access-control-allow-origin"] == f"chrome-extension://{EXTENSION_ID}"
    assert "x-extension-version" in allowed["access-control-allow-headers"].lower()
    assert "access-control-allow-origin" not in other


def test_a_capture_that_found_nothing_raises_an_alert(
    client: TestClient, workspace: Workspace
) -> None:
    """technical design, *Chrome extension*: zero messages captured, or an empty inbox, so a
    markup change cannot break capture silently (design.md)."""
    fine = client.post("/api/extension/health", json=_health()).json()
    empty = client.post("/api/extension/health", json=_health(messages=0)).json()
    inbox = client.post(
        "/api/extension/health", json=_health(page="inbox", messages=0, conversations=0)
    ).json()

    assert fine["alert"] is None
    assert "found no messages" in empty["alert"]
    assert "showed no conversations" in inbox["alert"]
    saved = json.loads((workspace.root / ".state" / "extension-health.json").read_bytes())
    assert saved["alert"] == inbox["alert"]
    assert saved["version"] == BUILD


REPLY = "Love it! Could his collar be red instead of blue?"


def _capture(client: TestClient, *messages: dict[str, Any], receipt: int = RECEIPT) -> Any:
    return client.post(
        "/api/extension/messages", json={"receipt": receipt, "messages": list(messages)}
    )


def test_a_buyer_reply_is_recorded_once_and_read_in_a_turn_of_the_orders_thread(
    client: TestClient, store: OrderStore
) -> None:
    """design.md, *Reply*; technical design, *Idempotency*: a captured message is ignored if
    its Etsy message id is already in the receipt's conversation. The reading job sends the
    buyer's words as a turn (ADR-0070)."""
    _proof_sent(store)
    reply = {"id": "13021991552", "sender": "buyer", "text": REPLY}

    first = _capture(client, reply).json()
    again = _capture(client, reply).json()

    assert first["recorded"] == ["13021991552"]
    assert again == {
        "recorded": [],
        "duplicates": ["13021991552"],
        "classify_run": None,
        "history_verified": False,
        "attachments": [],
    }
    messages = _conversation(store).buyer_messages()
    assert [(m.message_id, m.text) for m in messages] == [("13021991552", REPLY)]
    assert order_runs(store.workspace, RECEIPT) == []
    threads = _Threads()
    send_readings(store.workspace, threads, now=NOW)
    [brief] = threads.briefs
    assert f"\n> {REPLY}\n" in brief
    assert store.require_custom(RECEIPT).status == "proof_sent"


def test_a_capture_that_brings_the_proof_and_the_reply_together_moves_the_order_on(
    client: TestClient, store: OrderStore
) -> None:
    """The app may first hear of a proof's send from a capture, with the buyer's answer in
    the same batch: the seller message that is the proof message is its send, and the reply
    after it is read as the answer to it."""
    _picked(store)
    drafted = client.get(f"/api/extension/orders/{RECEIPT}?message=proof").json()["message"]
    touched_up = drafted["text"].replace("Hi Marco,", "Hi Marco!") + " P.S. Thanks again."
    proof = {"id": "seller-abc", "sender": "seller", "text": touched_up, "at": NOW.isoformat()}
    reply = {"id": "13021991552", "sender": "buyer", "text": "Perfect, please print it!"}

    captured = _capture(client, proof, reply).json()

    order = store.require_custom(RECEIPT)
    assert order.status == "proof_sent"
    assert [p.version for p in order.proofs_sent] == ["v1"]
    said = _conversation(store).sends()
    assert [(s.message_id, s.kind, s.proof) for s in said] == [("seller-abc", "proof", 1)]
    assert captured["classify_run"] is None
    turns = store.require(RECEIPT).turns("custom")
    assert [t.message_id for t in turns] == ["13021991552"]
    assert _capture(client, proof, reply).json()["duplicates"] == ["seller-abc", "13021991552"]


def test_a_seller_message_unlike_the_proof_is_only_a_message(
    client: TestClient, store: OrderStore
) -> None:
    _picked(store)
    note = {"id": "seller-own", "sender": "seller", "text": "Working on it, nearly there!"}

    _capture(client, note)

    assert store.require_custom(RECEIPT).status == "proof_ready"


def test_the_sellers_own_messages_are_recorded_and_classify_nothing(
    client: TestClient, store: OrderStore
) -> None:
    _proof_sent(store)

    answer = _capture(client, {"id": "13021990001", "sender": "seller", "text": "Here it is!"})

    assert answer.json()["classify_run"] is None
    said = _conversation(store)
    assert [(m.message_id, m.sender, m.text) for m in said.messages()] == [
        ("13021990001", "seller", "Here it is!")
    ]
    assert said.sends() == []
    assert order_runs(store.workspace, RECEIPT) == []


def test_a_buyer_message_while_no_proof_waits_on_them_is_only_recorded(
    client: TestClient, store: OrderStore
) -> None:
    """Classifying reads a message against the proofs the buyer saw: before the first proof
    there is nothing to approve or change, so the seller reads it on the timeline."""
    _picked(store)

    answer = _capture(client, {"id": "13021990002", "sender": "buyer", "text": "Any news?"})

    assert answer.json()["classify_run"] is None
    assert order_runs(store.workspace, RECEIPT) == []


def test_messages_for_an_order_the_app_doesnt_have_are_refused(client: TestClient) -> None:
    answer = _capture(client, {"id": "1", "sender": "buyer", "text": "Hi"}, receipt=1234)

    assert answer.status_code == 404


CHANGE_NOTES = "Make his collar red instead of blue; change nothing else."


@dataclass
class _Threads:
    """T3 Code as the reading job meets it: every turn is taken."""

    briefs: list[str] = field(default_factory=list)

    def start_thread(self, start: ThreadStart) -> ThreadRun:
        self.briefs.append(start.brief)
        return ThreadRun("started", "reading-thread", "http://t3/reading-thread")

    def send(self, thread_id: str, message: str) -> ThreadRun:
        self.briefs.append(message)
        return ThreadRun("started", thread_id)


def _agent(workspace: Workspace, briefs: list[str]) -> DesignRuns:
    """The custom-order-design skill as a scripted ``t3``: an edit saves one version."""

    def edit(run: str) -> Turn:
        add_version(workspace, run, key_design(), AgentVersion(MODEL, "Collar now red"))
        return turn_finished({"summary": "Collar recoloured."})

    agent = DesignAgent(workspace, {"edit": edit}, briefs)
    return DesignRuns(
        workspace,
        T3Client(agent.host()),
        clock=lambda: NOW,
        delays=lambda: itertools.repeat(0.01),
        idle_grace=0,
    )


def _run_agent(queue: DesignRuns) -> None:
    for _ in range(3):
        queue.tick()
        assert queue.wait(timeout=10)


def _reply_and_classify(
    client: TestClient, workspace: Workspace, classification: str, message: str = "13021991552"
) -> list[str]:
    """The reading job's turn answered with ``design reading``, as the agent records it, then
    the design runs the reading queued."""
    _capture(client, {"id": message, "sender": "buyer", "text": REPLY})
    threads = _Threads()
    assert send_readings(workspace, threads, now=NOW) == 1
    note = CHANGE_NOTES if classification == "changes" else "The buyer read the proof."
    read = client.post(
        f"/api/orders/{RECEIPT}/messages/{message}/reading",
        json={"value": classification, "note": note},
    )
    assert read.status_code == 200, read.text
    assert read.json() == {"vocabulary": "custom", "value": classification}
    briefs = threads.briefs
    _run_agent(_agent(workspace, briefs))
    return briefs


def _shown(client: TestClient) -> tuple[str, str]:
    page = client.get(f"/api/orders/{RECEIPT}").json()
    return page["custom"]["order"]["status"], page["custom"]["presentation"]["label"]


def _conversation(store: OrderStore) -> Conversation:
    return ConversationStore(store.workspace).load(RECEIPT)


def _classified(store: OrderStore) -> dict[str, Any]:
    """The reading turn's one reading, under the names its log line had."""
    (read,) = [r for r in _conversation(store).custom_readings() if r.by == "ai"]
    return {
        "classification": read.value,
        "classified": read.messages,
        "action": read.action,
        "change_notes": read.change_notes,
    }


def test_an_approval_approves_the_proof_the_buyer_saw(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    _proof_sent(store)

    _reply_and_classify(client, workspace, "approval")

    order = store.require_custom(RECEIPT)
    assert (order.status, order.current_version, order.deadlines) == ("approved", "v1", None)
    assert order.version("v1").role == "approved"
    assert _classified(store)["classification"] == "approval"
    assert _classified(store)["classified"] == ["13021991552"]


def test_a_change_request_edits_the_proof_and_comes_back_as_review_revision(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    """design.md, *Revise*: the edit run takes the reading's change notes."""
    _proof_sent(store)

    briefs = _reply_and_classify(client, workspace, "changes")

    assert _shown(client) == ("awaiting_review", "Review revision")
    edit_brief = next(b for b in briefs if "Job: edit" in b)
    assert f"\n> {CHANGE_NOTES}\n" in edit_brief
    assert [r.job for r in order_runs(store.workspace, RECEIPT)] == ["edit"]
    assert "Revision 1 of 2" in _classified(store)["action"]


def test_a_question_waits_on_the_seller(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    _proof_sent(store)

    _reply_and_classify(client, workspace, "question")

    assert _shown(client) == ("question", "Buyer asked a question")
    assert store.require_custom(RECEIPT).deadlines is None


def test_a_note_is_logged_and_changes_nothing(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    _proof_sent(store)
    before = store.require_custom(RECEIPT)

    _reply_and_classify(client, workspace, "note")

    assert store.require_custom(RECEIPT) == before
    assert _classified(store)["classification"] == "note"


def _revised(store: OrderStore, times: int) -> None:
    """``times`` revised proofs sent after the first proof, each on a change request."""
    _proof_sent(store)
    for revision in range(1, times + 1):
        transitions.reply_classified(
            store, RECEIPT, classification="changes", at=NOW, settings=SETTINGS
        )
        transitions.run_requested(store, RECEIPT, job="edit", at=NOW)
        transitions.run_finished(store, RECEIPT, at=NOW)
        transitions.proof_sent(store, RECEIPT, at=NOW, settings=SETTINGS)
        assert store.require_custom(RECEIPT).revisions_used == revision


def test_the_first_change_request_past_the_free_revisions_is_still_made(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    """design.md, *Revise*: the edit starts like any other, and its proof says it comes at no
    additional cost but further revisions will cost extra."""
    _revised(store, 2)
    _version_files(store)

    _reply_and_classify(client, workspace, "changes")

    assert _shown(client) == ("awaiting_review", "Review revision")
    assert [r.job for r in order_runs(store.workspace, RECEIPT)] == ["edit"]
    assert "Revision 3 past the 2 free, at no extra cost" in _classified(store)["action"]
    message = _panel(client)["message"]
    assert message["kind"] == "extra-revised-proof"
    assert "no additional cost, but further revisions will cost extra" in message["text"]


def test_a_later_change_request_waits_on_the_seller_as_an_extra_revision(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    """No edit run starts: the seller replies with the price and makes it once the buyer has
    paid. The classification keeps the change notes the edit will work from."""
    _revised(store, 3)

    _reply_and_classify(client, workspace, "changes")

    assert _shown(client) == ("extra_revision_requested", "Extra revision requested")
    assert order_runs(store.workspace, RECEIPT) == []
    classified = _classified(store)
    assert "reply with the price or make it" in classified["action"]
    assert classified["change_notes"] == CHANGE_NOTES
    panel = _panel(client)
    assert (panel["state"], panel["message"]["kind"]) == ("message_ready", "extra-revision-price")
    assert "Another revision is $5.50." in panel["message"]["text"]


@pytest.mark.parametrize(("price", "quoted"), [(4.5, "$4.50"), (None, "a small fee")])
def test_the_price_message_quotes_the_setting_in_us_dollars(
    client: TestClient, workspace: Workspace, store: OrderStore, price: float | None, quoted: str
) -> None:
    """In US dollars whatever the shop's currency (NOK here); cleared, it says a small fee."""
    _settings(workspace.root, extra_revision_price=price)
    _revised(store, 3)
    _reply_and_classify(client, workspace, "changes")

    assert f"Another revision is {quoted}." in _panel(client)["message"]["text"]


def _make_it_anyway(client: TestClient) -> Any:
    return client.post(f"/api/orders/{RECEIPT}/extra-revision")


def test_make_it_anyway_edits_from_the_stored_change_notes(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    """The same notes an automatic revision works from, not the buyer's message; sending the
    price leaves the order waiting until then, since the buyer pays a custom order on Etsy."""
    _revised(store, 3)
    _reply_and_classify(client, workspace, "changes")

    answer = _sent(client, "extra-revision-price", "13021990010")
    made = _make_it_anyway(client)

    assert answer.json()["status"] == "extra_revision_requested"
    assert made.status_code == 201, made.text
    assert made.json()["custom"]["order"]["status"] == "generating"
    run = order_runs(store.workspace, RECEIPT)[-1]
    assert (run.job, run.notes) == ("edit", CHANGE_NOTES)


def test_make_it_anyway_on_an_order_classified_before_notes_were_kept_uses_the_buyer_s_words(
    client: TestClient, store: OrderStore
) -> None:
    _revised(store, 3)
    said = Message(message_id="m4", sender="buyer", text=REPLY, at=NOW, recorded_at=NOW)
    read = CustomRead(at=NOW, recorded_at=NOW, messages=["m4"], by="ai", value="changes")
    ConversationStore(store.workspace).append(RECEIPT, said, read)
    transitions.reply_classified(
        store, RECEIPT, classification="changes", at=NOW, settings=SETTINGS
    )

    assert _make_it_anyway(client).status_code == 201
    assert order_runs(store.workspace, RECEIPT)[-1].notes == REPLY


def test_make_it_anyway_is_refused_without_an_extra_revision_request(
    client: TestClient, store: OrderStore
) -> None:
    _proof_sent(store)

    assert _make_it_anyway(client).status_code == 409
    assert order_runs(store.workspace, RECEIPT) == []


def _events_file(store: OrderStore) -> Path:
    return store.workspace.order_dir(RECEIPT) / "events.jsonl"


def _message_lines(store: OrderStore) -> list[bytes]:
    conversation = store.workspace.conversation_file(RECEIPT)
    return [
        line
        for line in conversation.read_bytes().splitlines(keepends=True)
        if json.loads(line)["type"] == "message"
    ]


def test_no_revision_path_changes_a_message_already_on_the_order(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    """Sent and captured messages are never rewritten: an automatic revision, Reply with price
    and Make it anyway only append to the order's log and the receipt's conversation."""
    _revised(store, 2)
    _version_files(store)
    _sent(client, None, "13021990020", text="Here is revision 2.")
    before = _events_file(store).read_bytes()
    messages = _message_lines(store)

    _reply_and_classify(client, workspace, "changes", message="13021991560")
    after_revision = _events_file(store).read_bytes()
    _sent(client, "extra-revised-proof", "13021990021")
    _reply_and_classify(client, workspace, "changes", message="13021991561")
    _sent(client, "extra-revision-price", "13021990022")
    after_price = _events_file(store).read_bytes()
    assert _make_it_anyway(client).status_code == 201
    after_making = _events_file(store).read_bytes()

    assert after_revision.startswith(before)
    assert after_price.startswith(after_revision)
    assert after_making.startswith(after_price)
    assert _message_lines(store)[: len(messages)] == messages
    assert store.require_custom(RECEIPT).status == "generating"


SETTINGS_REMINDER = timedelta(hours=24)
SETTINGS_PRINT_ANYWAY = timedelta(hours=48)
SENT_AT = "2026-12-02T18:30:00Z"
"""A proof sent in the evening: design.md's reason for the 48-hour print-anyway time."""


def _sent(client: TestClient, kind: str | None, message: str, **extra: Any) -> Any:
    """The seller sends what the panel inserted for ``kind``: the app checks the words against
    the kind's draft (ADR-0070)."""
    text = "Hi Marco"
    if kind is not None:
        shown = _panel(client, f"?message={kind}")["message"]
        text = shown["text"] if shown and shown["kind"] == kind else text
    body = {"receipt": RECEIPT, "message_id": message, "kind": kind, "text": text}
    return client.post("/api/extension/sent", json={**body, "at": SENT_AT, **extra})


def _version_files(store: OrderStore) -> None:
    folder = store.workspace.order_dir(RECEIPT) / "versions"
    folder.mkdir(parents=True, exist_ok=True)
    for n in (1, 2, 3):
        (folder / f"v{n}.png").write_bytes(_design(n))


def _design(n: int) -> bytes:
    """A version as the cutout leaves it: RGBA, as the mockup renderer requires."""
    buffer = io.BytesIO()
    Image.new("RGBA", (64 + n, 80), (200, 40 * n, 40, 255)).save(buffer, "PNG")
    return buffer.getvalue()


def test_a_sent_proof_moves_the_order_on_records_it_and_starts_the_reply_clock(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    """technical design, *Sending through the extension*; P5: the hours come from settings."""
    _settings(workspace.root, reply_within_hours=12, print_anyway_after_hours=30)
    _picked(store)
    _version_files(store)

    answer = _sent(client, "proof", "13021990001")

    assert answer.status_code == 200
    assert answer.json() == {"status": "proof_sent", "proof": 1, "duplicate": False}
    order = store.require_custom(RECEIPT)
    assert order.deadlines is not None
    assert order.deadlines.reminder.isoformat() == "2026-12-03T06:30:00+00:00"
    assert order.deadlines.print_anyway.isoformat() == "2026-12-04T00:30:00+00:00"
    proof = workspace.order_dir(RECEIPT) / "proofs" / "1"
    versions = workspace.order_dir(RECEIPT) / "versions"
    assert (proof / "design.png").read_bytes() == (versions / "v1.png").read_bytes()
    recorded = json.loads((proof / "proof.json").read_bytes())
    assert (recorded["version"], recorded["message_id"], recorded["colour"]) == (
        "v1",
        "13021990001",
        "Black",
    )
    said = _conversation(store)
    [message] = said.messages()
    assert message.message_id == "13021990001"
    assert message.text.startswith("Hi Marco,\n\nHere is the proof")
    assert [(s.message_id, s.kind, s.proof, s.versions) for s in said.sends()] == [
        ("13021990001", "proof", 1, ["v1"])
    ]


def test_a_sent_message_is_applied_once(client: TestClient, store: OrderStore) -> None:
    _picked(store)
    _version_files(store)
    _sent(client, "proof", "13021990001")

    again = _sent(client, "proof", "13021990001").json()

    assert again == {"status": "proof_sent", "proof": None, "duplicate": True}
    assert len(store.require_custom(RECEIPT).proofs_sent) == 1


def test_a_revision_is_the_next_proof_and_uses_a_free_revision(
    client: TestClient, store: OrderStore
) -> None:
    _proof_sent(store)
    _version_files(store)
    transitions.reply_classified(
        store, RECEIPT, classification="changes", at=NOW, settings=SETTINGS
    )
    transitions.run_requested(store, RECEIPT, job="edit", at=NOW)
    transitions.run_finished(store, RECEIPT, at=NOW, current="v2")

    answer = _sent(client, "revised-proof", "13021990002").json()

    assert answer["proof"] == 2
    order = store.require_custom(RECEIPT)
    assert (order.revisions_used, [p.version for p in order.proofs_sent]) == (1, ["v1", "v2"])


def test_a_sent_reminder_is_recorded_on_the_order(client: TestClient, store: OrderStore) -> None:
    _proof_sent(store)

    assert _sent(client, "reminder", "13021990003").json()["status"] == "reminder_sent"


def test_answering_the_buyers_question_waits_on_them_again(
    client: TestClient, store: OrderStore
) -> None:
    """interactions, *Order statuses*: Buyer asked a question leaves when the seller answers
    on Etsy; the answer restarts the reply clock."""
    _proof_sent(store)
    transitions.reply_classified(
        store, RECEIPT, classification="question", at=NOW, settings=SETTINGS
    )

    answer = _sent(client, None, "13021990004", text="It's screen printed, so it lasts.")

    assert answer.json()["status"] == "proof_sent"
    deadlines = store.require_custom(RECEIPT).deadlines
    assert deadlines is not None
    assert deadlines.reminder.isoformat() == "2026-12-03T18:30:00+00:00"


def test_a_proof_sent_while_none_is_being_picked_is_recorded_with_a_warning(
    client: TestClient, store: OrderStore
) -> None:
    """The message went out on Etsy, so it is on the timeline and not reported again."""
    _proof_sent(store)

    answer = _sent(client, "proof", "13021990005")
    again = _sent(client, "proof", "13021990005")

    assert answer.status_code == 200
    assert answer.json() == {"status": "proof_sent", "proof": None, "duplicate": False}
    assert again.json()["duplicate"] is True
    assert len(store.require_custom(RECEIPT).proofs_sent) == 1
    assert store.events(RECEIPT)[-1].kind == "warning"
    assert [s.message_id for s in _conversation(store).sends()] == ["13021990005"]


def _panel(client: TestClient, query: str = "") -> Any:
    answer = client.get(f"/api/extension/orders/{RECEIPT}{query}")
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_the_panel_offers_the_proof_with_its_message_and_both_images(
    client: TestClient, store: OrderStore
) -> None:
    """interactions, *Etsy extension* (Proof ready): the order, the two attachments and the
    message *Insert proof* fills, which the panel shows first."""
    _picked(store)
    _version_files(store)

    panel = _panel(client)

    assert (panel["state"], panel["label"], panel["group"], panel["order_url"]) == (
        "proof_ready",
        "Pick a proof",
        "needs_you",
        f"/orders/{RECEIPT}",
    )
    message = panel["message"]
    assert message["kind"] == "proof"
    assert message["text"].startswith("Hi Marco,")
    assert "Free revisions left: 2." in message["text"]
    assert "Please reply within 24 hours." in message["text"]
    design, mockup = panel["attachments"]
    assert design["role"] == "design"
    assert client.get(design["url"]).content == _design(1)
    assert mockup["role"] == "mockup"
    assert "template=flat-lay-01" in mockup["url"]
    assert "colour=black" in mockup["url"]
    assert client.get(mockup["url"]).headers["content-type"].startswith("image/")


def test_the_panel_drafts_the_reminder_while_the_order_is_silent(
    client: TestClient, store: OrderStore
) -> None:
    _proof_sent(store)
    transitions.deadline_passed(store, RECEIPT, deadline="reminder", now=NOW + SETTINGS_REMINDER)

    panel = _panel(client)

    assert (panel["state"], panel["message"]["kind"], panel["attachments"]) == (
        "message_ready",
        "reminder",
        [],
    )


def test_the_printing_notice_waits_in_the_panel_until_it_is_sent(
    client: TestClient, store: OrderStore
) -> None:
    """design.md, *Silence*: the proof prints anyway and the seller sends the notice."""
    _proof_sent(store)
    check_deadlines(store.workspace, now=NOW + SETTINGS_PRINT_ANYWAY)

    assert _panel(client)["message"]["kind"] == "printing-notice"

    _sent(client, "printing-notice", "13021990009")

    panel = _panel(client)
    assert (panel["state"], panel["message"]) == ("waiting", None)


def test_the_next_cards_hand_off_names_the_message(client: TestClient, store: OrderStore) -> None:
    """The Next card's send button carries the message kind; it wins over the status's."""
    _proof_sent(store)

    assert _panel(client, "?message=reminder")["message"]["kind"] == "reminder"
    assert _panel(client, "?message=photo-request")["message"]["kind"] == "photo-request"


def test_the_panel_shows_how_the_app_read_the_buyers_reply(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    """interactions, *Etsy extension* (Reply captured)."""
    _proof_sent(store)
    _reply_and_classify(client, workspace, "question")

    panel = _panel(client)

    assert panel["state"] == "reply_captured"
    assert panel["reply"] == {
        "message_id": "13021991552",
        "text": REPLY,
        "classification": "question",
        "action": "Waiting on your answer on Etsy",
    }
    assert panel["next"] == "Answer Marco's question"


def test_the_popup_lists_the_orders_waiting_on_the_seller(
    client: TestClient, store: OrderStore
) -> None:
    """The toolbar popup's *Waiting on you*: the Custom orders page's Needs you group. An order
    waiting on the buyer isn't in it."""
    _picked(store)
    _proof_sent(store, receipt=RECEIPT + 1)

    shown = client.get("/api/extension/needs-you")

    assert shown.json() == {
        "orders": [
            {
                "receipt": RECEIPT,
                "buyer_first_name": "Marco",
                "label": "Pick a proof",
                "message": None,
            }
        ]
    }
    stale = client.get("/api/extension/needs-you", headers={"X-Extension-Version": "older"})
    assert stale.status_code == 409


def test_the_panel_for_an_order_the_app_doesnt_have_is_404(client: TestClient) -> None:
    assert client.get("/api/extension/orders/1234").status_code == 404


def test_the_custom_orders_list_carries_the_capture_alert_until_a_capture_reads_again(
    client: TestClient,
) -> None:
    """design.md: the app raises an alert when a capture returns zero messages."""
    assert client.get("/api/orders").json()["extension_alert"] is None

    client.post("/api/extension/health", json=_health(messages=0))
    alert = client.get("/api/orders").json()["extension_alert"]
    client.post("/api/extension/health", json=_health(messages=4))

    assert "found no messages" in alert
    assert client.get("/api/orders").json()["extension_alert"] is None


def test_a_drafted_reminder_is_dropped_once_the_buyer_replies(
    client: TestClient, store: OrderStore
) -> None:
    """Sending the reminder after the buyer asked for changes would ask them to reply again."""
    _proof_sent(store)
    check_deadlines(store.workspace, now=NOW + SETTINGS_REMINDER)
    transitions.reply_classified(
        store, RECEIPT, classification="changes", at=NOW, settings=SETTINGS
    )

    assert _panel(client)["message"] is None


PHOTO_URL = "https://i.etsystatic.com/biscuit-again.jpg"


def _needs_photo(store: OrderStore) -> None:
    order = CustomPart(
        receipt=RECEIPT,
        listing=LISTING,
        variant=Variant(colour="Black", size="L"),
        answers={"photo": "photo/1.jpg", "name": "Biscuit"},
    )
    transitions.intake(store, order, at=NOW)
    transitions.run_requested(store, RECEIPT, job="photo-check", at=NOW)
    transitions.photo_checked(store, RECEIPT, problem="Half of his face is in shadow.", at=NOW)


def _jpeg() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (64, 48), (120, 100, 80)).save(buffer, "JPEG")
    return buffer.getvalue()


def _attach(
    client: TestClient, message: str, url: str = PHOTO_URL, image: bytes | None = None
) -> Any:
    data = {"receipt": str(RECEIPT), "message_id": message, "url": url}
    files = {"image": ("photo.jpg", image if image is not None else _jpeg(), "image/jpeg")}
    return client.post("/api/extension/attachments", data=data, files=files)


def test_a_new_photo_from_the_buyer_replaces_the_one_that_needed_a_clearer_photo(
    client: TestClient, store: OrderStore
) -> None:
    """design.md: needs_photo, then the new photo is captured, then the check runs again and
    generation follows."""
    _needs_photo(store)
    message = {"id": "13021991600", "sender": "buyer", "text": "Here's a better one!"}

    captured = _capture(client, {**message, "attachments": [PHOTO_URL]}).json()

    assert captured["attachments"] == [{"message_id": "13021991600", "url": PHOTO_URL}]
    saved = _attach(client, "13021991600")
    assert saved.status_code == 200
    assert saved.json() == {"status": "photo_check"}
    order = store.require_custom(RECEIPT)
    assert order.answers["photo"] == "photo/message-1.jpg"
    folder = store.workspace.order_dir(RECEIPT)
    assert (folder / "photo" / "message-1.jpg").read_bytes() == _jpeg()
    [note] = [e.payload for e in store.events(RECEIPT) if e.payload.get("attachment")]
    assert (note["photo"], note["replaced"]) == ("photo/message-1.jpg", "photo/1.jpg")
    assert [(r.job, r.state) for r in order_runs(store.workspace, RECEIPT)][-1] == (
        "photo-check",
        "queued",
    )
    assert _capture(client, message).json()["attachments"] == []
    assert _attach(client, "13021991600").json() == {"status": "photo_check"}, "saved once"


def test_a_photo_on_an_order_that_has_its_photo_is_only_recorded(
    client: TestClient, store: OrderStore
) -> None:
    _proof_sent(store)
    message = {"id": "13021991601", "sender": "buyer", "text": "Another angle"}
    _capture(client, {**message, "attachments": [PHOTO_URL]})

    _attach(client, "13021991601")

    order = store.require_custom(RECEIPT)
    assert order.answers["photo"] == "photo/1.jpg"
    assert order.status == "proof_sent"
    [note] = [e.payload for e in store.events(RECEIPT) if e.payload.get("attachment")]
    assert note["photo"] == "photo/message-1.jpg"
    assert "replaced" not in note


def test_an_attachment_no_captured_message_named_is_refused(
    client: TestClient, store: OrderStore
) -> None:
    _needs_photo(store)

    assert _attach(client, "13021999999").status_code == 404
    _capture(client, {"id": "1302", "sender": "buyer", "text": "", "attachments": [PHOTO_URL]})
    assert _attach(client, "1302", image=b"not an image").status_code == 422
    assert store.require_custom(RECEIPT).status == "needs_photo"
