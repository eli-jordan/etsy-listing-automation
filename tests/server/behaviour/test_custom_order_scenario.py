"""One custom listing from the listing editor to tracking on Etsy, through fakes only: the
seller creates the listing and deploys it to an Etsy draft, a buyer orders from it, the
scripted ``t3`` design agent makes the design, the seller refines it, the extension reports
the proofs and the buyer's replies, the upscaler and Printify finish it, and Etsy gets the
tracking. It drives the app's API and its timed jobs the way the UI and the extension would,
not the transitions, and asserts every status and timeline event along the way.

The receipt is spike 1's real test order, ordering two Black / S shirts from the deployed
draft (``tests.support.custom_journey``); the Printify order is spike 3's shape, and the
shipment a UPS Mail Innovations parcel as the shop's real orders carry."""

from __future__ import annotations

import io
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
import yaml
from PIL import Image

from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version, photo_crop
from etsy_listings.core.clients.etsy.fakes import FakeEtsyListingClient
from etsy_listings.core.clients.etsy.models import ProductionPartner, ReturnPolicy, ShippingProfile
from etsy_listings.core.clients.etsy.receipts import ShipmentRequest
from etsy_listings.core.clients.printify import ShippingAddress
from etsy_listings.core.clients.printify.fakes import FakePrintifyClient, FakePrintifyOrderClient
from etsy_listings.core.clients.printify.models import Shop
from etsy_listings.core.clients.printify.orders import STANDARD_SHIPPING
from etsy_listings.core.conversations import Conversation, ConversationStore, CustomRead, Message
from etsy_listings.core.garment_shape.facts import COLOUR_PROPERTY, SIZE_PROPERTY
from etsy_listings.core.imaging.cutout import CANVAS
from etsy_listings.core.imaging.realesrgan import REALESRGAN_BINARY_ENV_VAR
from etsy_listings.core.orders import Event
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import (
    set_etsy_listing_defaults,
    set_etsy_shop_id,
    set_shop_id,
    write_design,
)
from tests.support.clients import FakeClients
from tests.support.custom_journey import (
    MODEL,
    CustomOrderApp,
    EditorListing,
    Upscaler,
    assert_print_file,
    extension_folder,
    jpeg,
)
from tests.support.pipeline import FULL_PRINT_AREA, SIZES, a_catalog
from tests.support.t3 import LINK, THREAD, DesignAgent, Turn, key_design, turn_finished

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
UPS_MI = "92748901234567890123456789"
SELLER_NOTES = "Give the badge a thicker rope border."
CHANGES = "Make his collar red instead of blue; change nothing else."
GENERATED, REFINED, REVISED = (32, 32, 32), (32, 64, 192), (192, 32, 32)
"""Each version's artwork colour, so the print file shows which version it was cut from."""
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
    "update_listing_property",
    "update_listing_property",
    "update_listing_property",
    "update_personalization",
    "update_listing",
    "upload_listing_image",
    "update_listing",
]
"""Every Etsy listing write the deploy makes, in order (ADR-0064): the made-to-order
processing profile, the draft, its offerings, the garment's three attributes, its questions,
its copy, its one photo and the photos' order."""
EDITOR = EditorListing(
    name=LISTING,
    title="Custom Pet Portrait Western Tee",
    prices=dict.fromkeys(SIZES, "349 NOK"),
    colours=["black", "ivory"],
    tags=["custom pet shirt", "pet portrait tee"],
)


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


class Loop(CustomOrderApp):
    """The app with every vendor faked, and the design agent scripted as the
    custom-order-design skill answers each job."""

    def __init__(self, workspace: Workspace, extension_dir: Path) -> None:
        self.classification = "changes"
        self.edits = [REFINED, REVISED]
        self.upscaler = Upscaler()
        clients = self._fakes(workspace)
        self.agent = DesignAgent(
            workspace,
            {
                "photo-check": self._photo_check,
                "generate": self._generate,
                "classify": self._classify,
                "edit": self._edit,
            },
        )
        clients.cli_host = self.agent.host(managed={(): self.upscaler})
        self.running_runs: list[dict[str, Any]] = []
        etsy = clients.etsy_listing
        assert isinstance(etsy, FakeEtsyListingClient)
        super().__init__(workspace, clients, etsy, receipt=RECEIPT, extension_dir=extension_dir)

    def _fakes(self, workspace: Workspace) -> FakeClients:
        del workspace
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

    def _version(self, verdict: str, art: tuple[int, int, int]) -> Callable[[str], Turn]:
        def save(run: str) -> Turn:
            design = key_design(art=_hex(art))
            add_version(self.workspace, run, design, AgentVersion(MODEL, verdict))
            return turn_finished({"summary": f"One version: {verdict.lower()}."})

        return save

    def _generate(self, run: str) -> Turn:
        """Notes the order page's run while it works: it names the order's T3 thread, which
        the seller can open while it goes."""
        for _ in range(600):
            [shown] = [
                r for r in self.api.get(f"/api/orders/{RECEIPT}").json()["runs"] if r["id"] == run
            ]
            if shown["link"]:
                break
            time.sleep(0.05)
        self.running_runs.append(shown)
        return self._version("Likeness ok", GENERATED)(run)

    def _photo_check(self, run: str) -> Turn:
        """The skill crops the buyer's photo to the dog: the generate run works from it."""
        photo_crop(self.workspace, run, jpeg(), None)
        return turn_finished({"summary": "One dog, sharp."})

    def _edit(self, run: str) -> Turn:
        return self._version("Edited as asked", self.edits.pop(0))(run)

    def _classify(self, _run: str) -> Turn:
        output: dict[str, Any] = {"summary": "The buyer read the proof."}
        output["classification"] = self.classification
        if self.classification == "changes":
            output["change_notes"] = CHANGES
        return turn_finished(output)

    def version_file(self, version: str | None) -> bytes:
        return (self.workspace.order_dir(RECEIPT) / "versions" / f"{version}.png").read_bytes()


