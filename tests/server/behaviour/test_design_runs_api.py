"""The design agent's API, ``/api/design-runs/{run}/…`` (technical design, *What the agent
can call*; ADR-0065; plan PR 8b, P4 and P7): the agent writes only through these. None sends
a message or touches Printify, and only ``finish`` and a run's first version move the order,
through the transition table."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, NamedTuple

import pytest
import yaml
from fastapi.testclient import TestClient

from etsy_listings.core.application.orders.agent_api import open_session
from etsy_listings.core.application.orders.design_runs import request_run
from etsy_listings.core.conversations import CHECKOUT_NOTE, ConversationStore, Message
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, Version, transitions
from etsy_listings.core.orders.runs import (
    RunCaps,
    RunRecord,
    RunState,
    load_run,
    order_runs,
    run_dir,
    save_run,
)
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients
from tests.support.orders import order_run
from tests.support.t3 import key_design

RECEIPT = 4270811257
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}
MODEL = "nano-banana-2.1"


def _budget(root: Path, **budget: Any) -> None:
    path = root / "settings.yaml"
    document = (yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else None) or {}
    document.setdefault("custom_designs", {})["budget"] = budget
    path.write_bytes(yaml.safe_dump(document).encode())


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
    workspace = Workspace.discover(root_override=workspace_root)
    order = CustomPart(
        receipt=RECEIPT,
        listing=LISTING,
        variant=Variant(colour="Black", size="L"),
        answers={"photo": "photo/1.jpg"},
    )
    transitions.intake(OrderStore(workspace), order, at=NOW)
    return workspace


def _run(workspace: Workspace, job: Any = "photo-check", state: RunState = "running") -> RunRecord:
    """A run as the queue leaves it once its T3 thread has started."""
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW, notes="Crop to Bella")
    if job != "photo-check":
        store = OrderStore(workspace)
        transitions.photo_checked(store, RECEIPT, problem=None, at=NOW)
        record = order_run(store.workspace, RECEIPT, job=job, notes="", at=NOW)
        (run_dir(store.workspace, record) / "brief.txt").write_bytes(
            b"Use the custom-order-design skill."
        )
    started = record.model_copy(update={"state": state, "started_at": NOW})
    save_run(workspace, started)
    return started


def _with_version(workspace: Workspace) -> None:
    """A print file is made for the order's newest version."""
    version = Version(id="v1", model=MODEL, made_at=NOW)
    OrderStore(workspace).update_custom(
        RECEIPT, lambda o: o.model_copy(update={"versions": [version]})
    )


@pytest.fixture
def client(workspace: Workspace) -> TestClient:
    return TestClient(create_app(workspace, clients=FakeClients().factories()))


def _add(client: TestClient, run: str, image: bytes, **form: str) -> Any:
    fields = {"model": MODEL, "verdict": "Likeness ok", **form}
    return client.post(
        f"/api/design-runs/{run}/versions",
        files={"image": ("design.png", image, "image/png")},
        data=fields,
    )


def test_add_version_saves_the_design_and_records_it_on_the_run(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace, job="generate")

    response = _add(client, run.id, key_design())

    assert response.status_code == 201
    assert (response.json()["id"], response.json()["warning"]) == ("v1", None)
    assert (workspace.order_dir(RECEIPT) / "versions" / "v1.png").read_bytes() == key_design()
    assert load_run(workspace, run.id).versions == ["v1"]


def test_add_version_refuses_a_run_past_its_version_cap(
    workspace: Workspace, client: TestClient
) -> None:
    _budget(workspace.root, max_generations=1)
    run = _run(workspace, job="generate")
    assert _add(client, run.id, key_design()).status_code == 201

    response = _add(client, run.id, key_design())

    assert response.status_code == 409
    assert "1 version" in response.json()["detail"]
    assert len(OrderStore(workspace).require_custom(RECEIPT).versions) == 1


