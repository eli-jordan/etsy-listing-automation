"""A custom listing's journey through the app's API, as the listing editor, the Deploy button,
Etsy's receipts and the browser extension drive it. The fake-only journey and the real-shop e2e
share it; each brings its own vendor clients.

The receipt is spike 1's real test order (one photo question with two upload slots, a text
answer), pointed at the deployed draft's listing, questions and variant."""

from __future__ import annotations

import io
import itertools
import json
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.application.custom_design_jobs import custom_design_jobs
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.application.receipts.readings import send_readings
from etsy_listings.core.clients.etsy.listings import EtsyDeployClient
from etsy_listings.core.clients.etsy.models import InventoryProduct
from etsy_listings.core.clients.etsy.personalization import PersonalizationQuestion
from etsy_listings.core.clients.etsy.receipts import Receipt
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.engine.context import EventSink, RunContext
from etsy_listings.core.engine.lock import Lockfile
from etsy_listings.core.garment_shape.facts import COLOUR_PROPERTY, SIZE_PROPERTY
from etsy_listings.core.imaging.checks import semi_transparent_share
from etsy_listings.core.imaging.cutout import ART_SHARE, CANVAS, TOP_SHARE
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import write_sample
from tests.support.cli_host import finished
from tests.support.clients import FakeClients
from tests.support.etsy_cassettes import cassette

MODEL = "nano-banana-2.1"
BUILD = "1db59937-20261202200230"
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
CUSTOM_STAGES = [
    "render",
    "etsy_draft",
    "etsy_inventory",
    "etsy_properties",
    "etsy_personalization",
    "etsy_listing",
    "etsy_media",
    "etsy_videos",
]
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
BUYER_TEXT = "Biscuit"
"""Spike 1's answer to the name question."""


def png(colour: tuple[int, int, int], size: tuple[int, int] = (64, 80)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, colour).save(buffer, "PNG")
    return buffer.getvalue()


def jpeg() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (640, 480), (120, 100, 80)).save(buffer, "JPEG")
    return buffer.getvalue()


def custom_block() -> dict[str, Any]:
    return {
        "brief": BRIEF,
        "questions": QUESTIONS,
        "proofs": [{"model": MODEL}],
        "proof_mockup": {"template": "flat-lay-01"},
    }


def extension_folder(root: Path) -> Path:
    """The browser extension's build folder, at version :data:`BUILD`."""
    folder = root / "browser-extension" / "chrome"
    folder.mkdir(parents=True)
    manifest = {"manifest_version": 3, "version": "0.0.1", "version_name": BUILD}
    (folder / "manifest.json").write_bytes(json.dumps(manifest).encode())
    return folder


GALLERY_SAMPLE = {"id": "s1", "proof": "v1"}
"""The sample proof the listing's mockup prints, which the Customisation tab's samples run made."""


@dataclass(frozen=True)
class EditorListing:
    """What the seller fills in on the listing editor for a custom listing."""

    name: str
    title: str
    prices: dict[str, str]
    colours: list[str]
    tags: list[str]
    garment_profile: str = "comfort-colors-1717"
    design: str = "designs/western-sample.png"
    brief: str = "Custom pet portrait tees in a western style. Audience: dog and cat owners."
    lead: str = "Your pet as a vintage western badge, drawn for you."
    media: list[dict[str, Any]] = field(
        default_factory=lambda: [
            {"template": "flat-lay-01", "colour": "black", "sample": dict(GALLERY_SAMPLE)}
        ]
    )
    """A custom listing's mockups each print a sample's proof: :data:`GALLERY_SAMPLE`."""
    etsy: dict[str, Any] = field(default_factory=dict)
    """More of the Etsy tab's fields, such as ``section``."""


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


