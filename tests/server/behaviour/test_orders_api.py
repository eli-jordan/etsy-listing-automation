"""The seller's orders API, ``/api/orders`` (technical design, *UI*; interactions, *Custom
orders page* and *The order page*; plan PR 10). Every status change goes through the
transition table; no route sends on Etsy or touches Printify."""

from __future__ import annotations

import io
import json
import shutil
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from etsy_listings.core.application.orders import agent_api
from etsy_listings.core.application.orders.design_runs import request_run
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.config.custom_designs import CustomDesignsSettings, DesignBudgetSettings
from etsy_listings.core.orders import Order, OrderStore, Variant, Version, new_event, transitions
from etsy_listings.core.orders.runs import (
    RunRecord,
    RunState,
    load_run,
    new_run,
    order_runs,
    save_run,
)
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app
from etsy_listings.server.api.orders import OrderEventLog

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.print_files import approved_order
from tests.support.print_files import key_design as print_key_design
from tests.support.t3 import (
    LINK,
    T3_PATH,
    THREAD,
    key_design,
    t3_opened,
    t3_refused,
    t3_shown,
)

RECEIPT = 4270811257
OTHER = 4270811300
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}
MODEL = "nano-banana-2.1"


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(
        workspace_root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": [PHOTO],
            "proofs": [{"model": MODEL}],
        },
    )
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def store(workspace: Workspace) -> OrderStore:
    return OrderStore(workspace)


@pytest.fixture
def client(workspace: Workspace) -> TestClient:
    return TestClient(create_app(workspace, clients=FakeClients().factories()))


def _order(store: OrderStore, receipt: int = RECEIPT, *, at: datetime = NOW) -> None:
    order = Order(
        receipt=receipt,
        listing=LISTING,
        ordered_at=at,
        buyer_first_name="Ana",
        variant=Variant(colour="Black", size="L"),
        answers={"photo": "photo/1.jpg"},
    )
    transitions.intake(store, order, at=at)


def _with_versions(store: OrderStore, receipt: int = RECEIPT, count: int = 2) -> None:
    """An order at Pick a proof with ``count`` candidates, as a generate run leaves it."""
    transitions.run_requested(store, receipt, job="photo-check", at=NOW)
    transitions.photo_checked(store, receipt, problem=None, at=NOW)
    versions = [Version(id=f"v{n}", model=MODEL, made_at=NOW) for n in range(1, count + 1)]
    store.update(receipt, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, receipt, at=NOW)


def _approved(store: OrderStore, receipt: int = RECEIPT) -> None:
    _with_versions(store, receipt)
    settings = CustomDesignsSettings()
    transitions.version_picked(store, receipt, version="v1", at=NOW)
    transitions.proof_sent(store, receipt, at=NOW, settings=settings)
    transitions.reply_classified(
        store, receipt, classification="approval", at=NOW, settings=settings
    )


def _two_models(workspace: Workspace) -> None:
    edit_listing(
        workspace.root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": [PHOTO],
            "proofs": [{"model": MODEL}, {"model": "gpt-image-2"}],
        },
    )


def _proof_sent(store: OrderStore, receipt: int = RECEIPT) -> None:
    _with_versions(store, receipt)
    transitions.version_picked(store, receipt, version="v1", at=NOW)
    transitions.proof_sent(store, receipt, at=NOW, settings=CustomDesignsSettings())


def _message(store: OrderStore, kind: Any, **payload: Any) -> str:
    event = new_event(kind, NOW, **payload)
    store.append(RECEIPT, event)
    return event.id


def _stopped(store: OrderStore, run: str, state: RunState, cause: Any) -> None:
    """The run ended as ``state`` and blocked its order, as the queue leaves it."""
    save_run(
        store.workspace,
        load_run(store.workspace, run).model_copy(update={"state": state, "ended_at": NOW}),
    )
    transitions.blocked(store, RECEIPT, cause=cause, detail="It stopped.", at=NOW)


def _asking(workspace: Workspace, store: OrderStore, job: Any) -> RunRecord:
    """A run that stopped to ask (exit 2), as the queue leaves it: the order still in its
    step, the run waiting on the seller in its T3 thread."""
    _order(store)
    run = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    if job != "photo-check":
        save_run(store.workspace, run.model_copy(update={"state": "finished", "ended_at": NOW}))
        transitions.photo_checked(store, RECEIPT, problem=None, at=NOW)
        run = new_run(store.workspace, RECEIPT, job=job, notes="", at=NOW)
    stopped = run.model_copy(
        update={
            "state": "asking",
            "started_at": NOW,
            "ended_at": NOW,
            "thread_id": THREAD,
            "link": LINK,
        }
    )
    save_run(store.workspace, stopped)
    return stopped


