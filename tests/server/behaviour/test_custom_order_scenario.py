"""One custom listing from the listing editor to tracking on Etsy, through fakes only: the
seller creates the listing and deploys it to an Etsy draft, a buyer orders from it, the
scripted ``t3`` design agent makes the design, the seller refines it, the extension reports
the proofs and the buyer's replies, the upscaler and Printify finish it, and Etsy gets the
tracking. It drives the app's API and its timed jobs the way the UI and the extension would,
not the transitions, and asserts every status and timeline event along the way.

The receipt is spike 1's real test order (one photo question with two upload slots, a text
answer), pointed at the deployed draft's listing, questions and variant and ordering two
Black / S shirts; the Printify order is spike 3's shape, and the shipment a UPS Mail
Innovations parcel as the shop's real orders carry."""

from __future__ import annotations

import io
import json
import time
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import yaml
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.application.custom_design_jobs import custom_design_jobs
from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version, photo_crop
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.models import ProductionPartner, ReturnPolicy, ShippingProfile
from etsy_listings.core.clients.etsy.personalization import PersonalizationQuestion
from etsy_listings.core.clients.etsy.receipts import Receipt, ShipmentRequest
from etsy_listings.core.clients.printify import ShippingAddress
from etsy_listings.core.clients.printify.fakes import FakePrintifyClient, FakePrintifyOrderClient
from etsy_listings.core.clients.printify.models import Shop
from etsy_listings.core.clients.printify.orders import STANDARD_SHIPPING
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.engine.context import EventSink, RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.engine.stages.etsy_inventory import COLOUR_PROPERTY, SIZE_PROPERTY
from etsy_listings.core.imaging.checks import semi_transparent_share
from etsy_listings.core.imaging.cutout import ART_SHARE, CANVAS, TOP_SHARE
from etsy_listings.core.imaging.realesrgan import REALESRGAN_BINARY_ENV_VAR
from etsy_listings.core.orders import Event, OrderStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import (
    set_etsy_listing_defaults,
    set_etsy_shop_id,
    set_shop_id,
    write_design,
)
from tests.support.cli_host import ScriptedCliHost, finished
from tests.support.clients import FakeClients
from tests.support.etsy_cassettes import cassette
from tests.support.pipeline import FULL_PRINT_AREA, SIZES, a_catalog
from tests.support.t3 import T3_PATH, THREAD, DesignAgent, key_design, t3_completed, t3_shown

LISTING = "western-pet-portrait"
RECEIPT = 4259189703
"""Spike 1's test order."""
ETSY_SHOP_ID = 67961328
PRINTIFY_SHOP_ID = 28877318
MONSTER_DIGITAL = ProductionPartner(
    production_partner_id=5785693, partner_name="Monster Digital", location="Miami Gardens, FL"
)
BLACK_S = 1000
"""``tests.support.pipeline.variants``' id for Black / S, on blueprint 706 at provider 29."""
MODEL = "nano-banana-2.1"
BUILD = "1db59937-20261202200230"
UPS_MI = "92748901234567890123456789"
BRIEF = "A vintage western woodcut badge of the {subject}, with {name} on a ribbon below."
QUESTIONS = [
    {
        "id": "photo",
        "type": "photo",
        "label": "Main photo",
        "required": True,
        "max_length": None,
        "options": [],
        "fills": "subject",
    },
    {
        "id": "name",
        "type": "text",
        "label": "Name to add (optional)",
        "required": False,
        "max_length": 12,
        "options": [],
        "fills": "name",
    },
]
"""As the Customisation tab saves them."""
SELLER_NOTES = "Give the badge a thicker rope border."
CHANGES = "Make his collar red instead of blue; change nothing else."
GENERATED, REFINED, REVISED = (32, 32, 32), (32, 64, 192), (192, 32, 32)
"""Each version's artwork colour, so the print file shows which version it was cut from."""
CUSTOM_STAGES = [
    "render",
    "etsy_draft",
    "etsy_inventory",
    "etsy_personalization",
    "etsy_listing",
    "etsy_media",
    "etsy_videos",
]
ETSY_READS = frozenset(
    {
        "gallery",
        "listing_states",
        "processing_profiles",
        "production_partners",
        "return_policies",
        "shipping_profiles",
        "shop_sections",
    }
)
DEPLOY_WRITES = [
    "create_processing_profile",
    "create_draft_listing",
    "write_inventory",
    "update_personalization",
    "update_listing",
    "upload_listing_image",
    "update_listing",
]
"""Every Etsy listing write the deploy makes, in order (ADR-0064): the made-to-order
processing profile, the draft, its offerings, its questions, its copy, its one photo and the
photos' order."""
TERMINAL = frozenset({"ready", "applied", "failed", "stale", "cancelled"})
DOCUMENT_KEYS = (
    "garment_profile",
    "colors",
    "design",
    "brief",
    "prices",
    "pricing_plan",
    "price_overrides",
    "etsy",
    "media",
    "kind",
    "custom",
)
"""What the listing editor saves of the draft it opened."""