class CustomOrderApp:
    """The app over ``clients``, deploying with ``etsy``, its timed jobs run only when a test
    runs them. ``receipt`` is the order the test buys."""

    def __init__(
        self,
        workspace: Workspace,
        clients: FakeClients,
        etsy: EtsyDeployClient,
        *,
        receipt: int,
        extension_dir: Path,
    ) -> None:
        self.workspace = workspace
        self.clients = clients
        self.deploy_etsy = etsy
        self.receipt = receipt
        self.store = OrderStore(workspace)
        factories = clients.factories()
        self.app = create_app(
            workspace,
            clients=factories,
            context_factory=self._deploy_context,
            timed_jobs=custom_design_jobs,
            extension_dir=extension_dir,
        )
        self.api = TestClient(self.app, headers={"X-Extension-Version": BUILD})
        self.jobs = {job.name: job for job in custom_design_jobs(workspace, factories)}
        self.runs = DesignRuns(
            workspace,
            T3Client(clients.cli_host),
            delays=lambda: itertools.repeat(0.01),
            idle_grace=0,
        )

    def _deploy_context(self, workspace: Workspace, on_event: EventSink | None) -> RunContext:
        """What the Deploy button's runs talk to: the same clients as the order loop."""
        sink: dict[str, Any] = {} if on_event is None else {"on_event": on_event}
        return RunContext(
            workspace=workspace,
            catalog=self.clients.catalog,
            printify=self.clients.printify,
            etsy=self.deploy_etsy,
            **sink,
        )

    @contextmanager
    def deploying(self) -> Iterator[CustomOrderApp]:
        """The deploy worker runs; the scheduler doesn't, so only the test runs the timed jobs."""
        self.app.state.deployments.start()
        try:
            yield self
        finally:
            self.app.state.deployments.stop()

    def create_listing(self, listing: EditorListing) -> None:
        """The listing editor: *Custom design listing* opens a draft with a ``custom:`` block,
        the seller fills it in and names it, then sets the Customisation tab's style
        reference, which saves through the listing document like any other field."""
        draft = self.api.get("/api/listing-draft", params={"kind": "custom"}).json()
        document = {key: draft[key] for key in DOCUMENT_KEYS}
        document |= {
            "garment_profile": listing.garment_profile,
            "brief": listing.brief,
            "colors": listing.colours,
            "design": {"default": listing.design},
            "prices": listing.prices,
            "media": listing.media,
            "etsy": {
                **draft["etsy"],
                "title": listing.title,
                "description": {"lead": listing.lead},
                "tags": listing.tags,
                **listing.etsy,
            },
            "custom": {**draft["custom"], **custom_block()},
        }
        created = self.api.post("/api/listings", json={"name": listing.name, "document": document})
        assert created.status_code == 200, created.text
        assert created.json()["field_errors"] == {}
        reference = self.api.put(
            f"/api/listings/{listing.name}/style-reference",
            files={"file": ("western.png", png((140, 90, 50)), "image/png")},
        )
        assert reference.status_code == 200, reference.text
        write_sample(
            self.workspace.root,
            GALLERY_SAMPLE["id"],
            label="Biscuit",
            proofs={GALLERY_SAMPLE["proof"]: ("2026-12-01T10:00:00Z", (140, 90, 50))},
            listing=listing.name,
        )
        custom = {**custom_block(), "style_reference": reference.json()["ref"]}
        saved = self.api.patch(f"/api/listings/{listing.name}", json={"custom": custom}).json()
        assert saved["field_errors"] == {}
        assert (saved["kind"], saved["custom"]["questions"]) == ("custom", QUESTIONS)
        assert saved["custom"]["proofs"] == [{"model": MODEL}]
        assert saved["custom"]["proof_mockup"]["template"] == "flat-lay-01"
        assert [i for i in saved["issues"] if i["severity"] == "block"] == []

    def deploy(self, kind: str, listing: str, **body: Any) -> dict[str, Any]:
        """A Deploy button run, until it ends."""
        request = {"kind": kind, "scope": "listings", "listings": [listing], **body}
        created = self.api.post("/api/runs", json=request)
        assert created.status_code == 202, created.text
        for _ in range(6000):
            detail: dict[str, Any] = self.api.get(f"/api/runs/{created.json()['id']}").json()
            if detail["phase"] in TERMINAL:
                return detail
            time.sleep(0.05)
        pytest.fail(f"the {kind} run never ended")

    def deploy_listing(self, listing: str) -> int:
        """The Deploy button: plan, then apply exactly what was reviewed. Answers the Etsy
        listing id the deploy recorded."""
        planned = self.deploy("plan", listing)
        assert planned["phase"] == "ready", planned
        plan = [e for e in planned["events"] if e["type"] == "listing_planned"][-1]
        stages = plan["plan"]["stage_plans"]
        assert [s["stage"] for s in stages] == CUSTOM_STAGES
        assert [s["stage"] for s in stages if s["outcome"]["type"] == "blocked"] == [], stages
        applied = self.deploy("apply", listing, expect={listing: plan["fingerprint"]})
        assert applied["phase"] == "applied", applied
        page = self.api.get(f"/api/listings/{listing}").json()
        assert page["printify_product_id"] is None
        lock = Lockfile.read(self.workspace.lock_file(listing))
        assert lock is not None
        assert "printify_product_id" not in lock.remote
        assert lock.remote["etsy_listing_id"] == page["etsy_listing_id"]
        return int(page["etsy_listing_id"])

    def design_runs(self) -> None:
        """The ``design_runs`` job, every minute until nothing is left to start."""
        for _ in range(4):
            self.runs.tick()
            assert self.runs.wait(timeout=10)

    def read_replies(self) -> None:
        """The reading job: each unread buyer reply as a turn in the order's thread."""
        send_readings(self.workspace, T3Client(self.clients.cli_host), now=datetime.now(UTC))

    def sent(self, kind: str, message_id: str) -> dict[str, Any]:
        """The extension reports a message the seller sent in the Etsy conversation, as the
        panel inserted it."""
        shown = self.api.get(f"/api/extension/orders/{self.receipt}?message={kind}").json()
        body = {
            "receipt": self.receipt,
            "message_id": message_id,
            "kind": kind,
            "text": shown["message"]["text"],
            "at": datetime.now(UTC).isoformat(),
        }
        answer = self.api.post("/api/extension/sent", json=body)
        assert answer.status_code == 200, answer.text
        return dict(answer.json())

    def reply(self, message_id: str, text: str) -> None:
        """The extension reports the buyer's reply."""
        message = {"id": message_id, "sender": "buyer", "text": text}
        answer = self.api.post(
            "/api/extension/messages", json={"receipt": self.receipt, "messages": [message]}
        )
        assert answer.status_code == 200, answer.text

    def shown(self) -> tuple[str, str]:
        page = self.api.get(f"/api/orders/{self.receipt}").json()
        return page["custom"]["order"]["status"], page["custom"]["presentation"]["label"]

    def buy(
        self, shop_id: int, listing_id: int, *, cell: tuple[str, str], quantity: int, **buyer: Any
    ) -> Receipt:
        """Spike 1's receipt, bought now from the deployed draft: its listing id, its questions'
        ids and its ``(colour, size)`` offering, both photos uploaded. ``buyer`` replaces the
        receipt's name and address fields."""
        raw = cassette("receipt-paid.json")
        now = int(time.time())
        transaction = _bought_from(
            self.deploy_etsy, listing_id, raw["transactions"][0], cell, quantity
        )
        receipt = Receipt.model_validate(
            raw
            | buyer
            | {
                "receipt_id": self.receipt,
                "transactions": [transaction | {"receipt_id": self.receipt}],
                "created_timestamp": now,
                "updated_timestamp": now,
            }
        )
        self.clients.etsy_receipts.seed_receipt(shop_id, receipt)
        photos = receipt.transactions[0].photo_answers
        self.clients.uploads.update({p.photo_url: jpeg() for p in photos if p.photo_url})
        return receipt


