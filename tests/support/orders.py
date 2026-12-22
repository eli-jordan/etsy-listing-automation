"""Custom orders in a fixture workspace, one per status the order page shows, for the browser
layer. Pictures are synthetic unless a caller passes the design board's pet photos."""

from __future__ import annotations

import io
import shutil
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import cache
from pathlib import Path
from typing import Any, Literal, cast, get_args

from PIL import Image, ImageDraw

from etsy_listings.core.application.orders.run_budgets import run_budget
from etsy_listings.core.config.custom_designs import CustomDesignsSettings
from etsy_listings.core.conversations import (
    CHECKOUT_NOTE,
    ConversationStore,
    CustomRead,
    Entry,
    Message,
    Sent,
)
from etsy_listings.core.follow_ups import FollowUp, Item, Parcel
from etsy_listings.core.orders import (
    CustomPart,
    Order,
    OrderStore,
    ReceiptFields,
    Status,
    Variant,
    Version,
    new_event,
    transitions,
)
from etsy_listings.core.orders.runs import RunCaps, RunJob, RunRecord, RunState, new_run
from etsy_listings.core.workspace.sqlite import state_db
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.follow_ups import FollowUps

DESIGN_ASSETS = Path(__file__).resolve().parents[2] / "src/ui/design/assets"
TEMPLATE = "flat-lay-01"
QUESTIONS = [
    {"id": "photo", "type": "photo", "label": "Photo of your pet", "fills": "subject"},
    {"id": "name", "type": "text", "label": "Name on shirt", "fills": "name"},
]
SETTINGS = CustomDesignsSettings()

PICK, REVISION, NEEDS_PHOTO, PRINTIFY, BLOCKED, PROOF_SENT, GENERATING = (
    4271093384,
    4270811257,
    4270550912,
    4269177730,
    4271402275,
    4269902218,
    4271240006,
)


REGULAR_ORDER = 4270999001
"""A regular order: no custom listing on it, so no custom part (ADR-0070)."""


def seed_regular_order(workspace: Workspace, *, at: datetime) -> tuple[str, list[tuple[int, str]]]:
    """A regular order shipped, delivered and cancelled long before ``at``: every sweep over
    custom orders would act on it if it read it as one. Its snapshot and events in ``state.db``
    as written (ADR-0070, ADR-0078)."""
    long_ago = at - timedelta(days=365)
    FollowUps(workspace).save(
        FollowUp(
            receipt=REGULAR_ORDER,
            ordered_at=long_ago,
            buyer_first_name="Sam",
            items=[Item(transaction_id=1, title="Stock tee")],
            shipped_at=long_ago,
            parcels=[Parcel(number="1Z999", carrier="UPS")],
            delivered_at=long_ago,
            cancelled_at=long_ago,
        )
    )
    return _regular_snapshot(workspace)


def assert_regular_order_untouched(
    workspace: Workspace, before: tuple[str, list[tuple[int, str]]]
) -> None:
    assert not workspace.order_dir(REGULAR_ORDER).exists()
    assert before[1]
    assert _regular_snapshot(workspace) == before


def _regular_snapshot(workspace: Workspace) -> tuple[str, list[tuple[int, str]]]:
    with state_db(workspace).read() as conn:
        order_row = conn.execute(
            "SELECT payload_json FROM orders WHERE receipt = ?", (REGULAR_ORDER,)
        ).fetchone()
        assert order_row is not None
        event_rows = conn.execute(
            "SELECT seq, payload_json FROM order_events WHERE receipt = ? ORDER BY seq",
            (REGULAR_ORDER,),
        ).fetchall()
    return str(order_row[0]), [(int(seq), str(payload)) for seq, payload in event_rows]


@dataclass(frozen=True)
class Pictures:
    """Each order's photo and its designs, as file bytes."""

    photo: Callable[[int], bytes]
    design: Callable[[int, int], bytes]


def _png(image: Image.Image, fmt: str = "PNG") -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, fmt)
    return buffer.getvalue()


def _synthetic_photo(receipt: int) -> bytes:
    image = Image.new("RGB", (640, 480), (90 + receipt % 90, 110, 80))
    ImageDraw.Draw(image).ellipse((200, 100, 440, 400), fill=(60, 50, 45))
    return _png(image, "JPEG")


def _synthetic_design(receipt: int, n: int) -> bytes:
    image = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((40, 40, 472, 472), fill=(220, 110 + 40 * n, 40, 255))
    draw.ellipse((150, 140, 362, 380), fill=(50 + receipt % 100, 40, 35, 255))
    return _png(image)