@pytest.fixture
def workspace(workspace_root: Path, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Workspace:
    monkeypatch.setenv(REALESRGAN_BINARY_ENV_VAR, str(tmp_path / "realesrgan-ncnn-vulkan"))
    set_shop_id(workspace_root, PRINTIFY_SHOP_ID)
    set_etsy_shop_id(workspace_root, ETSY_SHOP_ID)
    set_etsy_listing_defaults(
        workspace_root,
        shipping_profile="US tees",
        who_made="someone_else",
        production_partner="Printify",
    )
    write_design(workspace_root, (4050, 4860), name="western-sample")
    settings = {"custom_designs": {"design_runs": {"t3_project": "shop-workspace"}}}
    (workspace_root / "settings.yaml").write_bytes(yaml.safe_dump(settings).encode())
    return Workspace.discover(root_override=workspace_root)


def _png(colour: tuple[int, int, int], size: tuple[int, int] = (64, 80)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, colour).save(buffer, "PNG")
    return buffer.getvalue()


def _jpeg() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (640, 480), (120, 100, 80)).save(buffer, "JPEG")
    return buffer.getvalue()


def _hex(colour: tuple[int, int, int]) -> str:
    return "#{:02x}{:02x}{:02x}".format(*colour)


def _record_calls(client: object, calls: list[str]) -> None:
    """Every public method called on ``client`` lands in ``calls`` by name, in order."""
    for name in dir(client):
        method = getattr(client, name)
        if not name.startswith(("_", "seed_")) and callable(method):
            setattr(client, name, _recording(method, name, calls))


def _recording(method: Callable[..., Any], name: str, calls: list[str]) -> Callable[..., Any]:
    def call(*args: Any, **kwargs: Any) -> Any:
        calls.append(name)
        return method(*args, **kwargs)

    return call