def offering_for(products: tuple[InventoryProduct, ...], cell: tuple[str, str]) -> InventoryProduct:
    """The inventory product for ``(colour, size)``."""
    colour, size = cell
    return next(
        product
        for product in products
        if {v.property_id: v.values[0] for v in product.property_values}
        == {COLOUR_PROPERTY: colour, SIZE_PROPERTY: size}
    )


def _bought_from(
    etsy: EtsyDeployClient,
    listing_id: int,
    transaction: dict[str, Any],
    cell: tuple[str, str],
    quantity: int,
) -> dict[str, Any]:
    photo, name = etsy.get_personalization(listing_id)
    asked = {"Main photo": photo, "Extra angle": photo, "Name to add (optional)": name}
    product = offering_for(etsy.get_listing_inventory(listing_id).products, cell)
    chosen = {v.property_id: v.value_ids[0] for v in product.property_values}
    variations = [_answered(v, asked, chosen) for v in transaction["variations"]]
    product_data = [
        {**p, "value_ids": [chosen[p["property_id"]]], "values": [_value(product, p)]}
        for p in transaction["product_data"]
    ]
    return transaction | {
        "listing_id": listing_id,
        "product_id": product.product_id,
        "sku": product.sku,
        "quantity": quantity,
        "variations": variations,
        "product_data": product_data,
    }


def _value(product: InventoryProduct, data: dict[str, Any]) -> str:
    return next(
        v.values[0] for v in product.property_values if v.property_id == data["property_id"]
    )


def _answered(
    variation: dict[str, Any], asked: dict[str, PersonalizationQuestion], chosen: dict[int, int]
) -> dict[str, Any]:
    """A personalization answer under its question's id, or a variant under its value's."""
    question = asked.get(variation["formatted_name"])
    if question is not None:
        return variation | {"question_id": question.question_id}
    return variation | {"value_id": chosen[variation["property_id"]]}


def assert_print_file(printed: bytes, art: tuple[int, int, int]) -> None:
    """A version cut out of its key colour onto the 4500x5400 front print area: transparent
    around the artwork, hard-edged, centred below the top margin, and ``art``'s colour."""
    image = Image.open(io.BytesIO(printed))
    assert (image.mode, image.size) == ("RGBA", CANVAS)
    pixels = np.asarray(image)
    alpha = pixels[..., 3]
    assert alpha[0, 0] == alpha[-1, -1] == 0
    ys, xs = np.nonzero(alpha)
    assert ys.min() == round(CANVAS[1] * TOP_SHARE)
    assert xs.max() - xs.min() + 1 <= round(CANVAS[0] * ART_SHARE[0])
    assert abs((xs.min() + xs.max()) / 2 - CANVAS[0] / 2) <= 1
    colour = pixels[alpha == 255][:, :3].mean(axis=0)
    assert np.abs(colour - art).max() < 8, colour
    assert semi_transparent_share(image) <= 0.025
