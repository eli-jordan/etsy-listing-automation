"""One custom order through the whole loop, through fakes only (plan P4, PR 17): Etsy's
receipts and tracking, the scripted ``t3`` design agent, the extension's reports, the
upscaler and Printify's orders. It drives the app's API and its timed jobs, not the
transitions, and asserts every status and timeline event along the way.

The receipt is spike 1's real test order (one photo question with two upload slots, a text
answer, Black / S), the Printify order spike 3's shape, and the shipment a UPS Mail
Innovations parcel as the shop's real orders carry."""

from __future__ import annotations

import io
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.application.custom_design_jobs import custom_design_jobs
from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version, photo_crop
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.clients.etsy.receipts import Receipt, ShipmentRequest
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.imaging.realesrgan import REALESRGAN_BINARY_ENV_VAR
from etsy_listings.core.orders import Event, OrderStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import edit_listing, set_etsy_shop_id, set_shop_id
from tests.support.cli_host import ScriptedCliHost, finished
from tests.support.clients import FakeClients
from tests.support.etsy_cassettes import cassette
from tests.support.listings import applied
from tests.support.pipeline import a_catalog
from tests.support.t3 import T3_PATH, THREAD, DesignAgent, key_design, t3_completed, t3_shown

RECEIPT = 4259189703
"""Spike 1's test order."""
ETSY_LISTING = 4630158848
ETSY_SHOP_ID = 67961328
PRINTIFY_SHOP_ID = 28877318
MODEL = "nano-banana-2.1"
BUILD = "1db59937-20261202200230"
UPS_MI = "92748901234567890123456789"
CHANGES = "Make his collar red instead of blue; change nothing else."
QUESTIONS = [
    {"id": "photo", "type": "photo", "label": "Main photo", "fills": "subject"},
    {"id": "name", "type": "text", "label": "Name to add (optional)", "fills": "name"},
]


@pytest.fixture
def workspace(workspace_root: Path, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Workspace:
    monkeypatch.setenv(REALESRGAN_BINARY_ENV_VAR, str(tmp_path / "realesrgan-ncnn-vulkan"))
    set_shop_id(workspace_root, PRINTIFY_SHOP_ID)
    set_etsy_shop_id(workspace_root, ETSY_SHOP_ID)
    edit_listing(
        workspace_root,
        kind="custom",
        custom={
            "questions": QUESTIONS,
            "proofs": [{"model": MODEL}],
            "proof_mockup": {"template": "flat-lay-01"},
        },
    )
    settings = {"custom_designs": {"design_runs": {"t3_project": "shop-workspace"}}}
    (workspace_root / "settings.yaml").write_bytes(yaml.safe_dump(settings).encode())
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=ETSY_LISTING)
    return workspace


def _jpeg() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (640, 480), (120, 100, 80)).save(buffer, "JPEG")
    return buffer.getvalue()


def _upscale(argv: list[str], **_: object) -> ProcessResult:
    """The upscaler, faked: the version copied to the output, as the binary would write it."""
    source, target = Path(argv[argv.index("-i") + 1]), Path(argv[argv.index("-o") + 1])
    target.write_bytes(source.read_bytes())
    return finished()