SYNTHETIC = Pictures(_synthetic_photo, _synthetic_design)

_BOARD_PETS = {
    PICK: (
        "pet-french-bulldog.jpg",
        ["design-western-gpt-french-bulldog.webp", "design-western-nb-french-bulldog-v2.webp"],
    ),
    REVISION: (
        "pet-calico-cat.jpg",
        ["design-metal-nb-calico-cat-v2.webp", "design-metal-gpt-calico-cat.webp"],
    ),
    NEEDS_PHOTO: ("pet-border-collie.jpg", []),
    PRINTIFY: ("pet-black-cat-cropped.jpg", ["design-metal-nb-black-cat-cropped-v2.webp"]),
    BLOCKED: ("pet-border-collie.jpg", []),
    PROOF_SENT: ("pet-golden-retriever.jpg", ["design-western-gpt-golden-retriever.webp"]),
    GENERATING: ("pet-calico-cat.jpg", []),
}


def _board_photo(receipt: int) -> bytes:
    return (DESIGN_ASSETS / "custom-orders" / _BOARD_PETS[receipt][0]).read_bytes()


def _board_design(receipt: int, n: int) -> bytes:
    designs = _BOARD_PETS[receipt][1]
    return _png(Image.open(DESIGN_ASSETS / "custom-orders" / designs[(n - 1) % len(designs)]))


BOARD = Pictures(_board_photo, _board_design)
"""The design board's Wikimedia pet photos and spike-7 designs, for review screenshots."""


def _enlarged(image: Image.Image, scale: int) -> Image.Image:
    return image.resize((image.width * scale, image.height * scale))


def print_sized(pictures: Pictures, scale: int = 4) -> Pictures:
    """``pictures`` with designs as large as a design run saves them, about 2,000 px."""

    @cache
    def design(receipt: int, n: int) -> bytes:
        return _png(_enlarged(Image.open(io.BytesIO(pictures.design(receipt, n))), scale))

    return Pictures(pictures.photo, design)


def use_folded_shirt_photos(root: Path, *, scale: int = 1) -> None:
    """The flat-lay template shows the board's folded shirts, with the print on the chest. A
    seller's own photos are about five times (``scale``) as wide."""
    folder = root / "mockup-templates" / TEMPLATE
    for photo in folder.glob("*.png"):
        photo.unlink()
    for colour in ("ivory", "crimson", "white"):
        photo = Image.open(DESIGN_ASSETS / "template-cards" / f"folded-{colour}.jpg")
        _enlarged(photo, scale).save(folder / f"{colour}.png")
    config = folder / "template.yaml"
    text = config.read_text(encoding="utf-8").split("renderer:", 1)[1]
    box = "".join(
        f"- x: {x * scale}\n  y: {y * scale}\n"
        for x, y in [(190, 160), (330, 160), (330, 340), (190, 340)]
    )
    config.write_bytes(f"kind: colour-matrix\nbounding_box:\n{box}renderer:{text}".encode())
    shutil.rmtree(root / ".cache", ignore_errors=True)


