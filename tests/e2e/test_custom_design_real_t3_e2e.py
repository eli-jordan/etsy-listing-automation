"""A custom order's design steps through real T3 Code, on the machine that runs the app:
the photo check, the design and the buyer's approval as real agent runs of the real
custom-order-design skill, calling the real ``etsy-listings design`` CLI against the app
served on a free port, then the print file through the real Real-ESRGAN upscaler.

Opt-in with ``E2E_REAL_T3=1``; never on CI, which has neither T3 Code nor a Vulkan GPU.
Kie is a local fake (``KIE_BASE_URL``), Etsy and Printify are fakes, and providers are Kie
only, so nothing is spent. The T3 project is created for the run, rooted at a throwaway
workspace, and removed with its threads afterwards. The real-shop half of the journey is
``test_custom_deploy_e2e.py``.

    E2E_REAL_T3=1 env -u ETSY_LISTINGS_ROOT uv run pytest -m e2e -s \\
        tests/e2e/test_custom_design_real_t3_e2e.py"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.ai.host import LocalCliHost
from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.models import ProductionPartner, ReturnPolicy, ShippingProfile
from etsy_listings.core.clients.printify.fakes import FakePrintifyClient, FakePrintifyOrderClient
from etsy_listings.core.clients.printify.models import Shop
from etsy_listings.core.imaging.realesrgan import REALESRGAN_BINARY_ENV_VAR, RealEsrganBinaries
from etsy_listings.core.orders.runs import order_runs
from etsy_listings.core.workspace.workspace import Workspace

from tests.conftest import FIXTURE_WORKSPACE
from tests.support.builders import (
    set_etsy_listing_defaults,
    set_etsy_shop_id,
    set_shop_id,
    write_design,
)
from tests.support.clients import FakeClients
from tests.support.custom_journey import (
    CustomOrderApp,
    EditorListing,
    assert_print_file,
    extension_folder,
)
from tests.support.kie_server import KieRecord, fake_kie
from tests.support.pipeline import FULL_PRINT_AREA, SIZES, a_catalog
from tests.support.server import serve

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(os.environ.get("E2E_REAL_T3") != "1", reason="E2E_REAL_T3=1 opts in"),
]

REPO = Path(__file__).resolve().parents[2]
T3_BIN = Path.home() / ".t3" / "bin"
T3_CMD = T3_BIN / "t3.cmd"
PROVIDER, MODEL = "claudeAgent", "claude-sonnet-5-5"
LISTING = "real-t3-pet-portrait"
RECEIPT = 9_100_000_001
ETSY_SHOP_ID, PRINTIFY_SHOP_ID = 67961328, 28877318
PHOTO = REPO / "src/ui/design/assets/custom-orders/pet-french-bulldog.jpg"
"""A design-board photo (Wikimedia), so the photo check has a real dog to crop."""
UPSCALER_HOME = Path(tempfile.gettempdir()) / "etsy-listings-e2e-realesrgan"
"""The pinned upscaler, downloaded once outside the seller's ``~/.etsy-listings``."""
ART = (32, 32, 32)
"""``key_design``'s artwork colour, which the fake Kie answers every task with."""
STEP_MINUTES = 25
POLL_SECONDS = 10
MONSTER_DIGITAL = ProductionPartner(
    production_partner_id=5785693, partner_name="Monster Digital", location="Miami Gardens, FL"
)
EDITOR = EditorListing(
    name=LISTING,
    title="Custom Pet Portrait Western Tee",
    prices=dict.fromkeys(SIZES, "349 NOK"),
    colours=["black", "ivory"],
    tags=["custom pet shirt"],
)
PROJECT_NOTE = """# Automated test workspace

An automated test created this T3 project and removes it afterwards. The etsy-listings
repo, REPO for the custom-order-design skill's helper, is `{repo}`. Generations go to a
fake Kie server through `KIE_BASE_URL`; never use Kittl tools here.
"""


def _t3(*args: str) -> str:
    done = subprocess.run(
        [str(T3_CMD), *args], capture_output=True, text=True, timeout=120, check=False
    )
    assert done.returncode == 0, done.stderr or done.stdout
    return done.stdout


def _project_settings(root: Path, server: str, kie: str) -> None:
    """What the T3 project's agents run with (``.claude/settings.json`` env, which T3's
    Claude sessions read): the test's server and fake Kie, a fake key, this workspace, and
    the repo's ``etsy-listings`` on PATH, which no T3 session on this machine has."""
    scripts = REPO / ".venv" / "Scripts"
    env = {
        "ETSY_LISTINGS_SERVER": server,
        "ETSY_LISTINGS_ROOT": str(root),
        "KIE_BASE_URL": kie,
        "KIE_API_KEY": "fake-e2e-key",
        "ETSY_API_WORKSPACE": str(root),
        "PATH": os.pathsep.join([str(scripts), os.environ["PATH"]]),
    }
    (root / ".claude").mkdir(exist_ok=True)
    (root / ".claude" / "settings.json").write_bytes(json.dumps({"env": env}, indent=1).encode())
    link = root / ".claude" / "skills"
    subprocess.run(
        ["cmd", "/c", "mklink", "/J", str(link), str(REPO / ".claude" / "skills")],
        capture_output=True,
        check=True,
    )
    (root / "CLAUDE.md").write_bytes(PROJECT_NOTE.format(repo=REPO).encode())


