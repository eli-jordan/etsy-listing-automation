"""The Chrome extension's API, ``/api/extension`` (technical design, *Chrome extension*;
extension-updates.md; plan PR 14). The extension reports what it sees on Etsy Messages and
the app applies it through the transition table; nothing here sends on Etsy.

The built extension's folder is a temp dir: tests never read the seller's install."""

from __future__ import annotations

import io
import itertools
import json
from concurrent.futures import ThreadPoolExecutor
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
from etsy_listings.core.application.receipts import send_watch
from etsy_listings.core.application.receipts.readings import send_readings
from etsy_listings.core.browser_extension import capture_alert
from etsy_listings.core.clients.t3 import T3Client, ThreadRun, ThreadStart
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.conversations import Conversation, ConversationStore, CustomRead, Message
from etsy_listings.core.orders import (
    CustomPart,
    OrderStore,
    Variant,
    transitions,
)
from etsy_listings.core.orders.runs import order_runs
from etsy_listings.core.workspace.sqlite import KV_EXTENSION_HEALTH, kv_get, state_db
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients
from tests.support.orders import Stage, advance_to
from tests.support.print_files import FakeUpscaler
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


def _order(store: OrderStore, status: Stage, receipt: int = RECEIPT) -> None:
    """Marco's order walked to ``status``: two candidates, ``v1`` picked."""
    variant, answers = Variant(colour="Black", size="L"), {"photo": "photo/1.jpg"}
    advance_to(
        store,
        receipt,
        status,
        at=NOW,
        model=MODEL,
        versions=2,
        picked="v1",
        current=False,
        buyer="Marco",
        variant=variant,
        answers=answers,
    )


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
    assert client.get("/api/extension/version").json() == {"version": BUILD, "simulator": False}

    _built(extension_dir, "8ca9eb41-dirty-20261203090000")

    assert client.get("/api/extension/version").json() == {
        "version": "8ca9eb41-dirty-20261203090000",
        "simulator": False,
    }


def test_the_version_falls_back_to_build_json_and_is_null_before_any_build(
    workspace: Workspace, tmp_path: Path
) -> None:
    folder = _built(tmp_path / "half")
    (folder / "manifest.json").unlink()
    missing = tmp_path / "never-built"

    half = TestClient(create_app(workspace, extension_dir=folder))
    none = TestClient(create_app(workspace, extension_dir=missing))

    assert half.get("/api/extension/version").json() == {"version": BUILD, "simulator": False}
    assert none.get("/api/extension/version").json() == {"version": None, "simulator": False}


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
    assert capture_alert(workspace) == inbox["alert"]
    with state_db(workspace).read() as conn:
        raw = kv_get(conn, KV_EXTENSION_HEALTH)
    assert raw is not None
    saved = json.loads(raw)
    assert saved["alert"] == inbox["alert"]
    assert saved["version"] == BUILD
    assert not workspace.extension_health_file().exists()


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
    _order(store, "proof_sent")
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
        add_version(
            workspace, run, key_design(), AgentVersion(MODEL, "Collar now red"), FakeUpscaler()
        )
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


def _read_action(store: OrderStore) -> str | None:
    """What the reading turn's one reading says the app did."""
    (read,) = [r for r in _conversation(store).custom_readings() if r.by == "ai"]
    return read.action


def _revised(store: OrderStore, times: int) -> None:
    """``times`` revised proofs sent after the first proof, each on a change request."""
    _order(store, "proof_sent")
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
    assert "Revision 3 past the 2 free, at no extra cost" in (_read_action(store) or "")
    message = _panel(client)["message"]
    assert message["kind"] == "extra-revised-proof"
    assert "no additional cost, but further revisions will cost extra" in message["text"]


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
    _order(store, "proof_sent")

    assert _make_it_anyway(client).status_code == 409
    assert order_runs(store.workspace, RECEIPT) == []


def _event_rows(store: OrderStore) -> list[tuple[int, str]]:
    return [(seq, event.model_dump_json()) for seq, event in store.events_after(RECEIPT, 0)]


def _message_lines(store: OrderStore) -> list[tuple[int, str]]:
    with state_db(store.workspace).read() as conn:
        rows = conn.execute(
            "SELECT seq, payload_json FROM conversations "
            "WHERE receipt = ? AND entry_kind = 'message' ORDER BY seq",
            (RECEIPT,),
        ).fetchall()
    return [(int(seq), str(payload)) for seq, payload in rows]