class Loop:
    """The app with every vendor faked, and the design agent scripted as the
    custom-order-design skill answers each job."""

    def __init__(self, workspace: Workspace, extension_dir: Path) -> None:
        self.workspace = workspace
        self.store = OrderStore(workspace)
        self.classification = "changes"
        self.clients = FakeClients(catalog=a_catalog())
        receipt = Receipt.model_validate(cassette("receipt-paid.json"))
        self.clients.etsy_receipts.seed_receipt(ETSY_SHOP_ID, receipt)
        photos = receipt.transactions[0].photo_answers
        self.clients.uploads.update({p.photo_url: _jpeg() for p in photos if p.photo_url})
        agent = DesignAgent(
            {
                "photo-check": self._cropped,
                "generate": self._version("Likeness ok"),
                "classify": self._classify,
                "edit": self._version("Collar now red"),
            }
        )
        self.clients.cli_host = ScriptedCliHost(
            installed={"t3": T3_PATH},
            managed={("thread", "start"): agent, (): _upscale},
            runs={("thread", "show"): t3_shown()},
        )
        factories = self.clients.factories()
        app = create_app(
            workspace, clients=factories, timed_jobs=custom_design_jobs, extension_dir=extension_dir
        )
        self.api = TestClient(app, headers={"X-Extension-Version": BUILD})
        self.jobs = {job.name: job for job in custom_design_jobs(workspace, factories)}
        self.runs = DesignRuns(workspace, T3Client(self.clients.cli_host))

    def _cropped(self, run: str) -> ProcessResult:
        photo_crop(self.workspace, run, key_design(), None)
        return t3_completed({"summary": "One dog, sharp."})

    def _version(self, verdict: str) -> Any:
        def save(run: str) -> ProcessResult:
            add_version(self.workspace, run, key_design(), AgentVersion(MODEL, verdict))
            return t3_completed({"summary": f"One version: {verdict.lower()}."})

        return save

    def _classify(self, _run: str) -> ProcessResult:
        output: dict[str, Any] = {"summary": "The buyer read the proof."}
        output["classification"] = self.classification
        if self.classification == "changes":
            output["change_notes"] = CHANGES
        return t3_completed(output)

    def design_runs(self) -> None:
        """The ``design_runs`` job, every minute until nothing is left to start."""
        for _ in range(4):
            self.runs.tick()
            assert self.runs.wait(timeout=10)

    def sent(self, kind: str, message_id: str) -> dict[str, Any]:
        body = {
            "receipt": RECEIPT,
            "message_id": message_id,
            "kind": kind,
            "text": "Hi! Here's your design.",
            "at": datetime.now(UTC).isoformat(),
        }
        answer = self.api.post("/api/extension/sent", json=body)
        assert answer.status_code == 200, answer.text
        return answer.json()

    def reply(self, message_id: str, text: str) -> None:
        message = {"id": message_id, "sender": "buyer", "text": text}
        answer = self.api.post(
            "/api/extension/messages", json={"receipt": RECEIPT, "messages": [message]}
        )
        assert answer.status_code == 200, answer.text

    def shown(self) -> tuple[str, str]:
        page = self.api.get(f"/api/orders/{RECEIPT}").json()
        return page["order"]["status"], page["presentation"]["label"]


@pytest.fixture
def loop(workspace: Workspace, tmp_path: Path) -> Loop:
    folder = tmp_path / "browser-extension" / "chrome"
    folder.mkdir(parents=True)
    manifest = {"manifest_version": 3, "version": "0.0.1", "version_name": BUILD}
    (folder / "manifest.json").write_bytes(json.dumps(manifest).encode())
    return Loop(workspace, folder)


def _statuses(events: list[Event]) -> list[tuple[Any, ...]]:
    return [
        (e.payload["from"], e.payload["to"], e.payload["trigger"])
        for e in events
        if e.kind == "status"
    ]


def _timeline(events: list[Event]) -> list[tuple[Any, ...]]:
    """Every event but the status changes, by what it says."""
    said = {
        "order": lambda p: p["title"],
        "buyer_message": lambda p: p.get("message_id") or p.get("classification"),
        "seller_message": lambda p: p["message"],
        "agent_run": lambda p: (p["job"], p["outcome"], p["thread"]),
        "app": lambda p: p.get("note") or p.get("step") or p.get("action"),
        "warning": lambda p: p["title"],
    }
    return [(e.kind, said[e.kind](e.payload)) for e in events if e.kind != "status"]