def test_the_caps_come_from_run_json_not_the_budget_the_agent_can_write(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace, job="generate")
    caps = RunCaps(max_generations=1, max_spend=0.5, max_versions=1, allowed_models=[MODEL])
    save_run(workspace, run.model_copy(update={"caps": caps}))
    lifted = {"max_versions": 99, "allowed_models": [MODEL, "gpt-image-2"]}
    (run_dir(workspace, run) / "budget.json").write_text(json.dumps(lifted), encoding="utf-8")
    assert _add(client, run.id, key_design()).status_code == 201

    past_cap = _add(client, run.id, key_design())
    other_model = _add(client, run.id, key_design(), model="gpt-image-2")

    assert (past_cap.status_code, other_model.status_code) == (409, 422)
    assert len(OrderStore(workspace).require_custom(RECEIPT).versions) == 1


def test_an_image_that_fails_the_checks_keeps_its_warning(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace, job="generate")

    response = _add(
        client, run.id, key_design(size=(928, 1152)), warning="The markings are approximate."
    )

    assert response.status_code == 201
    [version] = OrderStore(workspace).require_custom(RECEIPT).versions
    assert version.warning == (
        "The markings are approximate. 928x1152 is below 2K: the short side needs at least 1536 px."
    )


def test_a_run_that_stopped_to_ask_takes_versions_and_records_that_it_resumed(
    workspace: Workspace, client: TestClient
) -> None:
    """The seller answered in the run's T3 thread; the agent carries on through the app."""
    run = _run(workspace, job="generate", state="asking")

    assert _add(client, run.id, key_design()).status_code == 201
    assert (
        client.post(f"/api/design-runs/{run.id}/log", json={"text": "Retried"}).status_code == 201
    )

    resumed = load_run(workspace, run.id)
    assert (resumed.versions, resumed.resumed_at is not None) == (["v1"], True)
    events = OrderStore(workspace).events(RECEIPT)
    notes = [e.payload for e in events if e.kind == "app" and "note" in e.payload]
    assert notes == [{"run": run.id, "note": "The design run resumed in its T3 thread."}]


def test_context_gives_the_run_its_order_listing_budget_and_paths(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace)

    body = client.get(f"/api/design-runs/{run.id}/context").json()

    assert (body["run"]["id"], body["run"]["job"], body["run"]["notes"]) == (
        run.id,
        "photo-check",
        "Crop to Bella",
    )
    assert (body["order"]["receipt"], body["order"]["answers"]) == (
        RECEIPT,
        {"photo": "photo/1.jpg"},
    )
    assert body["custom"]["brief"] == "A woodcut of the {subject}."
    assert body["brief"].startswith("Use the custom-order-design skill.")
    assert body["allowed_models"] == [MODEL]
    assert body["budget"]["max_versions"] == 8
    order_dir = workspace.order_dir(RECEIPT)
    assert body["paths"] == {
        "order": str(order_dir),
        "photo": str(order_dir / "photo"),
        "versions": str(order_dir / "versions"),
        "run": str(order_dir / "runs" / run.id),
        "ledger": str(order_dir / "runs" / run.id / "ledger.jsonl"),
    }


@pytest.mark.parametrize("job", ["photo-check", "classify"])
def test_a_run_that_makes_no_designs_adds_no_version_or_print_file(
    workspace: Workspace, client: TestClient, job: Any
) -> None:
    """A classify run left from before reading turns read the buyer's own words: they mustn't
    reach the order as a design."""
    run = order_run(workspace, RECEIPT, job=job, notes="", at=NOW, state="running")
    image = {"image": ("design.png", key_design(), "image/png")}

    added = _add(client, run.id, key_design())
    printed = client.post(f"/api/design-runs/{run.id}/print-file", files=image)

    assert (added.status_code, printed.status_code) == (409, 409)
    assert OrderStore(workspace).require_custom(RECEIPT).versions == []


def test_context_points_at_the_style_reference_uploaded_beside_the_listing(
    workspace: Workspace, client: TestClient
) -> None:
    """The upload saves ``./style-reference.png``, which is relative to the listing folder."""
    reference = workspace.listing_dir(LISTING) / "style-reference.png"
    reference.write_bytes(key_design())
    edit_listing(
        workspace.root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": [PHOTO],
            "proofs": [{"model": MODEL}],
            "style_reference": "./style-reference.png",
        },
    )
    run = _run(workspace)

    body = client.get(f"/api/design-runs/{run.id}/context").json()

    assert body["paths"]["style_reference"] == str(reference)