class Upscaler:
    """The upscaler binary, faked: it copies the version to the output at its own size, since a
    real 4x of a 2K design takes the cutout seconds and gigabytes. Every call's ``argv``."""

    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    def __call__(self, argv: list[str], **_: object) -> ProcessResult:
        self.calls.append(argv)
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
        self.edits = [REFINED, REVISED]
        self.upscaler = Upscaler()
        self.clients = self._fakes()
        agent = DesignAgent(
            {
                "photo-check": self._photo_check,
                "generate": self._version("Likeness ok", GENERATED),
                "classify": self._classify,
                "edit": self._edit,
            }
        )
        self.agent = agent
        self.clients.cli_host = ScriptedCliHost(
            installed={"t3": T3_PATH},
            managed={("thread", "start"): agent, (): self.upscaler},
            runs={("thread", "show"): t3_shown()},
        )
        factories = self.clients.factories()
        self.app = create_app(
            workspace,
            clients=factories,
            context_factory=self._deploy_context,
            timed_jobs=custom_design_jobs,
            extension_dir=extension_dir,
        )
        self.api = TestClient(self.app, headers={"X-Extension-Version": BUILD})
        self.jobs = {job.name: job for job in custom_design_jobs(workspace, factories)}
        self.runs = DesignRuns(workspace, T3Client(self.clients.cli_host))

    def _fakes(self) -> FakeClients:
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
        clients = FakeClients(
            etsy_listing=etsy,
            printify=printify,
            printify_orders=FakePrintifyOrderClient(products=printify),
            catalog=a_catalog(FULL_PRINT_AREA),
        )
        self.etsy_calls: list[str] = []
        self.receipt_calls: list[str] = []
        self.printify_calls: list[str] = []
        self.order_calls: list[str] = []
        _record_calls(etsy, self.etsy_calls)
        _record_calls(clients.etsy_receipts, self.receipt_calls)
        _record_calls(printify, self.printify_calls)
        _record_calls(clients.printify_orders, self.order_calls)
        return clients

    def _deploy_context(self, workspace: Workspace, on_event: EventSink | None) -> RunContext:
        """What the Deploy button's runs talk to: the same fakes as the order loop."""
        sink: dict[str, Any] = {} if on_event is None else {"on_event": on_event}
        return RunContext(
            workspace=workspace,
            catalog=self.clients.catalog,
            printify=self.clients.printify,
            etsy=self.etsy,
            **sink,
        )

    @property
    def etsy(self) -> FakeEtsyListingClient:
        etsy = self.clients.etsy_listing
        assert isinstance(etsy, FakeEtsyListingClient)
        return etsy

    @property
    def printify(self) -> FakePrintifyClient:
        printify = self.clients.printify
        assert isinstance(printify, FakePrintifyClient)
        return printify

    def etsy_writes(self) -> list[str]:
        return [
            name
            for name in self.etsy_calls
            if not name.startswith("get_") and name not in ETSY_READS
        ]

    def _version(self, verdict: str, art: tuple[int, int, int]) -> Callable[[str], ProcessResult]:
        def save(run: str) -> ProcessResult:
            design = key_design(art=_hex(art))
            add_version(self.workspace, run, design, AgentVersion(MODEL, verdict))
            return t3_completed({"summary": f"One version: {verdict.lower()}."})

        return save

    def _photo_check(self, run: str) -> ProcessResult:
        """The skill crops the buyer's photo to the dog: the generate run works from it."""
        photo_crop(self.workspace, run, _jpeg(), None)
        return t3_completed({"summary": "One dog, sharp."})

    def _edit(self, run: str) -> ProcessResult:
        return self._version("Edited as asked", self.edits.pop(0))(run)

    def _classify(self, _run: str) -> ProcessResult:
        output: dict[str, Any] = {"summary": "The buyer read the proof."}
        output["classification"] = self.classification
        if self.classification == "changes":
            output["change_notes"] = CHANGES
        return t3_completed(output)

    def deploy(self, kind: str, **body: Any) -> dict[str, Any]:
        """A Deploy button run, until it ends."""
        request = {"kind": kind, "scope": "listings", "listings": [LISTING], **body}
        created = self.api.post("/api/runs", json=request)
        assert created.status_code == 202, created.text
        for _ in range(600):
            detail: dict[str, Any] = self.api.get(f"/api/runs/{created.json()['id']}").json()
            if detail["phase"] in TERMINAL:
                return detail
            time.sleep(0.05)
        pytest.fail(f"the {kind} run never ended")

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

    def version_file(self, version: str | None) -> bytes:
        return (self.workspace.order_dir(RECEIPT) / "versions" / f"{version}.png").read_bytes()


@pytest.fixture
def loop(workspace: Workspace, tmp_path: Path) -> Iterator[Loop]:
    """The deploy worker runs; the scheduler doesn't, so only the test runs the timed jobs."""
    folder = tmp_path / "browser-extension" / "chrome"
    folder.mkdir(parents=True)
    manifest = {"manifest_version": 3, "version": "0.0.1", "version_name": BUILD}
    (folder / "manifest.json").write_bytes(json.dumps(manifest).encode())
    loop = Loop(workspace, folder)
    loop.app.state.deployments.start()
    try:
        yield loop
    finally:
        loop.app.state.deployments.stop()


def _custom_block() -> dict[str, Any]:
    return {
        "brief": BRIEF,
        "questions": QUESTIONS,
        "proofs": [{"model": MODEL}],
        "proof_mockup": {"template": "flat-lay-01"},
    }


