"""A seller session takes what the order's state waits for, through the same rules as the order
page: picking the proof, an edit run (and *Make it anyway*), *Not right?* on a buyer message,
and a print file for an approved order blocked on its own."""

from __future__ import annotations

import io
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from etsy_listings.core.application.orders import buyer_replies
from etsy_listings.core.application.orders.agent_api import open_session
from etsy_listings.core.application.orders.buyer_replies import CapturedMessage
from etsy_listings.core.application.orders.design_runs import QueuedReplyRuns, request_run
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.orders import Order, OrderStore, Variant, Version, transitions
from etsy_listings.core.orders.runs import order_runs
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients
from tests.support.print_files import approved_order
from tests.support.print_files import key_design as print_key_design
from tests.support.t3 import key_design

RECEIPT = 4270811257
MODEL = "nano-banana-2.1"
SETTINGS = CustomDesignsSettings()
PHOTO = {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"}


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


def _now() -> datetime:
    return datetime.now(UTC)


def _awaiting_review(store: OrderStore) -> None:
    order = Order(
        receipt=RECEIPT,
        listing=LISTING,
        ordered_at=_now(),
        variant=Variant(colour="Black", size="L"),
        answers={"photo": "photo/1.jpg"},
    )
    transitions.intake(store, order, at=_now())
    request_run(store.workspace, RECEIPT, job="photo-check", at=_now())
    transitions.photo_checked(store, RECEIPT, problem=None, at=_now())
    versions = [Version(id=f"v{n}", model=MODEL, made_at=_now()) for n in (1, 2)]
    store.update(RECEIPT, lambda o: o.model_copy(update={"versions": versions}))
    transitions.run_finished(store, RECEIPT, at=_now(), current="v1")


def _proof_sent(store: OrderStore) -> None:
    _awaiting_review(store)
    transitions.proof_sent(store, RECEIPT, at=_now(), settings=SETTINGS)


def _session(workspace: Workspace) -> str:
    return open_session(workspace, str(RECEIPT)).id


def test_a_session_picks_the_proof_version(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _awaiting_review(store)

    picked = client.post(f"/api/design-runs/{_session(workspace)}/pick", json={"version": "v2"})

    assert picked.status_code == 200, picked.text
    assert picked.json() == {"status": "proof_ready", "current_version": "v2"}


def test_a_session_picks_only_while_a_proof_is_being_chosen(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _proof_sent(store)

    refused = client.post(f"/api/design-runs/{_session(workspace)}/pick", json={"version": "v2"})

    assert refused.status_code == 409


def test_a_session_queues_an_edit_run_on_the_current_version(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _awaiting_review(store)

    queued = client.post(
        f"/api/design-runs/{_session(workspace)}/edit", json={"notes": "Make the collar red."}
    )

    assert queued.status_code == 201, queued.text
    [edit] = [r for r in order_runs(workspace, RECEIPT) if r.job == "edit"]
    assert (edit.id, edit.state, edit.notes) == (
        queued.json()["run"],
        "queued",
        "Make the collar red.",
    )
    assert store.require(RECEIPT).status == "generating"


def test_a_session_makes_an_extra_revision_anyway(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _proof_sent(store)
    store.update(RECEIPT, lambda o: o.model_copy(update={"revisions_used": 99}))
    transitions.reply_classified(
        store, RECEIPT, classification="changes", at=_now(), settings=SETTINGS
    )
    assert store.require(RECEIPT).status == "extra_revision_requested"

    queued = client.post(f"/api/design-runs/{_session(workspace)}/edit", json={"notes": ""})

    assert queued.status_code == 201, queued.text
    assert store.require(RECEIPT).status == "generating"
    [edit] = [r for r in order_runs(workspace, RECEIPT) if r.job == "edit"]
    assert (edit.id, edit.state) == (queued.json()["run"], "queued")


def test_a_session_reads_a_buyer_message_again(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    _proof_sent(store)
    said = CapturedMessage(id="1302", sender="buyer", text="Love it!")
    buyer_replies.capture(workspace, RECEIPT, [said], QueuedReplyRuns(workspace), at=_now())
    [message] = [e for e in store.events(RECEIPT) if e.kind == "buyer_message"]

    read = client.post(
        f"/api/design-runs/{_session(workspace)}/reclassify",
        json={"message": message.id, "classification": "approval"},
    )

    assert read.status_code == 200, read.text
    assert store.require(RECEIPT).status == "approved"


def _print_png() -> bytes:
    art = Image.new("RGBA", (4500, 5400), (0, 0, 0, 0))
    ImageDraw.Draw(art).ellipse((400, 400, 4000, 5000), fill=(30, 90, 160, 255))
    buffer = io.BytesIO()
    art.save(buffer, "PNG")
    return buffer.getvalue()


def test_a_session_fixes_the_print_file_of_an_approved_order_blocked_on_it(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    approved_order(store, RECEIPT, print_key_design())
    transitions.blocked(
        store,
        RECEIPT,
        cause="print_file",
        detail="The print file failed its checks: 3.1% of it is semi-transparent.",
        problems=["3.1% of it is semi-transparent."],
        at=_now(),
    )
    run = _session(workspace)

    added = client.post(
        f"/api/design-runs/{run}/versions",
        data={"model": MODEL, "verdict": "x"},
        files={"image": ("v.png", key_design(), "image/png")},
    )
    supplied = client.post(
        f"/api/design-runs/{run}/print-file",
        files={"image": ("print.png", _print_png(), "image/png")},
    )

    assert added.status_code == 409
    assert supplied.status_code == 201, supplied.text
    assert store.require(RECEIPT).status == "finishing"


def test_no_session_opens_on_an_approved_order_with_nothing_to_fix(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    approved_order(store, RECEIPT, print_key_design())

    refused = client.post("/api/design-runs/sessions", json={"owner": str(RECEIPT)})

    assert refused.status_code == 409


def test_a_design_the_seller_has_made_on_the_photo_overrides_the_photo_check(
    workspace: Workspace, store: OrderStore, client: TestClient
) -> None:
    order = Order(
        receipt=RECEIPT,
        listing=LISTING,
        ordered_at=_now(),
        variant=Variant(colour="Black", size="L"),
        answers={"photo": "photo/1.jpg"},
    )
    transitions.intake(store, order, at=_now())
    request_run(workspace, RECEIPT, job="photo-check", at=_now())
    transitions.photo_checked(store, RECEIPT, problem="The glasses hide the eyes.", at=_now())

    added = client.post(
        f"/api/design-runs/{_session(workspace)}/versions",
        data={"model": MODEL, "verdict": "Kept the glasses"},
        files={"image": ("v1.png", key_design(), "image/png")},
    )

    assert added.status_code == 201, added.text
    order = store.require(RECEIPT)
    assert (order.status, order.current_version, order.photo_problem) == (
        "awaiting_review",
        "v1",
        None,
    )