def test_a_custom_order_goes_from_receipt_to_tracking_on_etsy(loop: Loop) -> None:
    sync = loop.api.post("/api/orders/sync")
    assert sync.status_code == 200, sync.text
    order = loop.store.require(RECEIPT)
    assert (order.listing, order.variant.colour, order.variant.size) == (
        "take-a-hike",
        "Black",
        "S",
    )
    assert order.answers == {"photo": "photo/1.jpg", "name": "Biscuit"}
    assert loop.shown() == ("photo_check", "Generating")

    loop.design_runs()
    assert loop.shown() == ("awaiting_review", "Pick a proof")
    first = loop.store.require(RECEIPT).current_version

    assert loop.sent("proof", "13021990001")["proof"] == 1
    assert loop.shown() == ("proof_sent", "Proof sent")

    loop.reply("13021991552", CHANGES)
    loop.design_runs()
    assert loop.shown() == ("awaiting_review", "Review revision")
    revised = loop.store.require(RECEIPT).current_version
    assert revised not in {None, first}

    assert loop.sent("revised-proof", "13021990002")["proof"] == 2
    loop.classification = "approval"
    loop.reply("13021991553", "Perfect, thank you!")
    loop.design_runs()
    order = loop.store.require(RECEIPT)
    assert (order.status, order.current_version, order.revisions_used) == ("approved", revised, 1)

    loop.jobs["print_files"].run()
    order = loop.store.require(RECEIPT)
    assert (order.status, order.printify_order_id) == ("on_hold_in_printify", "fake-order-1")
    [spec] = loop.clients.printify_orders.created
    assert spec.external_id == str(RECEIPT)
    assert (spec.line_items[0].print_provider_id, spec.line_items[0].variant_id) == (29, 1000)
    assert loop.shown() == ("on_hold_in_printify", "Approve in Printify")
    card = loop.api.get(f"/api/orders/{RECEIPT}").json()["presentation"]["next"]
    assert card["primary"]["url"] == (
        "https://printify.com/app/store/28877318/orders/1?sort=-created_at&searchKey=28877318.1"
    )

    loop.jobs["printify_orders"].run()
    assert loop.shown() == ("on_hold_in_printify", "Approve in Printify")
    loop.clients.printify_orders.submit(PRINTIFY_SHOP_ID, "fake-order-1")
    loop.clients.printify_orders.ship(
        PRINTIFY_SHOP_ID, "fake-order-1", carrier="UPS_MAIL_INNOVATIONS", number=UPS_MI
    )
    loop.jobs["printify_orders"].run()
    loop.jobs["printify_orders"].run()

    assert loop.shown() == ("shipped", "Shipped")
    assert loop.clients.etsy_receipts.shipments_sent == [
        (RECEIPT, ShipmentRequest(tracking_code=UPS_MI, carrier_name="UPS"))
    ]
    assert loop.clients.etsy_receipts.get_receipt(ETSY_SHOP_ID, RECEIPT).status == "Completed"

    events = loop.store.events(RECEIPT)
    print("DUMP", json.dumps([[e.kind, e.payload] for e in events if e.kind != "status"]))
    assert _statuses(events) == [
        (None, "paid", "intake"),
        ("paid", "photo_check", "run_requested"),
        ("photo_check", "generating", "photo_checked"),
        ("generating", "awaiting_review", "run_finished"),
        ("awaiting_review", "proof_sent", "proof_sent"),
        ("proof_sent", "changes_requested", "reply_classified"),
        ("changes_requested", "generating", "run_requested"),
        ("generating", "awaiting_review", "run_finished"),
        ("awaiting_review", "proof_sent", "proof_sent"),
        ("proof_sent", "approved", "reply_classified"),
        ("approved", "finishing", "print_file_ready"),
        ("finishing", "on_hold_in_printify", "printify_status"),
        ("on_hold_in_printify", "in_production", "printify_status"),
        ("in_production", "shipped", "shipment"),
    ]
    assert _timeline(events) == [
        ("order", "Order placed"),
        ("agent_run", ("photo-check", "completed", THREAD)),
        ("app", "Saved version v1 with nano-banana-2.1."),
        ("agent_run", ("generate", "completed", THREAD)),
        ("seller_message", "proof"),
        ("buyer_message", "13021991552"),
        ("agent_run", ("classify", "completed", THREAD)),
        ("app", "Revision 1 of 2 free: the design agent edits it"),
        ("app", "Saved version v2 with nano-banana-2.1."),
        ("agent_run", ("edit", "completed", THREAD)),
        ("seller_message", "revised-proof"),
        ("buyer_message", "13021991553"),
        ("agent_run", ("classify", "completed", THREAD)),
        ("app", "Approved: the proof the buyer last saw goes to print"),
        (
            "app",
            "The app upscaled and cut out the approved design; the print file passed its checks.",
        ),
        ("app", "Uploaded the print file and created Printify order 28877318.1 on hold."),
        ("app", f"Sent tracking {UPS_MI} (UPS) to Etsy, which emailed the buyer."),
    ]