def _create_listing(loop: Loop) -> None:
    """Step 1, the listing editor: *Custom design listing* opens a draft with a ``custom:``
    block, the seller fills it in and names it, then sets the Customisation tab's style
    reference, which saves through the listing document like any other field."""
    draft = loop.api.get("/api/listing-draft", params={"kind": "custom"}).json()
    document = {key: draft[key] for key in DOCUMENT_KEYS}
    document |= {
        "garment_profile": "comfort-colors-1717",
        "brief": "Custom pet portrait tees in a western style. Audience: dog and cat owners.",
        "colors": ["black", "ivory"],
        "design": {"default": "designs/western-sample.png"},
        "prices": dict.fromkeys(SIZES, "349 NOK"),
        "media": [{"template": "flat-lay-01", "colour": "black"}],
        "etsy": {
            **draft["etsy"],
            "title": "Custom Pet Portrait Western Tee",
            "description": {"lead": "Your pet as a vintage western badge, drawn for you."},
            "tags": ["custom pet shirt", "pet portrait tee"],
        },
        "custom": {**draft["custom"], **_custom_block()},
    }
    created = loop.api.post("/api/listings", json={"name": LISTING, "document": document})
    assert created.status_code == 200, created.text
    assert created.json()["field_errors"] == {}
    reference = loop.api.put(
        f"/api/listings/{LISTING}/style-reference",
        files={"file": ("western.png", _png((140, 90, 50)), "image/png")},
    )
    assert reference.status_code == 200, reference.text
    custom = {**_custom_block(), "style_reference": reference.json()["ref"]}
    saved = loop.api.patch(f"/api/listings/{LISTING}", json={"custom": custom}).json()
    assert saved["field_errors"] == {}
    assert (saved["kind"], saved["custom"]["questions"]) == ("custom", QUESTIONS)
    assert saved["custom"]["proofs"] == [{"model": MODEL}]
    assert saved["custom"]["proof_mockup"]["template"] == "flat-lay-01"
    assert [i for i in saved["issues"] if i["severity"] == "block"] == []


def _deploy_listing(loop: Loop) -> int:
    """Step 2, the Deploy button: plan, then apply exactly what was reviewed. Answers the
    Etsy listing id the deploy recorded."""
    planned = loop.deploy("plan")
    assert planned["phase"] == "ready", planned
    plan = [e for e in planned["events"] if e["type"] == "listing_planned"][-1]
    stages = plan["plan"]["stage_plans"]
    assert [s["stage"] for s in stages] == CUSTOM_STAGES
    assert [s["stage"] for s in stages if s["outcome"]["type"] == "blocked"] == []
    applied = loop.deploy("apply", expect={LISTING: plan["fingerprint"]})
    assert applied["phase"] == "applied", applied
    listing = loop.api.get(f"/api/listings/{LISTING}").json()
    assert listing["printify_product_id"] is None
    lock = Lockfile.read(loop.workspace.lock_file(LISTING))
    assert lock is not None
    assert "printify_product_id" not in lock.remote
    assert lock.remote["etsy_listing_id"] == listing["etsy_listing_id"]
    return int(listing["etsy_listing_id"])


def _assert_etsy_draft(loop: Loop, listing_id: int) -> None:
    """What a custom listing carries on Etsy (design.md, *Custom listing*; ADR-0064): a draft
    made by the app, not by a Printify product, with the garment profile's provider as its
    production partner, the 3 to 7 day made-to-order processing profile, every size and
    colour, and the buyer's questions."""
    assert loop.etsy_writes() == DEPLOY_WRITES
    assert loop.printify_calls == [], "a custom listing has no Printify product"
    assert loop.printify.products == {}
    [profile] = loop.etsy.processing_profiles(ETSY_SHOP_ID)
    assert (profile.readiness_state, profile.min_processing_days) == ("made_to_order", 3)
    assert profile.max_processing_days == 7
    [draft] = loop.etsy.created_drafts
    assert (draft.title, draft.when_made, draft.quantity) == (
        "Custom Pet Portrait Western Tee",
        "made_to_order",
        999,
    )
    assert draft.readiness_state_id == profile.readiness_state_id
    assert draft.production_partner_id == MONSTER_DIGITAL.production_partner_id
    assert (draft.shipping_profile_id, draft.return_policy_id) == (1, 99)
    listing = loop.etsy.get_listing(listing_id, include_images=True)
    assert listing is not None
    assert (listing.state, listing.processing_min, listing.processing_max) == ("draft", 3, 7)
    assert [p.partner_name for p in listing.production_partners] == ["Monster Digital"]
    assert len(loop.etsy.gallery(listing_id)) == 1
    _assert_offerings(loop, listing_id)
    _assert_questions(loop, listing_id)