def test_check_answers_the_problems_the_app_sees(workspace: Workspace, client: TestClient) -> None:
    run = _run(workspace)

    def check(image: bytes) -> Any:
        files = {"image": ("design.png", image, "image/png")}
        return client.post(f"/api/design-runs/{run.id}/check", files=files)

    assert check(key_design()).json() == {"problems": []}
    assert check(key_design(size=(928, 1152))).json() == {
        "problems": ["928x1152 is below 2K: the short side needs at least 1536 px."]
    }
    assert check(b"not a png").status_code == 422


def test_log_lines_land_on_the_run_and_its_context(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace)

    response = client.post(f"/api/design-runs/{run.id}/log", json={"text": "Cropped to her head."})

    assert response.status_code == 201
    log = client.get(f"/api/design-runs/{run.id}/context").json()["run"]["log"]
    assert [line["text"] for line in log] == ["Cropped to her head."]


def test_print_file_saves_the_supplied_file_with_its_problems(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace, job="generate")
    _with_version(workspace)

    response = client.post(
        f"/api/design-runs/{run.id}/print-file",
        files={"image": ("print.png", key_design(), "image/png")},
    )

    assert response.status_code == 201
    supplied = workspace.order_dir(RECEIPT) / "print" / "supplied.png"
    assert response.json()["path"] == str(supplied)
    assert supplied.read_bytes() == key_design()
    assert json.loads((supplied.parent / "supplied.json").read_bytes()) == {"version": "v1"}
    assert response.json()["problems"] == [
        "The print file has no transparent background: supply a PNG with the artwork cut out."
    ]


def test_photo_crop_saves_the_crop_and_the_sentence_for_the_run_to_end_on(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace)

    response = client.post(
        f"/api/design-runs/{run.id}/photo-crop",
        files={"image": ("crop.png", key_design(), "image/png")},
        data={"problem": "Her face is in shadow; a photo in daylight would help."},
    )

    assert response.status_code == 201
    crop = workspace.order_dir(RECEIPT) / "photo" / "crop.png"
    assert response.json()["crop"] == str(crop)
    assert crop.read_bytes() == key_design()
    saved = load_run(workspace, run.id)
    assert saved.photo_problem == "Her face is in shadow; a photo in daylight would help."


def test_no_write_but_a_run_s_first_version_changes_status(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace, job="generate")
    save_run(workspace, run.model_copy(update={"versions": ["v0"]}))
    store = OrderStore(workspace)
    check = order_run(
        store.workspace, RECEIPT, job="photo-check", notes="", at=NOW, state="running"
    )
    before = (
        store.require_custom(RECEIPT).status,
        [e for e in store.events(RECEIPT) if e.kind == "status"],
    )
    image = {"image": ("design.png", key_design(), "image/png")}
    base = f"/api/design-runs/{run.id}"

    answers = [
        client.get(f"{base}/context"),
        client.post(f"{base}/check", files=image),
        _add(client, run.id, key_design()),
        client.post(f"{base}/log", json={"text": "Done"}),
        client.post(f"{base}/print-file", files=image),
        client.post(
            f"/api/design-runs/{check.id}/photo-crop", files=image, data={"problem": "Too dark"}
        ),
    ]

    assert [a.status_code for a in answers] == [200, 200, 201, 201, 201, 201]
    after = (
        store.require_custom(RECEIPT).status,
        [e for e in store.events(RECEIPT) if e.kind == "status"],
    )
    assert after == before


def test_each_version_and_log_line_is_a_step_on_the_order_s_timeline(
    workspace: Workspace, client: TestClient
) -> None:
    """The order page's SSE stream carries the order's events, so a run's progress shows
    while it works (interactions, *Design editor*: "Design agent working" and the step)."""
    run = _run(workspace, job="generate")

    assert _add(client, run.id, key_design()).status_code == 201
    assert (
        client.post(
            f"/api/design-runs/{run.id}/log", json={"text": "Regenerating for stray text"}
        ).status_code
        == 201
    )

    steps = [e.payload for e in OrderStore(workspace).events(RECEIPT) if "step" in e.payload]
    assert steps == [
        {"run": run.id, "step": f"Saved version v1 with {MODEL}.", "version": "v1"},
        {"run": run.id, "step": "Regenerating for stray text"},
    ]