def test_the_list_carries_each_order_with_its_presentation_and_the_needs_you_count(
    store: OrderStore, client: TestClient
) -> None:
    _order(store, RECEIPT)
    _with_versions(store, RECEIPT)
    _order(store, OTHER, at=NOW + timedelta(hours=1))

    response = client.get("/api/orders")

    assert response.status_code == 200
    body = response.json()
    assert body["needs_you"] == 1
    rows = {row["receipt"]: row for row in body["orders"]}
    assert (rows[RECEIPT]["label"], rows[RECEIPT]["group"]) == ("Pick a proof", "needs_you")
    assert (rows[OTHER]["label"], rows[OTHER]["group"]) == ("Generating", "waiting")
    assert rows[RECEIPT]["next"] == "Pick the design for Ana's proof"
    assert rows[RECEIPT]["photo"] == "photo/1.jpg"
    assert (rows[RECEIPT]["listing"], rows[RECEIPT]["variant"]) == (
        LISTING,
        {"colour": "Black", "size": "L"},
    )


def test_the_order_page_carries_its_versions_timeline_and_next_card(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)

    response = client.get(f"/api/orders/{RECEIPT}")

    assert response.status_code == 200
    body = response.json()
    assert body["order"]["status"] == "awaiting_review"
    assert [v["id"] for v in body["order"]["versions"]] == ["v1", "v2"]
    shown = body["presentation"]
    assert (shown["label"], shown["stage"], shown["stage_warning"]) == ("Pick a proof", 1, False)
    assert shown["next"]["primary"] == {
        "label": "Send proof for approval",
        "does": "etsy",
        "message": "proof",
        "url": None,
    }
    assert body["stages"] == ["Photo", "Proof", "Buyer approval", "Printing", "Shipped"]
    triggers = [e["payload"]["trigger"] for e in body["timeline"] if e["kind"] == "status"]
    assert triggers == ["intake", "run_requested", "photo_checked", "run_finished"]


def test_the_order_page_names_the_listing_s_questions_and_mockup(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    edit_listing(
        workspace.root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": [PHOTO],
            "proofs": [{"model": MODEL}],
            "proof_mockup": {"template": "flat-lay-01"},
        },
    )
    _order(store)

    body = client.get(f"/api/orders/{RECEIPT}").json()

    assert body["questions"] == [{"id": "photo", "type": "photo", "label": "Photo of your pet"}]
    assert body["listing_mockup"] == {"template": "flat-lay-01", "position": None}