@pytest.fixture
def loop(workspace: Workspace, tmp_path: Path) -> Iterator[Loop]:
    with Loop(workspace, extension_folder(tmp_path)).deploying() as running:
        assert isinstance(running, Loop)
        yield running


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


def test_a_custom_listing_goes_from_the_editor_to_tracking_on_etsy(loop: Loop) -> None:
    loop.create_listing(EDITOR)
    listing_id = loop.deploy_listing(LISTING)
    _assert_etsy_draft(loop, listing_id)

    loop.buy(ETSY_SHOP_ID, listing_id, cell=("Black", "S"), quantity=2)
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
    _assert_conversation(ConversationStore(loop.store.workspace).load(RECEIPT))


def _design(loop: Loop) -> str:
    """Step 4: the photo check, then one version per proof slot."""
    loop.design_runs()
    assert loop.shown() == ("awaiting_review", "Pick a proof")
    order = loop.store.require(RECEIPT)
    assert [v.id for v in order.versions] == ["v1"]
    assert order.current_version == "v1"
    [running] = loop.running_runs
    assert (running["job"], running["state"], running["thread_id"], running["link"]) == (
        "generate",
        "running",
        THREAD,
        LINK,
    )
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
    with (
        Image.open(proof / "design.png") as kept,
        Image.open(io.BytesIO(loop.version_file(refined))) as raw,
    ):
        assert (kept.mode, kept.size) == ("RGBA", raw.size)
        assert kept.getpixel((0, 0))[3] == 0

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
    assert loop.shown() == ("approved", "Preparing print")
    card = loop.api.get(f"/api/orders/{RECEIPT}").json()["presentation"]["next"]
    assert (card["title"], card["primary"]) == (
        "Approved: making the print file",
        {"label": "Preparing print…", "does": "wait", "message": None, "url": None},
    )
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
    assert CANVAS == FULL_PRINT_AREA, "the garment profile's front print area"
    assert_print_file(printed, REVISED)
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
    """Every event but the status changes and the silent reloads, by what it says."""
    said = {
        "order": lambda p: p["title"],
        "agent_run": lambda p: (p["job"], p["outcome"], p["thread"]),
        "app": lambda p: p.get("note") or p.get("step") or p.get("action"),
        "warning": lambda p: p["title"],
    }
    shown = [e for e in events if e.kind not in ("status", "changed")]
    return [(e.kind, said[e.kind](e.payload)) for e in shown]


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
        ("agent_run", ("classify", "completed", THREAD)),
        ("app", "Saved version v3 with nano-banana-2.1."),
        ("agent_run", ("edit", "completed", THREAD)),
        ("agent_run", ("classify", "completed", THREAD)),
        (
            "app",
            "The app upscaled and cut out the approved design; the print file passed its checks.",
        ),
        ("app", "Uploaded the print file and created Printify order 28877318.1 on hold."),
        ("app", f"Sent tracking {UPS_MI} (UPS) to Etsy, which emailed the buyer."),
    ]


def _assert_conversation(conversation: Conversation) -> None:
    """The proofs went out and the buyer answered each: the receipt's conversation, not the log,
    keeps both and how each answer read (ADR-0069)."""
    said = [
        (e.sender, e.message_id) if isinstance(e, Message) else (e.type, getattr(e, "kind", None))
        for e in conversation.entries
        if not isinstance(e, CustomRead)
    ]
    assert said == [
        ("seller", said[0][1]),
        ("sent", "proof"),
        ("buyer", "13021991552"),
        ("seller", said[3][1]),
        ("sent", "revised-proof"),
        ("buyer", "13021991553"),
    ]
    readings = [(r.messages, r.value, r.action) for r in conversation.custom_readings()]
    assert readings == [
        (["13021991552"], "changes", "Revision 1 of 2 free: the design agent edits it"),
        (["13021991553"], "approval", "Approved: the proof the buyer last saw goes to print"),
    ]