def test_a_run_s_first_version_moves_the_order_to_proof_ready(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace, job="generate")

    assert _add(client, run.id, key_design()).status_code == 201

    order = OrderStore(workspace).require_custom(RECEIPT)
    assert (order.status, order.current_version) == ("awaiting_review", "v1")
    assert load_run(workspace, run.id).state == "running", "the run carries on"


def test_finish_ends_the_turn_and_moves_the_order_on(
    workspace: Workspace, client: TestClient
) -> None:
    run = _run(workspace)
    base = f"/api/design-runs/{run.id}"
    client.post(f"{base}/photo-crop", data={"problem": "Too dark."})

    response = client.post(f"{base}/finish", json={"summary": "Too dark to use.", "spend": 0})

    assert response.status_code == 204
    assert OrderStore(workspace).require_custom(RECEIPT).status == "needs_photo"
    ended = load_run(workspace, run.id)
    assert (ended.state, ended.summary) == ("finished", "Too dark to use.")
    again = client.post(f"{base}/finish", json={"summary": "Again."})
    assert again.status_code == 409


def test_finish_asking_waits_on_the_seller(workspace: Workspace, client: TestClient) -> None:
    run = _run(workspace)

    response = client.post(
        f"/api/design-runs/{run.id}/finish", json={"asking": "Which dog is Maple?"}
    )

    assert response.status_code == 204
    asked = load_run(workspace, run.id)
    assert (asked.state, asked.summary) == ("asking", "Which dog is Maple?")


def test_session_opens_a_seller_session_and_answers_its_run(
    workspace: Workspace, client: TestClient
) -> None:
    response = client.post("/api/design-runs/sessions", json={"owner": str(RECEIPT)})

    assert response.status_code == 201
    run = response.json()["run"]
    record = load_run(workspace, run)
    assert (record.job, record.state) == ("session", "interactive")
    assert client.post("/api/design-runs/sessions", json={"owner": str(RECEIPT)}).json() == {
        "run": run
    }
    assert client.post("/api/design-runs/sessions", json={"owner": "999"}).status_code == 404


def test_context_carries_the_buyers_messages_checkout_note_first(
    workspace: Workspace, client: TestClient
) -> None:
    later = datetime(2026, 12, 2, 13, 0, tzinfo=UTC)
    ConversationStore(workspace).append(
        RECEIPT,
        Message(message_id="1", sender="buyer", text="Any news?", at=later, recorded_at=later),
        Message(message_id="s1", sender="seller", text="Soon!", at=later, recorded_at=later),
        Message(
            message_id=CHECKOUT_NOTE,
            sender="buyer",
            text="Keep the glasses",
            at_checkout=True,
            at=NOW,
            recorded_at=later,
        ),
    )
    run = _run(workspace)

    said = client.get(f"/api/design-runs/{run.id}/context").json()["buyer_messages"]

    assert [(m["id"], m["text"], m["at_checkout"]) for m in said] == [
        (CHECKOUT_NOTE, "Keep the glasses", True),
        ("1", "Any news?", False),
    ]


def _needs_photo(workspace: Workspace) -> None:
    store = OrderStore(workspace)
    request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    transitions.photo_checked(store, RECEIPT, problem="The glasses hide the eyes.", at=NOW)


def test_a_seller_session_generates_anyway_past_a_failed_photo_check(
    workspace: Workspace, client: TestClient
) -> None:
    _needs_photo(workspace)
    session = open_session(workspace, str(RECEIPT))

    queued = client.post(
        f"/api/design-runs/{session.id}/generate", json={"notes": "The buyer wants the glasses."}
    )

    assert queued.status_code == 201, queued.text
    run = load_run(workspace, queued.json()["run"])
    assert (run.job, run.state, run.notes) == ("generate", "queued", "The buyer wants the glasses.")
    assert OrderStore(workspace).require_custom(RECEIPT).status == "generating"


def test_a_seller_session_saves_the_crop_of_an_order_that_needs_a_photo(
    workspace: Workspace, client: TestClient
) -> None:
    """The seller overrules the photo check: the session's crop accepts the photo and the
    design starts, as a passing check would have started it."""
    _needs_photo(workspace)
    session = open_session(workspace, str(RECEIPT))

    saved = client.post(
        f"/api/design-runs/{session.id}/photo-crop",
        files={"image": ("crop.png", key_design(), "image/png")},
    )

    assert saved.status_code == 201, saved.text
    assert (workspace.order_dir(RECEIPT) / "photo" / "crop.png").read_bytes() == key_design()
    assert OrderStore(workspace).require_custom(RECEIPT).status == "generating"
    queued = [r for r in order_runs(workspace, RECEIPT) if r.job == "generate"]
    assert [r.state for r in queued] == ["queued"]