class _Seeder:
    def __init__(self, store: OrderStore, pictures: Pictures, now: datetime) -> None:
        self.store = store
        self.pictures = pictures
        self.now = now

    def at(self, hours_ago: float) -> datetime:
        return self.now - timedelta(hours=hours_ago)

    def order(self, receipt: int, buyer: str, colour: str, hours_ago: float, **answers: str) -> int:
        folder = self.store.workspace.order_dir(receipt)
        (folder / "photo").mkdir(parents=True)
        (folder / "photo" / "1.jpg").write_bytes(self.pictures.photo(receipt))
        placed = self.at(hours_ago)
        order = CustomPart(
            receipt=receipt,
            listing=FIXTURE_LISTING,
            variant=Variant(colour=colour, size="L"),
            answers={"photo": "photo/1.jpg", **answers},
        )
        transitions.intake(
            self.store,
            order,
            at=placed,
            fields=ReceiptFields(
                receipt=receipt,
                ordered_at=placed,
                buyer_first_name=buyer,
                ship_by=placed + timedelta(days=7),
            ),
        )
        self.event(
            receipt, "order", placed, title="Order placed", colour=colour, size="L", photos=1
        )
        transitions.run_requested(self.store, receipt, job="photo-check", at=placed)
        return receipt

    def event(self, receipt: int, kind: Any, at: datetime, **payload: Any) -> None:
        self.store.append(receipt, new_event(kind, at, **payload))

    def say(self, receipt: int, *entries: Entry) -> None:
        ConversationStore(self.store.workspace).append(receipt, *entries)

    def checkout_note(self, receipt: int, text: str, hours_ago: float) -> None:
        at = self.at(hours_ago)
        note = Message(
            message_id=CHECKOUT_NOTE,
            sender="buyer",
            text=text,
            at_checkout=True,
            at=at,
            recorded_at=at,
        )
        self.say(receipt, note)

    def photo_checked(self, receipt: int, hours_ago: float, problem: str | None = None) -> None:
        at = self.at(hours_ago)
        if problem is None:
            self.event(receipt, "app", at, title="Photo checked and cropped to the pet")
        transitions.photo_checked(self.store, receipt, problem=problem, at=at)

    def versions(self, receipt: int, hours_ago: float, *specs: tuple[str, str, str | None]) -> None:
        """Saves each ``(id, model, warning)`` and logs the run that made them."""
        at = self.at(hours_ago)
        folder = self.store.workspace.order_dir(receipt) / "versions"
        folder.mkdir(exist_ok=True)
        made = [Version(id=i, model=m, made_at=at, warning=w) for i, m, w in specs]
        for n, version in enumerate(made, start=1):
            (folder / f"{version.id}.png").write_bytes(self.pictures.design(receipt, n))
        self.store.update_custom(
            receipt, lambda o: o.model_copy(update={"versions": [*o.versions, *made]})
        )
        self.event(
            receipt,
            "agent_run",
            at,
            run=f"{receipt}-{len(made)}",
            job="generate",
            outcome="completed",
            link=f"https://t3.example/thread/{receipt}",
            summary=f"{len(made)} saved, checks run on each",
            spend=0.03 * len(made),
            versions=[v.id for v in made],
        )
        transitions.run_finished(self.store, receipt, at=at, current=made[0].id)

    def proof(self, receipt: int, version: str, hours_ago: float) -> None:
        at = self.at(hours_ago)
        transitions.version_picked(self.store, receipt, version=version, at=at)
        transitions.proof_sent(self.store, receipt, at=at, settings=SETTINGS)
        message_id = f"proof-{receipt}-{version}"
        text = "Here is your proof. Does it look right?"
        said = Message(message_id=message_id, sender="seller", text=text, at=at, recorded_at=at)
        n = len(self.store.require_custom(receipt).proofs_sent)
        sent = Sent(
            at=at,
            recorded_at=at,
            kind="proof" if n == 1 else "revised-proof",
            message_id=message_id,
            how="extension",
            proof=n,
            versions=[version],
        )
        self.say(receipt, said, sent)

    def reply(
        self, receipt: int, text: str, classification: Any, action: str, hours_ago: float
    ) -> None:
        at = self.at(hours_ago)
        message_id = f"reply-{receipt}-{hours_ago}"
        said = Message(message_id=message_id, sender="buyer", text=text, at=at, recorded_at=at)
        read = CustomRead(
            at=at,
            recorded_at=at,
            messages=[message_id],
            by="ai",
            value=classification,
            action=action,
        )
        self.say(receipt, said, read)
        transitions.reply_classified(
            self.store, receipt, classification=classification, at=at, settings=SETTINGS
        )


def _custom_listing(root: Path) -> Workspace:
    edit_listing(
        root,
        kind="custom",
        custom={
            "brief": "A woodcut of the {subject}.",
            "questions": QUESTIONS,
            "proofs": [{"model": "nano-banana-2.1"}, {"model": "gpt-image-2"}],
            "proof_mockup": {"template": TEMPLATE},
        },
    )
    return Workspace.discover(root_override=root)


def seed_custom_orders(root: Path, pictures: Pictures = SYNTHETIC) -> Workspace:
    """The fixture listing as a custom listing, with seven orders across the statuses."""
    workspace = _custom_listing(root)
    seed = _Seeder(OrderStore(workspace), pictures, datetime.now(UTC))
    _pick_a_proof(seed)
    _review_revision(seed)
    _needs_photo(seed)
    _printify(seed)
    _blocked(seed)
    _proof_sent(seed)
    _generating(seed)
    return workspace


def _pick_a_proof(seed: _Seeder) -> None:
    receipt = seed.order(PICK, "Hannah", "Ivory", 26, name="Biscuit")
    seed.checkout_note(receipt, "He's called Biscuit!", 26)
    seed.photo_checked(receipt, 25.9)
    seed.versions(
        receipt,
        1,
        ("v1", "gpt-image-2", None),
        ("v2", "nano-banana-2.1", "Stray lettering in the lower corner after two retries"),
    )