def test_no_revision_path_changes_a_message_already_on_the_order(
    client: TestClient, workspace: Workspace, store: OrderStore
) -> None:
    """Sent and captured messages are never rewritten: an automatic revision, Reply with price
    and Make it anyway only append to the order's log and the receipt's conversation."""
    _revised(store, 2)
    _version_files(store)
    _sent(client, None, "13021990020", text="Here is revision 2.")
    before = _event_rows(store)
    messages = _message_lines(store)

    _reply_and_classify(client, workspace, "changes", message="13021991560")
    after_revision = _event_rows(store)
    _sent(client, "extra-revised-proof", "13021990021")
    _reply_and_classify(client, workspace, "changes", message="13021991561")
    _sent(client, "extra-revision-price", "13021990022")
    after_price = _event_rows(store)
    assert _make_it_anyway(client).status_code == 201
    after_making = _event_rows(store)

    assert after_revision[: len(before)] == before
    assert after_price[: len(after_revision)] == after_revision
    assert after_making[: len(after_price)] == after_price
    assert _message_lines(store)[: len(messages)] == messages
    assert not workspace.order_events_file(RECEIPT).exists()
    assert not workspace.conversation_file(RECEIPT).exists()
    assert store.require_custom(RECEIPT).status == "generating"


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
    _order(store, "proof_ready")
    _version_files(store)

    answer = _sent(client, "proof", "13021990001")

    assert answer.status_code == 200
    assert answer.json() == {"status": "proof_sent", "proof": 1, "duplicate": False}
    order = store.require_custom(RECEIPT)
    assert order.deadlines is not None
    assert order.deadlines.reminder.isoformat() == "2026-12-03T06:30:00+00:00"
    assert order.deadlines.print_anyway.isoformat() == "2026-12-04T00:30:00+00:00"
    proof = workspace.order_dir(RECEIPT) / "proofs" / "1"
    assert [path.name for path in proof.iterdir()] == ["proof.json"], "v1.png is its only picture"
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


def test_an_approved_proof_goes_with_its_images_in_the_sellers_words(
    client: TestClient, store: OrderStore
) -> None:
    """ADR-0079: the order page drafts the proof with both images; the seller rewrites it and
    approves it; the extension attaches the images, sends it and reports what it read back."""
    _order(store, "proof_ready")
    _version_files(store)
    page = client.get(f"/api/orders/{RECEIPT}").json()
    draft = page["draft"]
    assert (draft["kind"], draft["tag"]) == ("proof", "Proof")
    assert [a["role"] for a in draft["attachments"]] == ["design", "mockup"]
    words = "Marco! Here it is. Tell me what you think."

    approved = client.post(f"/api/orders/{RECEIPT}/outbox", json={"kind": "proof", "text": words})

    assert approved.json()["outgoing"]["attachments"] == draft["attachments"]
    [send] = client.get("/api/extension/send-watch").json()["outbox"]
    assert (send["text"], send["attachments"]) == (words, draft["attachments"])
    claimed = client.post(f"/api/extension/outbox/{RECEIPT}/claim").json()
    assert claimed["send"] == send
    read_back = {
        "claim": claimed["claim"],
        "message_id": "13021990001",
        "text": words,
        "at": SENT_AT,
    }
    assert client.post(f"/api/extension/outbox/{RECEIPT}/sent", json=read_back).status_code == 204
    assert store.require_custom(RECEIPT).status == "proof_sent"
    assert [(s.kind, s.how) for s in _conversation(store).sends()] == [("proof", "extension")]


def _approve_proof(client: TestClient) -> None:
    body = {"kind": "proof", "text": "Here it is."}
    assert client.post(f"/api/orders/{RECEIPT}/outbox", json=body).status_code == 200


def test_an_approved_proof_isnt_sent_with_a_version_picked_since(
    client: TestClient, store: OrderStore
) -> None:
    advance_to(store, RECEIPT, "proof_ready", at=NOW, versions=2)
    _approve_proof(client)

    transitions.version_picked(store, RECEIPT, version="v2", at=NOW)

    assert client.post(f"/api/extension/outbox/{RECEIPT}/claim").status_code == 409
    page = client.get(f"/api/orders/{RECEIPT}").json()
    assert (page["outgoing"], page["draft"]["kind"]) == (None, "proof")


def test_an_approved_proof_isnt_sent_once_the_order_is_past_it(
    client: TestClient, store: OrderStore
) -> None:
    advance_to(store, RECEIPT, "proof_ready", at=NOW)
    _approve_proof(client)

    transitions.proof_sent(store, RECEIPT, at=NOW, settings=SETTINGS)

    assert client.post(f"/api/extension/outbox/{RECEIPT}/claim").status_code == 409


def test_a_proof_sent_while_none_is_being_picked_is_recorded_with_a_warning(
    client: TestClient, store: OrderStore
) -> None:
    """The message went out on Etsy, so it is on the timeline and not reported again."""
    _order(store, "proof_sent")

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
    _order(store, "proof_ready")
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