def test_a_seller_session_rewrites_the_photo_request(
    workspace: Workspace, client: TestClient
) -> None:
    _needs_photo(workspace)
    session = open_session(workspace, str(RECEIPT))

    client.post(
        f"/api/design-runs/{session.id}/photo-crop", data={"problem": "Please send a side view."}
    )

    order = OrderStore(workspace).require_custom(RECEIPT)
    assert (order.status, order.photo_problem) == ("needs_photo", "Please send a side view.")


def test_a_seller_session_saves_no_photo_check_once_the_photo_is_settled(
    workspace: Workspace, client: TestClient
) -> None:
    _run(workspace, job="generate")
    session = open_session(workspace, str(RECEIPT))

    refused = client.post(
        f"/api/design-runs/{session.id}/photo-crop",
        files={"image": ("crop.png", key_design(), "image/png")},
    )

    assert refused.status_code == 409
    assert "not waiting for a photo" in refused.json()["detail"]


class _Refusal(NamedTuple):
    job: Any
    state: RunState
    route: str
    """After ``/api/design-runs/{run}``; ``{run}`` alone names an unknown run."""
    json: dict[str, Any] | None = None
    form: dict[str, str] | None = None
    image: bool = False
    status: int = 409
    detail: str | None = None


_IMAGE = {"model": MODEL, "verdict": "Likeness ok"}
_REFUSALS: list[Any] = [
    pytest.param(
        _Refusal(
            "generate",
            "running",
            "/versions",
            form={**_IMAGE, "model": "gpt-image-2"},
            image=True,
            status=422,
            detail="gpt-image-2",
        ),
        id="version-model-not-allowed",
    ),
    pytest.param(
        _Refusal("photo-check", "finished", "/versions", form=_IMAGE, image=True),
        id="version-after-the-run-ended",
    ),
    pytest.param(
        _Refusal("photo-check", "finished", "/log", json={"text": "x"}), id="log-after-it-ended"
    ),
    pytest.param(
        _Refusal("photo-check", "running", "/log", json={"text": "   "}, status=422),
        id="blank-log-line",
    ),
    pytest.param(
        _Refusal("generate", "running", "/photo-crop", form={"problem": "Blurry"}),
        id="photo-crop-off-a-photo-check",
    ),
    pytest.param(
        _Refusal("photo-check", "running", "/finish", json={}, status=422),
        id="finish-without-a-summary",
    ),
    pytest.param(
        _Refusal(
            "photo-check",
            "running",
            "/generate",
            json={"notes": ""},
            detail="only a seller session",
        ),
        id="generate-off-a-seller-session",
    ),
]


def _state(workspace: Workspace, run: str) -> tuple[object, ...]:
    """The run and its order as a refusal must leave them; ``written_at`` notes that the
    agent wrote at all, refused or not."""
    record = load_run(workspace, run).model_dump(exclude={"written_at"})
    return record, OrderStore(workspace).require(RECEIPT)


@pytest.mark.parametrize("case", _REFUSALS)
def test_a_refused_write_answers_its_status_and_changes_nothing(
    workspace: Workspace, client: TestClient, case: _Refusal
) -> None:
    run = _run(workspace, job=case.job, state=case.state)
    before = _state(workspace, run.id)

    files = {"image": ("design.png", key_design(), "image/png")} if case.image else None
    response = client.post(
        f"/api/design-runs/{run.id}{case.route}", json=case.json, data=case.form, files=files
    )

    assert response.status_code == case.status, response.text
    if case.detail is not None:
        assert case.detail in response.json()["detail"]
    assert _state(workspace, run.id) == before


@pytest.mark.parametrize("run", ["4270811257-9", "not-a-run"])
def test_an_unknown_run_is_not_found(client: TestClient, run: str) -> None:
    assert client.get(f"/api/design-runs/{run}/context").status_code == 404