def _assert_offerings(loop: Loop, listing_id: int) -> None:
    offers = {}
    for product in loop.etsy.get_listing_inventory(listing_id).products:
        values = {value.property_id: value.values[0] for value in product.property_values}
        offers[values[COLOUR_PROPERTY], values[SIZE_PROPERTY]] = product.offerings[0]
    assert sorted(offers) == sorted((c, s) for c in ("Black", "Ivory") for s in SIZES)
    price = offers["Black", "S"].price
    assert price is not None
    assert str(price.to_money()) == "349 NOK"
    assert {o.readiness_state_id for o in offers.values()} == {
        loop.etsy.created_drafts[0].readiness_state_id
    }


def _assert_questions(loop: Loop, listing_id: int) -> None:
    """Questions written with ``updateListingPersonalization``, and their text recorded per
    Etsy id in ``generated.yaml``, which intake matches answers by."""
    photo, name = loop.etsy.get_personalization(listing_id)
    assert (photo.question_type, photo.question_text, photo.required) == (
        "unlabeled_upload",
        "Main photo",
        True,
    )
    assert (name.question_type, name.max_allowed_characters, name.required) == (
        "text_input",
        12,
        False,
    )
    generated = yaml.safe_load(
        (loop.workspace.listing_dir(LISTING) / "generated.yaml").read_bytes()
    )
    assert generated["personalization"] == {
        photo.question_id: {"question": "photo", "text": "Main photo"},
        name.question_id: {"question": "name", "text": "Name to add (optional)"},
    }


def _order(loop: Loop, listing_id: int) -> None:
    """Step 3: spike 1's receipt, bought now from the deployed draft: its listing id, its
    questions' ids and its Black / S offering, two shirts, both photos uploaded."""
    raw = cassette("receipt-paid.json")
    now = int(time.time())
    receipt = Receipt.model_validate(
        raw
        | {
            "transactions": [_bought_from(loop, listing_id, raw["transactions"][0])],
            "created_timestamp": now,
            "updated_timestamp": now,
        }
    )
    loop.clients.etsy_receipts.seed_receipt(ETSY_SHOP_ID, receipt)
    photos = receipt.transactions[0].photo_answers
    loop.clients.uploads.update({p.photo_url: _jpeg() for p in photos if p.photo_url})


def _bought_from(loop: Loop, listing_id: int, transaction: dict[str, Any]) -> dict[str, Any]:
    photo, name = loop.etsy.get_personalization(listing_id)
    asked = {"Main photo": photo, "Extra angle": photo, "Name to add (optional)": name}
    black_s = next(
        product
        for product in loop.etsy.get_listing_inventory(listing_id).products
        if [v.values[0] for v in product.property_values] == ["S", "Black"]
    )
    chosen = {v.property_id: v.value_ids[0] for v in black_s.property_values}
    variations = [_answered(v, asked, chosen) for v in transaction["variations"]]
    product_data = [
        {**p, "value_ids": [chosen[p["property_id"]]]} for p in transaction["product_data"]
    ]
    return transaction | {
        "listing_id": listing_id,
        "quantity": 2,
        "variations": variations,
        "product_data": product_data,
    }


def _answered(
    variation: dict[str, Any], asked: dict[str, PersonalizationQuestion], chosen: dict[int, int]
) -> dict[str, Any]:
    """A personalization answer under its question's id, or a variant under its value's."""
    question = asked.get(variation["formatted_name"])
    if question is not None:
        return variation | {"question_id": question.question_id}
    return variation | {"value_id": chosen[variation["property_id"]]}