def _workspace(root: Path, project: str) -> Workspace:
    set_shop_id(root, PRINTIFY_SHOP_ID)
    set_etsy_shop_id(root, ETSY_SHOP_ID)
    set_etsy_listing_defaults(
        root, shipping_profile="US tees", who_made="someone_else", production_partner="Printify"
    )
    write_design(root, (4050, 4860), name="western-sample")
    runs = {
        "t3_project": project,
        "provider": PROVIDER,
        "model": MODEL,
        "max_concurrent": 1,
        "timeout_minutes": 20,
    }
    settings = {"custom_designs": {"design_runs": runs, "providers": ["kie"]}}
    (root / "settings.yaml").write_bytes(yaml.safe_dump(settings).encode())
    return Workspace.discover(root_override=root)


def _clients() -> FakeClients:
    etsy = FakeEtsyListingClient(
        shipping_profiles=[ShippingProfile(shipping_profile_id=1, title="US tees")],
        policies=[
            ReturnPolicy(
                return_policy_id=99,
                accepts_returns=True,
                accepts_exchanges=True,
                return_deadline=30,
            )
        ],
        production_partners=[MONSTER_DIGITAL],
    )
    printify = FakePrintifyClient([Shop(id=PRINTIFY_SHOP_ID, title="My new store")])
    return FakeClients(
        etsy_listing=etsy,
        printify=printify,
        printify_orders=FakePrintifyOrderClient(products=printify),
        catalog=a_catalog(FULL_PRINT_AREA),
        cli_host=LocalCliHost(),
    )


@dataclass
class RealT3:
    app: CustomOrderApp
    kie: KieRecord
    timings: dict[str, float]


@pytest.fixture
def real_t3(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[RealT3]:
    assert "ETSY_LISTINGS_ROOT" not in os.environ, "unset it: it names the live workspace"
    assert T3_CMD.is_file(), f"no T3 Code launcher at {T3_CMD}"
    monkeypatch.setenv("PATH", os.pathsep.join([str(T3_BIN), os.environ["PATH"]]))
    # The served app's backup, Marigold and extension state live in ~/.etsy-listings, which
    # is the seller's: this run gets a home of its own.
    monkeypatch.setenv("USERPROFILE", str(tmp_path / "home"))
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    upscaler = RealEsrganBinaries(home=UPSCALER_HOME).ensure()
    monkeypatch.setenv(REALESRGAN_BINARY_ENV_VAR, str(upscaler))
    root = tmp_path / "workspace"
    shutil.copytree(FIXTURE_WORKSPACE, root)
    clients = _clients()
    with fake_kie() as (kie_url, record):
        added = _t3(
            "project", "add", str(root), "--title", "etsy-listings e2e real-T3 (safe to delete)"
        )
        project = re.search(r"Added project (\S+)", added)
        assert project is not None, added
        try:
            workspace = _workspace(root, project.group(1))
            etsy = clients.etsy_listing
            assert isinstance(etsy, FakeEtsyListingClient)
            app = CustomOrderApp(
                workspace, clients, etsy, receipt=RECEIPT, extension_dir=extension_folder(tmp_path)
            )
            with serve(app.app, name="real-T3 app") as server:
                _project_settings(root, server, kie_url)
                yield RealT3(app, record, {})
        finally:
            _t3("project", "remove", project.group(1), "--force")


def _wait_for(app: CustomOrderApp, wanted: set[str], step: str, timings: dict[str, float]) -> str:
    """The served app's own timed jobs move the order; this only watches."""
    began = time.monotonic()
    deadline = began + STEP_MINUTES * 60
    status = ""
    while time.monotonic() < deadline:
        status = app.store.require(app.receipt).status
        if status in wanted:
            timings[step] = time.monotonic() - began
            return status
        if status in {"blocked", "needs_photo"}:
            break
        time.sleep(POLL_SECONDS)
    order = app.api.get(f"/api/orders/{app.receipt}").json()
    pytest.fail(f"{step}: the order is {status}, not {sorted(wanted)}: {json.dumps(order)[:3000]}")


def _runs(app: CustomOrderApp) -> list[dict[str, Any]]:
    return [
        record.model_dump(mode="json") for record in order_runs(app.store.workspace, app.receipt)
    ]


def test_real_t3_runs_take_an_order_from_photo_to_print_file(real_t3: RealT3) -> None:
    app, timings = real_t3.app, real_t3.timings
    app.create_listing(EDITOR)
    listing_id = app.deploy_listing(LISTING)
    receipt = app.buy(ETSY_SHOP_ID, listing_id, cell=("Black", "S"), quantity=1)
    for answer in receipt.transactions[0].photo_answers:
        app.clients.uploads[answer.photo_url or ""] = PHOTO.read_bytes()
    assert app.api.post("/api/orders/sync").status_code == 200

    _wait_for(app, {"awaiting_review"}, "photo check and design", timings)
    order = app.store.require(app.receipt)
    assert order.versions, "the generate run added a version"
    assert real_t3.kie.tasks, "the skill's helper called the fake Kie"

    assert app.sent("proof", "1302199000101")["proof"] == 1
    app.reply("1302199155201", "Perfect, thank you! Please print it.")
    _wait_for(app, {"approved", "finishing", "on_hold_in_printify"}, "classify", timings)
    _wait_for(app, {"on_hold_in_printify"}, "print file", timings)

    printed = (app.workspace.order_dir(app.receipt) / "print" / "print.png").read_bytes()
    assert_print_file(printed, ART)
    runs = _runs(app)
    print(json.dumps({"timings_seconds": timings, "runs": runs}, indent=1, default=str))
    assert {r["job"] for r in runs} >= {"photo-check", "generate", "classify"}
    assert all(r["state"] == "finished" and r["thread_id"] for r in runs), runs
    outcomes = [
        e.payload["outcome"] for e in app.store.events(app.receipt) if e.kind == "agent_run"
    ]
    assert outcomes == ["completed"] * len(runs), outcomes
