"""``etsy-listings design …``: the design agent's thin HTTP client to the running server
(technical design, *What the agent can call*; ADR-0065, P7). Driven through the real API
in a ``TestClient``, and through a recording transport for the request shapes."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from etsy_listings.cli import design
from etsy_listings.cli.app import app
from etsy_listings.core.application.orders.design_runs import request_run
from etsy_listings.core.conversations import ConversationStore, Message
from etsy_listings.core.follow_ups import FollowUp, SentOrSkipped
from etsy_listings.core.follow_ups.model import ReplyTurn
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, Version, transitions
from etsy_listings.core.orders.runs import load_run, new_run, save_run
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients
from tests.support.follow_ups import FollowUps
from tests.support.t3 import key_design

RECEIPT = 4270811257
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
MODEL = "nano-banana-2.1"
runner = CliRunner()


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    edit_listing(workspace_root, kind="custom", custom={"proofs": [{"model": MODEL}]})
    workspace = Workspace.discover(root_override=workspace_root)
    order = CustomPart(receipt=RECEIPT, listing=LISTING, variant=Variant(colour="Black", size="L"))
    transitions.intake(OrderStore(workspace), order, at=NOW)
    return workspace


@pytest.fixture
def run(workspace: Workspace, monkeypatch: pytest.MonkeyPatch) -> str:
    """A running photo check, with the CLI talking to this workspace's server."""
    record = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    save_run(workspace, record.model_copy(update={"state": "running"}))
    server = create_app(workspace, clients=FakeClients().factories())
    monkeypatch.setattr(design, "connect", lambda _url: TestClient(server))
    return record.id


@pytest.fixture
def design_run(workspace: Workspace, run: str) -> str:
    """A running generate run, after the photo check passed."""
    store = OrderStore(workspace)
    save_run(
        store.workspace, load_run(store.workspace, run).model_copy(update={"state": "finished"})
    )
    transitions.photo_checked(store, RECEIPT, problem=None, at=NOW)
    record = new_run(store.workspace, RECEIPT, job="generate", notes="", at=NOW, state="running")
    return record.id


@pytest.fixture
def image(tmp_path: Path) -> Path:
    path = tmp_path / "design.png"
    path.write_bytes(key_design())
    return path


def _design(*args: str | Path) -> Any:
    return runner.invoke(app, ["design", *map(str, args)])


def test_context_prints_the_run_as_json(run: str) -> None:
    result = _design("context", run)

    assert result.exit_code == 0, result.output
    body = json.loads(result.stdout)
    assert (body["run"]["id"], body["allowed_models"]) == (run, [MODEL])


def test_add_version_uploads_the_image_with_what_the_agent_says(
    workspace: Workspace, design_run: str, image: Path
) -> None:
    result = _design(
        "add-version",
        design_run,
        image,
        "--model",
        MODEL,
        "--verdict",
        "Likeness ok",
        "--warning",
        "Ears",
    )

    assert result.exit_code == 0, result.output
    [version] = OrderStore(workspace).require_custom(RECEIPT).versions
    assert (version.model, version.verdict, version.warning) == (MODEL, "Likeness ok", "Ears")
    assert json.loads(result.stdout)["id"] == "v1"


def test_a_refusal_prints_the_server_s_reason_and_exits_1(design_run: str, image: Path) -> None:
    result = _design("add-version", design_run, image, "--model", "gpt-image-2", "--verdict", "ok")

    assert result.exit_code == 1
    assert "gpt-image-2 isn't a model this listing allows" in result.stderr


def test_check_log_print_file_and_photo_crop_reach_their_endpoints(
    workspace: Workspace, run: str, image: Path
) -> None:
    assert json.loads(_design("check", run, image).stdout) == {"problems": []}
    assert _design("log", run, "Cropped to her head.").exit_code == 0
    assert _design("photo-crop", run, image, "--problem", "Too dark").exit_code == 0

    saved = load_run(workspace, run)
    assert ([line.text for line in saved.log], saved.photo_problem) == (
        ["Cropped to her head."],
        "Too dark",
    )
    assert (workspace.order_dir(RECEIPT) / "photo" / "crop.png").exists()


def test_print_file_reaches_its_endpoint(
    workspace: Workspace, design_run: str, image: Path
) -> None:
    version = Version(id="v1", model=MODEL, made_at=NOW)
    OrderStore(workspace).update_custom(
        RECEIPT, lambda o: o.model_copy(update={"versions": [version]})
    )

    assert _design("print-file", design_run, image).exit_code == 0
    assert (workspace.order_dir(RECEIPT) / "print" / "supplied.png").exists()


def test_a_missing_image_is_refused_before_any_request(run: str, tmp_path: Path) -> None:
    result = _design("check", run, tmp_path / "nowhere.png")

    assert result.exit_code == 1
    assert "nowhere.png" in result.stderr


