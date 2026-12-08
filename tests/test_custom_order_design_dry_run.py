"""A generate run done the way the custom-order-design skill says, against a fake order folder:
``etsy-listings design`` through the real API in a ``TestClient``, the skill's helper with Kie
stubbed, and the turn ended with ``design finish``, which moves the order on."""

from __future__ import annotations

import importlib.util
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from etsy_listings.cli import design
from etsy_listings.cli.app import app
from etsy_listings.core.application.orders.design_runs import _queue_run, request_run
from etsy_listings.core.orders import CustomPart, OrderStore, Variant, transitions
from etsy_listings.core.orders.runs import load_run, save_run
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.clients import FakeClients
from tests.support.t3 import key_design

HELPER = Path(__file__).parents[1] / ".claude/skills/custom-order-design/kie_designs.py"
RECEIPT = 4270811257
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)
PROOFS = ["nano-banana-2.1", "gpt-image-2"]
SIZES = {"nano-banana-2-1": (1856, 2304), "gpt-image-2-image-to-image": (1536, 2048)}
runner = CliRunner()


@pytest.fixture(scope="module")
def helper() -> ModuleType:
    spec = importlib.util.spec_from_file_location("kie_designs", HELPER)
    assert spec
    assert spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules["kie_designs"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def kie_calls(helper: ModuleType, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Kie.ai answering each task with a design on magenta at the model's 2K."""
    calls: list[str] = []

    def generate(_urls: list[str], _brief: Path, output: Path, *_args: Any, model: Any) -> None:
        calls.append(model.slug)
        output.write_bytes(key_design(size=SIZES[model.slug]))

    monkeypatch.setattr(helper.kie, "generate", generate)
    monkeypatch.setattr(helper.kie, "upload", lambda path, _key: f"https://kie/{path.name}")
    monkeypatch.setattr(helper.kie, "api_key", lambda: "key")
    return calls


@pytest.fixture
def run(workspace_root: Path, monkeypatch: pytest.MonkeyPatch) -> str:
    """A running generate run on an order with a cropped photo and a name."""
    custom = {
        "brief": "A vintage woodcut badge of the pet, with its name in a ribbon.",
        "proofs": [{"model": model} for model in PROOFS],
    }
    edit_listing(workspace_root, kind="custom", custom=custom)
    workspace = Workspace.discover(root_override=workspace_root)
    order = CustomPart(
        receipt=RECEIPT,
        listing=LISTING,
        ordered_at=NOW,
        variant=Variant(colour="Black", size="L"),
        answers={"name": "REX"},
    )
    transitions.intake(OrderStore(workspace), order, at=NOW)
    crop = workspace.order_dir(RECEIPT) / "photo" / "crop.png"
    crop.parent.mkdir(parents=True, exist_ok=True)
    crop.write_bytes(key_design(size=(600, 600), key="#808080"))
    store = OrderStore(workspace)
    check = request_run(workspace, RECEIPT, job="photo-check", at=NOW)
    save_run(store.workspace, check.model_copy(update={"state": "finished"}))
    transitions.photo_checked(store, RECEIPT, problem=None, at=NOW)
    # What the queue does for an order generating with no run in hand.
    record = _queue_run(store, RECEIPT, job="generate", notes="", at=NOW)
    save_run(store.workspace, record.model_copy(update={"state": "running"}))
    server = create_app(workspace, clients=FakeClients().factories())
    monkeypatch.setattr(design, "connect", lambda _url: TestClient(server))
    return record.id


def design_cli(*args: str | Path) -> Any:
    result = runner.invoke(app, ["design", *map(str, args)])
    assert result.exit_code == 0, result.output
    return json.loads(result.stdout) if result.stdout.strip() else None


def make_proof(helper: ModuleType, run: str, context: dict[str, Any], model: str) -> dict[str, str]:
    folder = Path(context["paths"]["run"])
    out = folder / f"{model}-1.png"
    crop = Path(context["paths"]["photo"]) / "crop.png"
    text = context["order"]["answers"]["name"]
    helper.main(["generate", str(folder), model, str(out), "--look", str(folder / "look.txt"),
                 "--text", text, "--image", str(crop)])  # fmt: skip
    assert design_cli("check", run, out) == {"problems": []}
    verdict = f"Name spelled {text}, key colour clean."
    saved = design_cli("add-version", run, out, "--model", model, "--verdict", verdict)
    return {"id": saved["id"], "model": model, "verdict": verdict}


def test_a_generate_run_ends_with_design_finish(
    helper: ModuleType, kie_calls: list[str], run: str, capsys: pytest.CaptureFixture[str]
) -> None:
    context = design_cli("context", run)
    folder = Path(context["paths"]["run"])
    (folder / "look.txt").write_bytes(context["custom"]["brief"].encode("utf-8"))

    versions = [make_proof(helper, run, context, p["model"]) for p in context["custom"]["proofs"]]
    capsys.readouterr()
    helper.main(["spend", str(folder)])
    spend = json.loads(capsys.readouterr().out)["spend"]
    design_cli("finish", run, "--summary", "Two proofs, both checked.")

    assert kie_calls == ["nano-banana-2-1", "gpt-image-2-image-to-image"]
    assert [v["id"] for v in versions] == ["v1", "v2"]
    assert spend == pytest.approx(0.08)
    workspace = Workspace.discover(root_override=Path(context["paths"]["order"]).parents[1])
    ended = load_run(workspace, run)
    assert (ended.state, ended.summary, ended.spend) == (
        "finished",
        "Two proofs, both checked.",
        pytest.approx(0.08),
    )
    order = OrderStore(workspace).require(RECEIPT)
    assert (order.status, order.current_version) == ("awaiting_review", "v1")