def test_a_custom_listing_goes_from_the_editor_to_tracking_on_etsy(loop: Loop) -> None:
    _create_listing(loop)
    listing_id = _deploy_listing(loop)
    _assert_etsy_draft(loop, listing_id)

    _order(loop, listing_id)
    sync = loop.api.post("/api/orders/sync")
    assert sync.status_code == 200, sync.text
    order = loop.store.require(RECEIPT)
    assert (order.listing, order.variant.colour, order.variant.size, order.quantity) == (
        LISTING,
        "Black",
        "S",
        2,
    )
    assert order.answers == {"photo": "photo/1.jpg", "name": "Biscuit"}
    assert loop.shown() == ("photo_check", "Generating")

    generated = _design(loop)
    refined = _refine(loop, generated)
    revised = _proofs(loop, refined)
    _finish(loop, revised)
    _ship(loop)
    assert loop.etsy_writes() == DEPLOY_WRITES, "the order loop writes nothing to the listing"
    assert loop.receipt_calls.count("create_receipt_shipment") == 1
    _assert_history(loop.store.events(RECEIPT))


def _design(loop: Loop) -> str:
    """Step 4: the photo check, then one version per proof slot."""
    loop.design_runs()
    assert loop.shown() == ("awaiting_review", "Pick a proof")
    order = loop.store.require(RECEIPT)
    assert [v.id for v in order.versions] == ["v1"]
    assert order.current_version == "v1"
    return "v1"


def _refine(loop: Loop, generated: str) -> str:
    """Step 5, the design editor's **Run design agent** with *Edit* and a note: the new version
    is current, and no revision is used before the first proof."""
    started = loop.api.post(
        f"/api/orders/{RECEIPT}/runs", json={"job": "edit", "notes": SELLER_NOTES}
    )
    assert started.status_code == 201, started.text
    assert loop.shown() == ("generating", "Generating")
    loop.design_runs()
    assert loop.shown() == ("awaiting_review", "Pick a proof")
    order = loop.store.require(RECEIPT)
    assert [v.id for v in order.versions] == [generated, "v2"]
    assert (order.current_version, order.revisions_used) == ("v2", 0)
    assert SELLER_NOTES in loop.agent.briefs[-1]
    return "v2"


def _proofs(loop: Loop, refined: str) -> str:
    """Steps 6 to 9: proof 1 is the refined version; the buyer's change starts an edit by
    itself; proof 2 is the revision, which the buyer approves."""
    assert loop.sent("proof", "13021990001")["proof"] == 1
    assert loop.shown() == ("proof_sent", "Proof sent")
    order = loop.store.require(RECEIPT)
    assert [p.version for p in order.proofs_sent] == [refined]
    proof = loop.workspace.order_dir(RECEIPT) / "proofs" / "1"
    assert (proof / "design.png").read_bytes() == loop.version_file(refined)

    loop.reply("13021991552", CHANGES)
    loop.design_runs()
    assert loop.shown() == ("awaiting_review", "Review revision")
    revised = loop.store.require(RECEIPT).current_version
    assert revised == "v3"
    assert CHANGES in loop.agent.briefs[-1]

    assert loop.sent("revised-proof", "13021990002")["proof"] == 2
    loop.classification = "approval"
    loop.reply("13021991553", "Perfect, thank you!")
    loop.design_runs()
    order = loop.store.require(RECEIPT)
    assert (order.status, order.current_version, order.revisions_used) == ("approved", revised, 1)
    assert [p.version for p in order.proofs_sent] == [refined, revised]
    return revised


def _finish(loop: Loop, approved: str) -> None:
    """Step 10, the ``print_files`` job: upscale, cut out and check the approved version, then
    upload it and create the Printify order on hold."""
    loop.jobs["print_files"].run()
    order = loop.store.require(RECEIPT)
    assert (order.status, order.printify_order_id) == ("on_hold_in_printify", "fake-order-1")
    assert loop.shown() == ("on_hold_in_printify", "Approve in Printify")
    card = loop.api.get(f"/api/orders/{RECEIPT}").json()["presentation"]["next"]
    assert card["primary"]["url"] == (
        "https://printify.com/app/store/28877318/orders/1?sort=-created_at&searchKey=28877318.1"
    )
    [argv] = loop.upscaler.calls
    print_dir = loop.workspace.order_dir(RECEIPT) / "print"
    assert Path(argv[argv.index("-i") + 1]).name == f"{approved}.png"
    assert Path(argv[argv.index("-o") + 1]) == print_dir / "upscaled.png"
    assert argv[argv.index("-s") + 1] == "4"
    assert argv[argv.index("-n") + 1] == "realesrgan-x4plus"
    _assert_printify_order(loop, (print_dir / "print.png").read_bytes())