def _review_revision(seed: _Seeder) -> None:
    receipt = seed.order(REVISION, "Marco", "Crimson", 30)
    seed.photo_checked(receipt, 29.9)
    seed.versions(receipt, 29, ("v1", "nano-banana-2.1", None), ("v2", "gpt-image-2", None))
    seed.proof(receipt, "v1", 28)
    seed.reply(
        receipt,
        "Can her eyes be greener like the photo?",
        "changes",
        "Revision 0 edited with this note",
        3,
    )
    transitions.run_requested(seed.store, receipt, job="edit", at=seed.at(2.9))
    seed.versions(receipt, 2.8, ("v3", "nano-banana-2.1", None))


def _needs_photo(seed: _Seeder) -> None:
    receipt = seed.order(NEEDS_PHOTO, "Priya", "Ivory", 20)
    seed.photo_checked(receipt, 19.9, "Too dark: half of the face is in shadow.")


def _printify(seed: _Seeder) -> None:
    receipt = seed.order(PRINTIFY, "Jo", "White", 70)
    seed.photo_checked(receipt, 69.9)
    seed.versions(receipt, 69, ("v1", "nano-banana-2.1", None))
    seed.proof(receipt, "v1", 60)
    seed.reply(receipt, "Love it, go ahead!", "approval", "Print file prepared", 47)
    transitions.print_file_ready(seed.store, receipt, at=seed.at(46.9))
    seed.event(
        receipt,
        "app",
        seed.at(46.9),
        title="Print file ready",
        detail="Upscaled, background removed",
    )
    transitions.printify_status(
        seed.store, receipt, status="on_hold", printify_order_id="6748F2C1", at=seed.at(46.8)
    )
    seed.event(receipt, "app", seed.at(46.8), title="Printify order created, on hold")


def _blocked(seed: _Seeder) -> None:
    receipt = seed.order(BLOCKED, "Noor", "White", 0.7)
    seed.photo_checked(receipt, 0.68)
    at = seed.at(0.67)
    seed.event(
        receipt,
        "warning",
        at,
        title="Design agent couldn't start: T3 Code isn't running",
        detail="Nothing was generated. The app tries again at the next hourly sync.",
    )
    transitions.blocked(
        seed.store, receipt, cause="t3_not_running", detail="T3 Code isn't running.", at=at
    )


def _proof_sent(seed: _Seeder) -> None:
    receipt = seed.order(PROOF_SENT, "Lena", "Ivory", 50)
    seed.photo_checked(receipt, 49.9)
    seed.versions(receipt, 49, ("v1", "gpt-image-2", None))
    seed.proof(receipt, "v1", 24)


def _generating(seed: _Seeder) -> None:
    receipt = seed.order(GENERATING, "Sam", "White", 0.2)
    seed.photo_checked(receipt, 0.19)


FRENCHIE = Pictures(lambda _: _board_photo(PICK), lambda _, n: _board_design(PICK, n))
"""The board's French bulldog and its designs, for any receipt."""


def seed_panel_order(
    root: Path,
    receipt: int,
    *,
    status: str = "proof_ready",
    reply: str | None = None,
    pictures: Pictures = FRENCHIE,
) -> Workspace:
    """One custom order for the Chrome extension's panel (scripts/extension_dev_server.py):
    ``proof_ready`` shows *Insert proof*; ``reply`` sends the proof and records the buyer's
    reply, read as a change request, for the reply-captured state."""
    workspace = _custom_listing(root)
    seed = _Seeder(OrderStore(workspace), pictures, datetime.now(UTC))
    seed.order(receipt, "Hannah", "Ivory", 26, name="Biscuit")
    seed.photo_checked(receipt, 25.9)
    seed.versions(receipt, 2, ("v1", "gpt-image-2", None), ("v2", "nano-banana-2.1", None))
    if reply is not None:
        seed.proof(receipt, "v1", 1.5)
        seed.reply(receipt, reply, "changes", "Revision 1 edited with this note", 0.5)
    elif status == "proof_ready":
        transitions.version_picked(seed.store, receipt, version="v1", at=seed.at(1))
    elif status == "proof_sent":
        seed.proof(receipt, "v1", 1)
    return workspace


Stage = Literal[
    "paid", "photo_check", "awaiting_review", "proof_ready", "proof_sent", "approved", "shipped"
]
STAGES: tuple[Stage, ...] = get_args(Stage)