def test_the_order_page_names_the_ordered_colour_as_mockup_photos_are_named(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    store.update(
        RECEIPT, lambda o: o.model_copy(update={"variant": Variant(colour="Blue Jean", size="L")})
    )

    assert client.get(f"/api/orders/{RECEIPT}").json()["colour_slug"] == "blue-jean"


def test_the_ordered_colour_follows_the_workspace_s_colour_exceptions(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    workspace.exceptions_file().write_bytes(b"Heather Prism Peach: prism-peach\n")
    _order(store)
    store.update(
        RECEIPT,
        lambda o: o.model_copy(update={"variant": Variant(colour="Heather Prism Peach", size="L")}),
    )

    assert client.get(f"/api/orders/{RECEIPT}").json()["colour_slug"] == "prism-peach"


def test_an_order_whose_listing_is_gone_still_opens_without_its_questions(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _order(store)
    store.update(RECEIPT, lambda o: o.model_copy(update={"listing": "retired-and-deleted"}))

    body = client.get(f"/api/orders/{RECEIPT}").json()

    assert (body["questions"], body["listing_mockup"]) == ([], None)


def test_the_order_page_carries_what_the_design_editor_offers(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    edit_listing(
        workspace.root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": [PHOTO],
            "proofs": [{"model": "gpt-image-2"}, {"model": MODEL}, {"model": MODEL}],
        },
    )
    _order(store)

    editor = client.get(f"/api/orders/{RECEIPT}").json()["editor"]

    assert editor == {
        "models": [{"id": "gpt-image-2", "cost": "0.05"}, {"id": MODEL, "cost": "0.03"}],
        "free_revisions": 2,
        "max_generations": 8,
        "style_reference": False,
    }


def test_the_order_serves_its_listing_s_style_reference(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    reference = workspace.root / "designs" / "style.png"
    reference.parent.mkdir(exist_ok=True)
    reference.write_bytes(key_design((40, 50)))
    edit_listing(
        workspace.root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": [PHOTO],
            "proofs": [{"model": MODEL}],
            "style_reference": "designs/style.png",
        },
    )
    _order(store)

    served = client.get(f"/api/orders/{RECEIPT}/style-reference")

    assert (served.status_code, served.content) == (200, reference.read_bytes())
    assert client.get(f"/api/orders/{RECEIPT}").json()["editor"]["style_reference"] is True


def test_an_order_whose_listing_has_no_style_reference_serves_none(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)

    assert client.get(f"/api/orders/{RECEIPT}/style-reference").status_code == 404


def test_a_row_ships_by_the_order_s_date(store: OrderStore, client: TestClient) -> None:
    _order(store)
    store.update(RECEIPT, lambda o: o.model_copy(update={"ship_by": NOW + timedelta(days=5)}))

    (row,) = client.get("/api/orders").json()["orders"]

    assert row["ship_by"] == "2026-12-07T12:00:00Z"


def _syncing(workspace: Workspace, run: Any) -> TestClient:
    def jobs(_workspace: Workspace, _clients: Any) -> tuple[TimedJob, ...]:
        return (TimedJob("etsy_receipts", timedelta(hours=1), run, label="Receipts"),)

    return TestClient(create_app(workspace, clients=FakeClients().factories(), timed_jobs=jobs))


def test_sync_orders_takes_in_receipts_now_and_says_when(workspace: Workspace) -> None:
    store = OrderStore(workspace)
    client = _syncing(workspace, lambda: _order(store))
    assert client.get("/api/orders").json()["synced_at"] is None

    response = client.post("/api/orders/sync")

    assert response.status_code == 200
    body = response.json()
    assert [row["receipt"] for row in body["orders"]] == [RECEIPT]
    assert body["synced_at"] is not None
    assert client.get("/api/orders").json()["synced_at"] == body["synced_at"]


def test_a_sync_that_fails_says_so(workspace: Workspace) -> None:
    def failing() -> None:
        raise RuntimeError("Etsy was down")

    response = _syncing(workspace, failing).post("/api/orders/sync")

    assert response.status_code == 502
    assert "server log" in response.json()["detail"]


def test_a_server_without_the_receipts_job_cannot_sync(client: TestClient) -> None:
    assert client.post("/api/orders/sync").status_code == 503


def test_an_unknown_order_is_404(client: TestClient) -> None:
    response = client.get(f"/api/orders/{RECEIPT}")

    assert response.status_code == 404
    assert str(RECEIPT) in response.json()["detail"]


def test_picking_a_version_makes_it_current_for_the_proof(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)

    response = client.post(f"/api/orders/{RECEIPT}/current-version", json={"version": "v2"})

    assert response.status_code == 200
    assert (response.json()["order"]["current_version"], response.json()["order"]["status"]) == (
        "v2",
        "proof_ready",
    )
    assert store.require(RECEIPT).current_version == "v2"


def test_picking_a_version_is_refused_once_the_buyer_approved(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _approved(store)

    response = client.post(f"/api/orders/{RECEIPT}/current-version", json={"version": "v2"})

    assert response.status_code == 409
    assert "approved" in response.json()["detail"]
    assert store.require(RECEIPT).current_version == "v1"


def test_picking_a_version_the_order_does_not_have_is_refused(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)

    response = client.post(f"/api/orders/{RECEIPT}/current-version", json={"version": "v9"})

    assert response.status_code == 409
    assert store.require(RECEIPT).current_version is None


def test_the_order_takes_its_own_mockup_and_resets_to_the_listing(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)
    corners = [(300.0, 200.0), (700.0, 210.0), (690.0, 700.0), (290.0, 690.0)]
    position = {"bounding_box": [{"x": x, "y": y} for x, y in corners]}

    adjusted = client.put(
        f"/api/orders/{RECEIPT}/mockup", json={"template": "flat-lay-01", "position": position}
    )

    assert adjusted.status_code == 200
    assert adjusted.json()["order"]["mockup"] == {"template": "flat-lay-01", "position": position}
    mockup = store.require(RECEIPT).mockup
    assert mockup is not None
    assert mockup.template == "flat-lay-01"

    reset = client.delete(f"/api/orders/{RECEIPT}/mockup")

    assert reset.status_code == 200
    assert store.require(RECEIPT).mockup is None


def test_a_mockup_change_signals_other_pages_silently(
    store: OrderStore, client: TestClient
) -> None:
    """Each nudge is one ``changed`` event the order's SSE stream carries to other open pages;
    the timeline shows none of them, and saving the same mockup again sends nothing."""
    _order(store)
    _with_versions(store)
    choice = {"template": "flat-lay-01", "position": None}

    client.put(f"/api/orders/{RECEIPT}/mockup", json=choice)
    client.put(f"/api/orders/{RECEIPT}/mockup", json=choice)
    client.delete(f"/api/orders/{RECEIPT}/mockup")

    changed = [e.payload for e in store.events(RECEIPT) if e.kind == "changed"]
    assert changed == [{"what": "mockup"}, {"what": "mockup"}]


def test_a_mockup_template_the_workspace_does_not_have_is_refused(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)

    response = client.put(f"/api/orders/{RECEIPT}/mockup", json={"template": "no-such-template"})

    assert response.status_code == 422
    assert store.require(RECEIPT).mockup is None


def test_the_mockup_is_locked_once_the_buyer_approved(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _approved(store)

    assert (
        client.put(f"/api/orders/{RECEIPT}/mockup", json={"template": "flat-lay-01"}).status_code
        == 409
    )
    assert client.delete(f"/api/orders/{RECEIPT}/mockup").status_code == 409


def test_not_right_re_runs_the_transition_as_the_seller_classified_the_reply(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _proof_sent(store)
    message = _message(
        store, "buyer_message", text="Could her eyes be greener?", classification="note"
    )

    response = client.post(
        f"/api/orders/{RECEIPT}/messages/{message}/classification",
        json={"classification": "changes"},
    )

    assert response.status_code == 200
    # design.md, *Revise*: a change request queues the edit run, on the buyer's words.
    assert store.require(RECEIPT).status == "generating"
    [run] = order_runs(store.workspace, RECEIPT)
    assert (run.job, run.notes) == ("edit", "Could her eyes be greener?")
    [note] = [e.payload for e in store.events(RECEIPT) if e.payload.get("reclassified")]
    assert note == {
        "reclassified": message,
        "classification": "changes",
        "previous": "note",
        "note": "Re-run as Changes requested.",
        "change_notes": "Could her eyes be greener?",
    }


def test_not_right_names_the_agents_classification_as_the_previous_one(
    store: OrderStore, client: TestClient
) -> None:
    """A classify run's reading is an ``app`` event naming the message (plan PR 14)."""
    _order(store)
    _proof_sent(store)
    message = _message(store, "buyer_message", text="Thanks!", message_id="130219")
    store.append(
        RECEIPT,
        new_event("app", NOW, classified=["130219"], classification="note", action="Logged"),
    )

    client.post(
        f"/api/orders/{RECEIPT}/messages/{message}/classification",
        json={"classification": "question"},
    )

    [note] = [e.payload for e in store.events(RECEIPT) if e.payload.get("reclassified")]
    assert note["previous"] == "note"


def test_not_right_after_the_order_moved_on_records_the_reading_and_changes_nothing(
    store: OrderStore, client: TestClient
) -> None:
    """Review revision: the reply was already acted on, so re-running it can't move the order;
    the seller never sees a raw transition refusal."""
    _order(store)
    _proof_sent(store)
    message = _message(store, "buyer_message", text="Can her eyes be greener?")
    transitions.reply_classified(
        store, RECEIPT, classification="changes", at=NOW, settings=CustomDesignsSettings()
    )
    before = store.require(RECEIPT).status

    response = client.post(
        f"/api/orders/{RECEIPT}/messages/{message}/classification",
        json={"classification": "question"},
    )

    assert response.status_code == 200
    assert store.require(RECEIPT).status == before
    [note] = [e.payload for e in store.events(RECEIPT) if e.payload.get("reclassified")]
    assert note["classification"] == "question"
    assert "Nothing changed" in str(note["note"])


def test_a_seller_message_cannot_be_reclassified(store: OrderStore, client: TestClient) -> None:
    _order(store)
    _proof_sent(store)
    message = _message(store, "seller_message", text="Here is your proof!")

    response = client.post(
        f"/api/orders/{RECEIPT}/messages/{message}/classification",
        json={"classification": "approval"},
    )

    assert response.status_code == 409
    assert store.require(RECEIPT).status == "proof_sent"


def test_reclassifying_a_message_the_order_does_not_have_is_404(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _proof_sent(store)

    response = client.post(
        f"/api/orders/{RECEIPT}/messages/nope/classification", json={"classification": "approval"}
    )

    assert response.status_code == 404


def test_not_right_on_an_approved_order_only_corrects_the_reading(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _approved(store)
    message = _message(store, "buyer_message", text="Love it!", classification="approval")

    response = client.post(
        f"/api/orders/{RECEIPT}/messages/{message}/classification",
        json={"classification": "changes"},
    )

    assert response.status_code == 200
    assert store.require(RECEIPT).status == "approved"
    assert order_runs(store.workspace, RECEIPT) == []


def test_the_design_editor_queues_an_edit_run_with_its_notes_and_budget(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)
    transitions.version_picked(store, RECEIPT, version="v2", at=NOW)

    response = client.post(
        f"/api/orders/{RECEIPT}/runs",
        json={
            "job": "edit",
            "notes": "Greener eyes",
            "budget": {"max_generations": 3, "max_spend": "0.30"},
        },
    )

    assert response.status_code == 201
    assert response.json()["order"]["status"] == "generating"
    run = response.json()["runs"][-1]
    assert (run["job"], run["state"], run["notes"]) == ("edit", "queued", "Greener eyes")
    budget = json.loads(
        (store.workspace.order_dir(RECEIPT) / "runs" / run["id"] / "budget.json").read_bytes()
    )
    assert (budget["max_generations"], budget["max_spend"], budget["max_versions"]) == (3, 0.3, 3)
    assert budget["allowed_models"] == [MODEL]


def test_the_design_editor_s_models_narrow_what_the_run_may_use(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _two_models(workspace)
    _order(store)
    _with_versions(store)

    response = client.post(
        f"/api/orders/{RECEIPT}/runs", json={"job": "generate", "models": ["gpt-image-2"]}
    )

    assert response.status_code == 201
    run = response.json()["runs"][-1]["id"]
    budget = json.loads(
        (store.workspace.order_dir(RECEIPT) / "runs" / run / "budget.json").read_bytes()
    )
    assert budget["allowed_models"] == ["gpt-image-2"]
    assert budget["model_costs"] == {"gpt-image-2": 0.05}


def test_a_model_the_listing_does_not_allow_is_refused_before_the_run_queues(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)

    response = client.post(
        f"/api/orders/{RECEIPT}/runs", json={"job": "edit", "models": ["gpt-image-2"]}
    )

    assert response.status_code == 422
    assert "gpt-image-2" in response.json()["detail"]
    assert store.require(RECEIPT).status == "awaiting_review"
    assert order_runs(store.workspace, RECEIPT) == []


def test_generate_anyway_queues_a_generate_run_from_needs_a_clearer_photo(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    transitions.run_requested(store, RECEIPT, job="photo-check", at=NOW)
    transitions.photo_checked(store, RECEIPT, problem="Too dark.", at=NOW)

    response = client.post(f"/api/orders/{RECEIPT}/runs", json={"job": "generate"})

    assert response.status_code == 201
    assert response.json()["runs"][-1]["job"] == "generate"
    assert store.require(RECEIPT).status == "generating"


def test_a_design_run_is_refused_once_the_buyer_approved(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _approved(store)

    response = client.post(f"/api/orders/{RECEIPT}/runs", json={"job": "generate", "notes": "x"})

    assert response.status_code == 409
    assert store.require(RECEIPT).status == "approved"


def _t3_project(root: Path) -> None:
    path = root / "settings.yaml"
    document = (yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None) or {}
    document.setdefault("custom_designs", {})["design_runs"] = {"t3_project": "shop-workspace"}
    path.write_bytes(yaml.safe_dump(document).encode())


def _session_client(
    workspace: Workspace, start: Any, *, named: bool = True
) -> tuple[TestClient, ScriptedCliHost]:
    if named:
        _t3_project(workspace.root)
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        runs={("thread", "start"): start, ("thread", "show"): t3_shown()},
    )
    app = create_app(workspace, clients=FakeClients(cli_host=host).factories())
    return TestClient(app), host


def test_work_on_this_with_an_agent_opens_a_t3_session_and_records_its_link(
    workspace: Workspace, store: OrderStore
) -> None:
    client, host = _session_client(workspace, t3_opened())
    _order(store)
    _with_versions(store)
    transitions.version_picked(store, RECEIPT, version="v2", at=NOW)

    response = client.post(
        f"/api/orders/{RECEIPT}/sessions", json={"job": "edit", "notes": "Greener eyes"}
    )

    assert response.status_code == 201
    body = response.json()
    assert body["order"]["status"] == "proof_ready"
    run = body["runs"][-1]
    assert (run["job"], run["state"], run["thread_id"], run["link"]) == (
        "edit",
        "interactive",
        THREAD,
        LINK,
    )
    session = body["timeline"][-1]
    assert session["kind"] == "agent_run"
    assert (session["payload"]["outcome"], session["payload"]["link"]) == ("interactive", LINK)
    start = host.run_calls[0]
    assert "--wait" not in start.argv
    assert start.input_text is not None
    assert "Job: edit" in start.input_text
    assert f"Run: {run['id']}" in start.input_text
    assert "Greener eyes" in start.input_text


def test_a_session_s_versions_join_the_strip_without_moving_the_order(
    workspace: Workspace, store: OrderStore
) -> None:
    client, _ = _session_client(workspace, t3_opened())
    _order(store)
    _with_versions(store)
    run = client.post(f"/api/orders/{RECEIPT}/sessions", json={"job": "generate"}).json()
    session = run["runs"][-1]["id"]

    agent_api.add_version(workspace, session, key_design(), agent_api.AgentVersion(MODEL, "ok"))

    order = store.require(RECEIPT)
    assert [v.id for v in order.versions] == ["v1", "v2", "v3"]
    assert order.status == "awaiting_review"


def test_a_session_takes_no_versions_once_the_buyer_approved(
    workspace: Workspace, store: OrderStore
) -> None:
    client, _ = _session_client(workspace, t3_opened())
    _order(store)
    _with_versions(store)
    session = client.post(f"/api/orders/{RECEIPT}/sessions", json={"job": "generate"}).json()
    transitions.version_picked(store, RECEIPT, version="v1", at=NOW)
    settings = CustomDesignsSettings()
    transitions.proof_sent(store, RECEIPT, at=NOW, settings=settings)
    transitions.reply_classified(
        store, RECEIPT, classification="approval", at=NOW, settings=settings
    )

    with pytest.raises(agent_api.SessionClosedError, match="approved"):
        agent_api.add_version(
            workspace, session["runs"][-1]["id"], key_design(), agent_api.AgentVersion(MODEL, "")
        )


def test_a_session_with_t3_code_not_running_is_refused_and_the_order_stays(
    workspace: Workspace, store: OrderStore
) -> None:
    client, _ = _session_client(workspace, t3_refused())
    _order(store)
    _with_versions(store)

    response = client.post(f"/api/orders/{RECEIPT}/sessions", json={"job": "generate"})

    assert response.status_code == 409
    assert "Start T3 Code" in response.json()["detail"]
    assert store.require(RECEIPT).status == "awaiting_review"
    assert [r.state for r in order_runs(store.workspace, RECEIPT)] == ["failed"]
    assert all(e.kind != "agent_run" for e in store.events(RECEIPT))


def test_a_session_is_refused_once_the_buyer_approved(
    workspace: Workspace, store: OrderStore
) -> None:
    client, host = _session_client(workspace, t3_opened())
    _order(store)
    _approved(store)

    response = client.post(f"/api/orders/{RECEIPT}/sessions", json={"job": "generate"})

    assert response.status_code == 409
    assert host.run_calls == []


def test_without_a_named_t3_project_a_session_starts_in_the_workspace_s(
    workspace: Workspace, store: OrderStore
) -> None:
    """``t3`` takes a path inside a project, so the workspace root names its project."""
    client, host = _session_client(workspace, t3_opened(), named=False)
    _order(store)
    _with_versions(store)

    response = client.post(f"/api/orders/{RECEIPT}/sessions", json={"job": "generate"})

    assert response.status_code == 201
    start = host.run_calls[0].argv
    assert start[start.index("start") + 1] == str(workspace.root)


def test_retry_now_queues_again_the_run_t3_code_could_not_start(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _order(store)
    run = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    _stopped(store, run.id, "blocked", "t3_not_running")

    response = client.post(f"/api/orders/{RECEIPT}/retry")

    assert response.status_code == 200
    assert response.json()["order"]["status"] == "photo_check"
    assert [(r.id, r.state) for r in order_runs(store.workspace, RECEIPT)] == [(run.id, "queued")]


def test_retry_now_queues_a_failed_edit_run_again_with_its_notes_and_budget(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)
    transitions.version_picked(store, RECEIPT, version="v1", at=NOW)
    budget = DesignBudgetSettings(max_generations=2, max_spend=Decimal("0.20"))
    run = request_run(workspace, RECEIPT, job="edit", at=NOW, notes="Greener eyes", budget=budget)
    _stopped(store, run.id, "failed", "run_failed")

    response = client.post(f"/api/orders/{RECEIPT}/retry")

    assert response.status_code == 200
    assert store.require(RECEIPT).status == "generating"
    failed, again = order_runs(store.workspace, RECEIPT)
    assert (failed.id, failed.state) == (run.id, "failed")
    assert (again.job, again.state, again.notes) == ("edit", "queued", "Greener eyes")
    queued_budget = json.loads(
        (store.workspace.order_dir(RECEIPT) / "runs" / again.id / "budget.json").read_bytes()
    )
    assert (queued_budget["max_generations"], queued_budget["max_spend"]) == (2, 0.2)


def test_retry_now_is_refused_for_an_order_that_is_not_blocked(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _with_versions(store)

    response = client.post(f"/api/orders/{RECEIPT}/retry")

    assert response.status_code == 409
    assert store.require(RECEIPT).status == "awaiting_review"


def test_finishing_a_resumed_generate_run_moves_the_order_to_pick_a_proof(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    run = _asking(workspace, store, "generate")
    agent_api.add_version(workspace, run.id, key_design(), agent_api.AgentVersion(MODEL, "Ok"))

    response = client.post(f"/api/orders/{RECEIPT}/runs/{run.id}/finish")

    assert response.status_code == 200
    assert response.json()["order"]["status"] == "awaiting_review"
    assert load_run(store.workspace, run.id).state == "finished"
    [ended] = [e.payload for e in store.events(RECEIPT) if e.kind == "agent_run"]
    assert (ended["run"], ended["outcome"], ended["versions"], ended["link"]) == (
        run.id,
        "completed",
        ["v1"],
        LINK,
    )


def test_finishing_a_resumed_photo_check_applies_the_sentence_it_saved(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    run = _asking(workspace, store, "photo-check")
    agent_api.photo_crop(workspace, run.id, None, "The photo is too dark to see her eyes.")

    response = client.post(f"/api/orders/{RECEIPT}/runs/{run.id}/finish")

    assert response.status_code == 200
    order = store.require(RECEIPT)
    assert (order.status, order.photo_problem) == (
        "needs_photo",
        "The photo is too dark to see her eyes.",
    )


def test_a_run_that_has_not_resumed_cannot_be_finished(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    run = _asking(workspace, store, "generate")

    response = client.post(f"/api/orders/{RECEIPT}/runs/{run.id}/finish")

    assert response.status_code == 409
    assert "resumed" in response.json()["detail"]
    assert (load_run(store.workspace, run.id).state, store.require(RECEIPT).status) == (
        "asking",
        "generating",
    )


def test_a_resumed_generate_run_without_a_version_cannot_be_finished(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    run = _asking(workspace, store, "generate")
    agent_api.log(workspace, run.id, "Trying a lighter background.")

    response = client.post(f"/api/orders/{RECEIPT}/runs/{run.id}/finish")

    assert response.status_code == 409
    assert store.require(RECEIPT).status == "generating"


def test_only_a_run_that_stopped_to_ask_can_be_finished(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    run = _asking(workspace, store, "generate")
    save_run(store.workspace, run.model_copy(update={"state": "running", "ended_at": None}))

    response = client.post(f"/api/orders/{RECEIPT}/runs/{run.id}/finish")

    assert response.status_code == 409
    assert load_run(store.workspace, run.id).state == "running"


def test_finishing_another_order_s_run_is_404(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    run = _asking(workspace, store, "generate")

    assert client.post(f"/api/orders/{OTHER}/runs/{run.id}/finish").status_code == 404


def _frames(raw: str) -> list[dict[str, Any]]:
    """One dict per SSE frame: ``id`` and ``event`` as sent, ``data`` decoded."""
    frames = []
    for block in raw.strip("\n").split("\n\n"):
        fields = dict(line.split(": ", 1) for line in block.splitlines())
        frames.append({**fields, "data": json.loads(fields["data"])})
    return frames


def test_the_order_stream_pushes_a_status_event_when_a_transition_happens(
    store: OrderStore, client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _order(store)
    seen = len(store.events(RECEIPT))
    waiting = threading.Event()
    wait = OrderEventLog.wait_for_events

    def waited(log: OrderEventLog, after: int, /, *, timeout: float) -> Any:
        waiting.set()
        return wait(log, after, timeout=timeout)

    monkeypatch.setattr(OrderEventLog, "wait_for_events", waited)
    with ThreadPoolExecutor(1) as pool:
        stream = pool.submit(
            client.get, f"/api/orders/{RECEIPT}/events", headers={"Last-Event-ID": str(seen)}
        )
        assert waiting.wait(timeout=10), "the stream never opened"
        transitions.run_requested(store, RECEIPT, job="photo-check", at=NOW)
        transitions.cancelled(store, RECEIPT, at=NOW)
        response = stream.result(timeout=15)

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    frames = _frames(response.text)
    assert [(f["id"], f["event"]) for f in frames] == [
        (str(seen + 1), "status"),
        (str(seen + 2), "status"),
    ]
    assert [f["data"]["payload"]["to"] for f in frames] == ["photo_check", "cancelled"]
    assert frames[0]["data"]["kind"] == "status"


def test_the_order_stream_replays_what_came_after_last_event_id(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    transitions.run_requested(store, RECEIPT, job="photo-check", at=NOW)
    transitions.cancelled(store, RECEIPT, at=NOW)

    replayed = _frames(client.get(f"/api/orders/{RECEIPT}/events").text)
    after = _frames(
        client.get(f"/api/orders/{RECEIPT}/events", headers={"Last-Event-ID": "2"}).text
    )

    assert [f["id"] for f in replayed] == ["1", "2", "3"]
    assert [f["data"]["payload"]["to"] for f in after] == ["cancelled"]


def test_streaming_an_unknown_order_is_404(client: TestClient) -> None:
    assert client.get(f"/api/orders/{RECEIPT}/events").status_code == 404


def _picture(store: OrderStore, path: str) -> bytes:
    image = key_design(size=(64, 64))
    target = store.workspace.order_dir(RECEIPT) / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(image)
    return image


@pytest.mark.parametrize("path", ["photo/1.jpg", "photo/crop.png", "versions/v1.png"])
def test_the_order_serves_its_photo_crop_and_versions(
    store: OrderStore, client: TestClient, path: str
) -> None:
    _order(store)
    image = _picture(store, path)

    full = client.get(f"/api/orders/{RECEIPT}/images/{path}/file")
    thumbnail = client.get(f"/api/orders/{RECEIPT}/images/{path}/thumbnail")

    assert (full.status_code, full.content) == (200, image)
    assert full.headers["content-type"].startswith("image/")
    assert (thumbnail.status_code, thumbnail.headers["content-type"]) == (200, "image/png")


def test_an_image_the_order_does_not_have_is_404(store: OrderStore, client: TestClient) -> None:
    _order(store)

    assert client.get(f"/api/orders/{RECEIPT}/images/versions/v9.png/file").status_code == 404


def test_a_cleared_order_answers_404_for_each_deleted_picture_and_lists_no_photo(
    store: OrderStore, client: TestClient
) -> None:
    """Technical design, *Retention and backups*: 90 days after delivery the photo and the
    versions are deleted. A page or a tab left open asks for them; each answer is a clean 404."""
    _order(store)
    _with_versions(store)
    paths = ("photo/1.jpg", "photo/crop.png", "versions/v1.png")
    for path in paths:
        _picture(store, path)
    folder = store.workspace.order_dir(RECEIPT)
    for name in ("photo", "versions"):
        shutil.rmtree(folder / name)
    store.update(RECEIPT, lambda o: o.model_copy(update={"buyer_data_deleted_at": NOW}))

    for path in paths:
        for size in ("file", "thumbnail"):
            assert client.get(f"/api/orders/{RECEIPT}/images/{path}/{size}").status_code == 404
    design = f"orders/{RECEIPT}/versions/v1.png"
    preview = client.get("/api/mockup-preview", params={"design": design, "template": "x"})
    assert preview.status_code == 404
    [row] = client.get("/api/orders").json()["orders"]
    assert row["photo"] is None
    assert client.get(f"/api/orders/{RECEIPT}").json()["order"]["buyer_data_deleted_at"]


@pytest.mark.parametrize(
    "path",
    [
        "order.json",
        "events.jsonl",
        "print%2Fsupplied.png",
        "runs%2F4270811257-1%2Fbrief.txt",
        "photo%2F..%2Forder.json",
        "versions%2F..%2F..%2F..%2Fshop.yaml",
        "..%2F..%2Fshop.yaml",
        "photo%5C..%5C..%5Cshop.yaml",
        "C%3Ax.png",
    ],
)
@pytest.mark.parametrize("endpoint", ["file", "thumbnail"])
def test_only_pictures_in_the_photo_and_versions_folders_are_served(
    store: OrderStore, client: TestClient, path: str, endpoint: str
) -> None:
    """Every other file of the order folder, and every spelling of a way out of it."""
    _order(store)
    _picture(store, "print/supplied.png")

    response = client.get(f"/api/orders/{RECEIPT}/images/{path}/{endpoint}")

    assert response.status_code == 400
    assert response.headers["content-type"] == "application/json"


def test_a_row_shows_the_photo_check_s_crop_once_there_is_one(
    store: OrderStore, client: TestClient
) -> None:
    _order(store)
    _picture(store, "photo/crop.png")

    [row] = client.get("/api/orders").json()["orders"]

    assert row["photo"] == "photo/crop.png"


def _blocked_on_its_print_file(store: OrderStore) -> None:
    approved_order(store, RECEIPT, print_key_design())
    transitions.blocked(
        store,
        RECEIPT,
        cause="print_file",
        detail="The print file failed its checks: 3.1% of it is semi-transparent.",
        problems=["3.1% of it is semi-transparent."],
        at=NOW,
    )


def _print_png() -> bytes:
    art = Image.new("RGBA", (4500, 5400), (0, 0, 0, 0))
    ImageDraw.Draw(art).ellipse((400, 400, 4000, 5000), fill=(30, 90, 160, 255))
    buffer = io.BytesIO()
    art.save(buffer, "PNG")
    return buffer.getvalue()


def test_the_blocked_card_offers_the_three_print_file_fixes(
    store: OrderStore, client: TestClient
) -> None:
    _blocked_on_its_print_file(store)

    card = client.get(f"/api/orders/{RECEIPT}").json()["presentation"]["next"]

    assert card["title"] == "The print file needs fixing"
    assert card["print_file"] == {"problems": ["3.1% of it is semi-transparent."]}


def test_fix_with_an_agent_opens_a_print_file_session_whose_file_is_checked_at_once(
    workspace: Workspace, store: OrderStore
) -> None:
    client, host = _session_client(workspace, t3_opened())
    _blocked_on_its_print_file(store)

    response = client.post(f"/api/orders/{RECEIPT}/print-file-session")

    assert response.status_code == 201
    run = response.json()["runs"][-1]
    assert (run["job"], run["state"]) == ("print-file", "interactive")
    brief = host.run_calls[0].input_text or ""
    assert "Job: print-file" in brief
    assert "approved design (v1)" in brief
    assert "semi-transparent" in brief
    with pytest.raises(agent_api.NotADesignRunError):
        agent_api.add_version(workspace, run["id"], key_design(), agent_api.AgentVersion(MODEL, ""))

    agent_api.print_file(workspace, run["id"], _print_png())

    assert store.require(RECEIPT).status == "finishing"
    with pytest.raises(agent_api.SessionClosedError, match="no longer blocked"):
        agent_api.print_file(workspace, run["id"], _print_png())


def test_a_print_file_session_needs_an_order_blocked_on_its_print_file(
    workspace: Workspace, store: OrderStore
) -> None:
    client, _ = _session_client(workspace, t3_opened())
    _order(store)

    response = client.post(f"/api/orders/{RECEIPT}/print-file-session")

    assert response.status_code == 409


def test_supply_a_print_file_and_print_anyway_over_http(
    store: OrderStore, client: TestClient
) -> None:
    _blocked_on_its_print_file(store)

    supplied = client.post(
        f"/api/orders/{RECEIPT}/print-file",
        files={"image": ("print.png", _print_png(), "image/png")},
    )

    assert supplied.status_code == 200
    assert supplied.json()["order"]["status"] == "finishing"
    assert client.post(f"/api/orders/{RECEIPT}/print-anyway").status_code == 409


def test_the_order_list_carries_the_intake_alert(store: OrderStore, client: TestClient) -> None:
    health = store.workspace.intake_health_file()
    health.parent.mkdir(parents=True, exist_ok=True)
    health.write_text(json.dumps({"failures": 3, "error": "Etsy is down"}), encoding="utf-8")

    alert = client.get("/api/orders").json()["intake_alert"]

    assert "last 3 order syncs" in alert
    assert "Etsy is down" in alert