def _assert_printify_order(loop: Loop, printed: bytes) -> None:
    """Step 11 (design.md, *Fulfilment*; technical design, *Print files and fulfilment*)."""
    [(upload_id, uploaded)] = loop.printify.uploads.items()
    assert uploaded == printed
    _assert_print_file(printed)
    [spec] = loop.clients.printify_orders.created
    [item] = spec.line_items
    assert spec.external_id == str(RECEIPT)
    assert (item.blueprint_id, item.print_provider_id) == (706, 29), "the profile's provider"
    assert (item.variant_id, item.quantity) == (BLACK_S, 2)
    assert item.print_areas == {"front": f"https://images.printify.test/{upload_id}.png"}
    assert spec.address_to == ShippingAddress(
        first_name="Test",
        last_name="Buyer",
        country="US",
        region="NJ",
        address1="1 Example Street",
        address2="Apt 2",
        city="Springfield",
        zip="07000-0001",
    )
    body = spec.body()
    assert "email" not in body["address_to"], "Etsy gives no buyer email"
    assert "phone" not in body["address_to"], "nor a phone number"
    assert body["label"] == str(RECEIPT)
    assert body["shipping_method"] == STANDARD_SHIPPING
    assert (body["is_printify_express"], body["is_economy_shipping"]) == (False, False)
    assert body["send_shipping_notification"] is False, "Etsy tells the buyer, once"
    live = loop.clients.printify_orders.get_order(PRINTIFY_SHOP_ID, "fake-order-1")
    assert live is not None
    assert (live.status, live.sent_to_production_at) == ("on-hold", None)
    assert [p.title for p in loop.printify.products.values()] == ["API 4259189703 - Test Buyer"]
    assert loop.printify_calls == ["upload_image"]
    assert loop.order_calls.count("create_order") == 1
    assert "cancel_order" not in loop.order_calls


def _assert_print_file(printed: bytes) -> None:
    """The revised version cut out of its key colour onto the 4500x5400 front print area:
    transparent around the artwork, hard-edged, and the revision's colour."""
    image = Image.open(io.BytesIO(printed))
    assert (image.mode, image.size) == ("RGBA", CANVAS)
    assert CANVAS == FULL_PRINT_AREA, "the garment profile's front print area"
    pixels = np.asarray(image)
    alpha = pixels[..., 3]
    assert alpha[0, 0] == alpha[-1, -1] == 0
    ys, xs = np.nonzero(alpha)
    assert ys.min() == round(CANVAS[1] * TOP_SHARE)
    assert xs.max() - xs.min() + 1 <= round(CANVAS[0] * ART_SHARE[0])
    assert abs((xs.min() + xs.max()) / 2 - CANVAS[0] / 2) <= 1
    art = pixels[alpha == 255][:, :3].mean(axis=0)
    assert np.abs(art - REVISED).max() < 8, art
    assert semi_transparent_share(image) <= 0.025


def _ship(loop: Loop) -> None:
    """The seller approves in Printify; Printify ships; the ``printify_orders`` job follows it
    and pushes the tracking to Etsy once."""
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


def _assert_history(events: list[Event]) -> None:
    assert _statuses(events) == [
        (None, "paid", "intake"),
        ("paid", "photo_check", "run_requested"),
        ("photo_check", "generating", "photo_checked"),
        ("generating", "awaiting_review", "run_finished"),
        ("awaiting_review", "generating", "run_requested"),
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
        ("app", "Saved version v2 with nano-banana-2.1."),
        ("agent_run", ("edit", "completed", THREAD)),
        ("seller_message", "proof"),
        ("buyer_message", "13021991552"),
        ("agent_run", ("classify", "completed", THREAD)),
        ("app", "Revision 1 of 2 free: the design agent edits it"),
        ("app", "Saved version v3 with nano-banana-2.1."),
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