def test_the_printing_notice_waits_in_the_panel_until_it_is_sent(
    client: TestClient, store: OrderStore
) -> None:
    """design.md, *Silence*: the proof prints anyway and the seller sends the notice."""
    _order(store, "proof_sent")
    check_deadlines(store.workspace, now=NOW + SETTINGS_PRINT_ANYWAY)

    assert _panel(client)["message"]["kind"] == "printing-notice"

    _sent(client, "printing-notice", "13021990009")

    panel = _panel(client)
    assert (panel["state"], panel["message"]) == ("waiting", None)


def test_the_next_cards_hand_off_names_the_message(client: TestClient, store: OrderStore) -> None:
    """The Next card's send button carries the message kind; it wins over the status's."""
    _order(store, "proof_sent")

    assert _panel(client, "?message=reminder")["message"]["kind"] == "reminder"
    assert _panel(client, "?message=photo-request")["message"]["kind"] == "photo-request"


def test_the_popup_lists_the_orders_waiting_on_the_seller(
    client: TestClient, store: OrderStore
) -> None:
    """The toolbar popup's *Waiting on you*: the Custom orders page's Needs you group. An order
    waiting on the buyer isn't in it."""
    _order(store, "proof_ready")
    _order(store, "proof_sent", receipt=RECEIPT + 1)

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


def test_a_phone_send_has_the_extension_check_its_conversation_each_minute_for_ten_minutes(
    client: TestClient, store: OrderStore, workspace: Workspace
) -> None:
    """A phone's *Copy & open in Etsy* sends where the extension can't see: until the app
    knows the conversation the extension checks the inbox's newest threads, then that one."""
    _order(store, "proof_sent")
    assert client.get("/api/extension/send-watch").json() == {
        "conversations": [],
        "new_conversation": False,
        "outbox": [],
    }

    assert client.post(f"/api/orders/{RECEIPT}/send-watch").status_code == 204
    first = client.get("/api/extension/send-watch").json()
    store.update(RECEIPT, lambda order: order.model_copy(update={"conversation_id": 1489203317}))
    then = client.get("/api/extension/send-watch").json()

    assert first == {"conversations": [], "new_conversation": True, "outbox": []}
    assert then == {"conversations": [1489203317], "new_conversation": False, "outbox": []}
    assert client.post(f"/api/orders/{RECEIPT + 9}/send-watch").status_code == 404


def test_a_send_watch_ends_ten_minutes_after_the_press(workspace: Workspace) -> None:
    send_watch.watch_send(workspace, RECEIPT, now=NOW)

    assert send_watch.watching(workspace, now=NOW + timedelta(minutes=9)).new_conversation
    assert not send_watch.watching(workspace, now=NOW + timedelta(minutes=10)).new_conversation
    assert workspace.state_db_file().is_file()
    assert not workspace.send_watch_file().exists()


def test_a_send_watch_ends_once_a_new_seller_message_is_read_back(
    store: OrderStore, workspace: Workspace
) -> None:
    _order(store, "proof_sent")
    store.update(RECEIPT, lambda order: order.model_copy(update={"conversation_id": 2000}))
    earlier = Message(message_id="s1", sender="seller", text="Hi", at=NOW, recorded_at=NOW)
    ConversationStore(workspace).append(RECEIPT, earlier)
    send_watch.watch_send(workspace, RECEIPT, now=NOW)
    later = NOW + timedelta(minutes=2)

    assert send_watch.watching(workspace, now=later).conversations == [2000]
    went = Message(message_id="s2", sender="seller", text="Sent", at=later, recorded_at=later)
    ConversationStore(workspace).append(RECEIPT, went)
    assert send_watch.watching(workspace, now=later).conversations == []


def test_concurrent_send_watches_preserve_every_watched_conversation(
    store: OrderStore, workspace: Workspace
) -> None:
    receipts = [RECEIPT + idx for idx in range(6)]
    for idx, receipt_id in enumerate(receipts):
        _order(store, "proof_sent", receipt=receipt_id)
        store.update(
            receipt_id,
            lambda order, cid=2000 + idx: order.model_copy(update={"conversation_id": cid}),
        )

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(lambda rid: send_watch.watch_send(workspace, rid, now=NOW), receipts))

    watched = send_watch.watching(workspace, now=NOW + timedelta(minutes=1))
    assert sorted(watched.conversations) == [2000 + idx for idx in range(6)]
    assert not watched.new_conversation
    assert not workspace.send_watch_file().exists()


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
    _order(store, "proof_sent")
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