def advance_to(
    store: OrderStore,
    receipt: int,
    status: Stage,
    *,
    at: datetime,
    model: str = "nano-banana-2.1",
    versions: int = 1,
    picked: str | None = None,
    current: bool = True,
    buyer: str | None = "Lena",
    **part: Any,
) -> None:
    """Walk a custom order through the app's own transitions to ``status``, every step at
    ``at``, starting where it stands: a new order is taken in on the fixture listing (``part``
    overrides its fields), its photo check asked for and passed, then a run makes ``versions``
    versions of ``model``, the last current unless ``current`` is off. ``picked`` is made
    current before the proof is sent (``proof_ready`` picks ``v1`` by default). ``approved``
    is the buyer's reply read as an approval; ``shipped`` adds the print file, a Printify
    order on hold and a parcel."""
    settings = store.workspace.capture_settings().custom_designs
    order = store.load_custom(receipt)
    if order is None:
        values = {"listing": FIXTURE_LISTING, "variant": Variant(colour="Ivory", size="M")}
        order = CustomPart.model_validate({"receipt": receipt, **values, **part})
        fields = ReceiptFields(receipt=receipt, ordered_at=at, buyer_first_name=buyer)
        transitions.intake(store, order, at=at, fields=fields)
    pick = picked or ("v1" if status == "proof_ready" else None)

    def generated() -> None:
        transitions.photo_checked(store, receipt, problem=None, at=at)
        made = [Version(id=f"v{n}", model=model, made_at=at) for n in range(1, versions + 1)]
        store.update_custom(receipt, lambda o: o.model_copy(update={"versions": made}))
        transitions.run_finished(store, receipt, at=at, current=made[-1].id if current else None)

    def shipped() -> None:
        transitions.print_file_ready(store, receipt, at=at)
        transitions.printify_status(store, receipt, status="on_hold", printify_order_id="p1", at=at)
        transitions.shipment(store, receipt, parcel=Parcel(carrier="USPS", number="9400"), at=at)

    steps: list[Callable[[], object]] = [  # the step into each stage after "paid"
        lambda: transitions.run_requested(store, receipt, job="photo-check", at=at),
        generated,
        lambda: pick and transitions.version_picked(store, receipt, version=pick, at=at),
        lambda: transitions.proof_sent(store, receipt, at=at, settings=settings),
        lambda: transitions.reply_classified(
            store, receipt, classification="approval", at=at, settings=settings
        ),
        shipped,
    ]
    for step in steps[STAGES.index(cast("Stage", order.status)) : STAGES.index(status)]:
        step()


def delivered_regular_order(store: OrderStore, receipt: int, *, at: datetime) -> None:
    """A regular order for Sam, ordered eight days before ``at`` and delivered the day before."""
    fields = ReceiptFields(
        receipt=receipt,
        ordered_at=at - timedelta(days=8),
        buyer_first_name="Sam",
        shipped_at=at - timedelta(days=5),
        delivered_at=at - timedelta(days=1),
    )
    store.save(Order(**dict(fields)))


def order_run(
    workspace: Workspace,
    receipt: int,
    *,
    job: RunJob,
    at: datetime,
    notes: str = "",
    state: RunState = "queued",
    messages: list[str] | None = None,
) -> RunRecord:
    """An order's run queued under the shop's budget, as the app queues one."""
    order = OrderStore(workspace).require_custom(receipt)
    caps = RunCaps.of(run_budget(workspace, order))
    return new_run(
        workspace, receipt, job=job, notes=notes, at=at, caps=caps, state=state, messages=messages
    )


PRESENTED_AT = datetime(2026, 12, 2, 9, 41, tzinfo=UTC)
LENA = ReceiptFields(
    receipt=PROOF_SENT, ordered_at=PRESENTED_AT - timedelta(days=2), buyer_first_name="Lena"
)
"""The order a presented custom part belongs to (``present``'s ``shared``)."""


def custom_part(status: Status, **fields: object) -> CustomPart:
    """A custom part on :data:`LENA`'s order with one version, ``a``, made at
    :data:`PRESENTED_AT`."""
    values: dict[str, object] = {
        "receipt": PROOF_SENT,
        "listing": "western-pet-portrait-tee",
        "variant": Variant(colour="Ivory", size="M"),
        "status": status,
        "versions": [Version(id="a", model="gpt-image-2", made_at=PRESENTED_AT)],
        "current_version": "a",
    }
    return CustomPart.model_validate(values | fields)