class _Recorder:
    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        return httpx.Response(201, json={})


@pytest.fixture
def recorder(monkeypatch: pytest.MonkeyPatch) -> _Recorder:
    recorder = _Recorder()
    transport = httpx.MockTransport(recorder)
    monkeypatch.setattr(
        design, "connect", lambda url: httpx.Client(base_url=url, transport=transport)
    )
    monkeypatch.delenv(design.SERVER_ENV_VAR, raising=False)
    return recorder


def test_the_server_is_localhost_8000_unless_the_environment_names_another(
    recorder: _Recorder, monkeypatch: pytest.MonkeyPatch
) -> None:
    _design("log", "1-1", "hello")
    monkeypatch.setenv(design.SERVER_ENV_VAR, "http://shop-pc:8123")
    _design("log", "1-1", "hello")

    assert [str(r.url) for r in recorder.requests] == [
        "http://localhost:8000/api/design-runs/1-1/log",
        "http://shop-pc:8123/api/design-runs/1-1/log",
    ]
    assert json.loads(recorder.requests[0].content) == {"text": "hello"}


def test_photo_crop_without_an_image_sends_only_the_problem(recorder: _Recorder) -> None:
    _design("photo-crop", "1-1", "--problem", "Two dogs")

    [request] = recorder.requests
    assert (request.url.path, request.content) == (
        "/api/design-runs/1-1/photo-crop",
        b"problem=Two+dogs",
    )


def test_an_unreachable_server_says_how_to_start_it(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    transport = httpx.MockTransport(refuse)
    monkeypatch.setattr(
        design, "connect", lambda url: httpx.Client(base_url=url, transport=transport)
    )

    result = _design("context", "1-1")

    assert result.exit_code == 1
    assert "etsy-listings ui" in result.stderr


def test_add_version_names_a_samples_proofs_sample(recorder: _Recorder, image: Path) -> None:
    run = "samples-western-pet-tee-1"
    result = _design(
        "add-version", run, image, "--model", MODEL, "--verdict", "ok", "--sample", "s2"
    )

    assert result.exit_code == 0, result.output
    [request] = recorder.requests
    assert request.url.path == f"/api/design-runs/{run}/versions"
    assert b'name="sample"\r\n\r\ns2\r\n' in request.content


def test_finish_ends_the_turn_and_prints_nothing(workspace: Workspace, run: str) -> None:
    assert _design("photo-crop", run, "--problem", "Too dark.").exit_code == 0

    result = _design("finish", run, "--summary", "Too dark to use.")

    assert result.exit_code == 0, result.output
    assert result.stdout.strip() == ""
    assert load_run(workspace, run).state == "finished"
    assert OrderStore(workspace).require_custom(RECEIPT).status == "needs_photo"


def test_finish_says_why_the_server_refused(run: str) -> None:
    result = _design("finish", run)

    assert result.exit_code == 1
    assert "summary" in result.stderr


def test_session_prints_the_seller_session_s_run(workspace: Workspace, run: str) -> None:
    result = _design("session", str(RECEIPT))

    assert result.exit_code == 0, result.output
    opened = json.loads(result.stdout)["run"]
    assert load_run(workspace, opened).job == "session"


def test_reading_records_a_check_in_replys_reading(workspace: Workspace, run: str) -> None:
    """A reading turn ends with it, in the vocabulary of the reply's turn; ``reply-reading`` is
    its old name for one release. ``run`` only points the CLI at this server."""
    store = FollowUps(workspace)
    store.save(
        FollowUp(
            receipt=RECEIPT,
            ordered_at=NOW,
            buyer_first_name="Sam",
            messages={"delivered": SentOrSkipped(sent_at=NOW)},
            replies=[ReplyTurn(message_id="m1")],
        )
    )
    said = Message(message_id="m1", sender="buyer", text="Love it", at=NOW, recorded_at=NOW)
    ConversationStore(workspace).append(RECEIPT, said)

    wrong = _design("reading", RECEIPT, "m1", "approval")
    result = _design("reading", RECEIPT, "m1", "happy", "--note", "loves it")
    again = _design("reply-reading", RECEIPT, "--message", "m1", "--reading", "unhappy")

    assert wrong.exit_code == 1
    assert "happy, unhappy, question, unclear" in wrong.output
    assert result.exit_code == 0, result.output
    assert json.loads(result.output) == {"vocabulary": "follow_up", "value": "happy"}
    assert again.exit_code == 1
    assert "already read" in again.output


def test_reply_reading_is_marked_deprecated_in_help() -> None:
    listed = _design("--help")
    help_ = _design("reply-reading", "--help")

    assert "reply-reading" in listed.output
    assert "deprecated" in listed.output.lower()
    assert "use design reading" in " ".join(help_.output.split()).lower()
