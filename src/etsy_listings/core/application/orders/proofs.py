"""What the seller sent the buyer on Etsy, as the Chrome extension saw it go (technical
design, *Sending through the extension*; design.md, *Buyer messages*).

The app never sends: the seller presses Etsy's Send, and the extension reports it. A sent
proof moves the order to ``proof_sent``, starts the reply clock and is kept in
``proofs/<n>/``; a reminder or an answer to the buyer's question moves the order as the
transition table says; anything else is only recorded. The message and its send go into the
receipt's conversation.
"""

from __future__ import annotations

import shutil
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.config.custom_designs import BuyerMessageKind
from etsy_listings.core.config.custom_listing import ProofMockup
from etsy_listings.core.config.slug import slugify
from etsy_listings.core.conversations.model import Message, aware
from etsy_listings.core.conversations.model import Sent as SendEntry
from etsy_listings.core.conversations.store import ConversationStore
from etsy_listings.core.imaging.cutout import proof_design
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import Warned
from etsy_listings.core.orders.model import CustomPart, Status, new_event
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

PROOF_KINDS: frozenset[BuyerMessageKind] = frozenset(
    {"proof", "revised-proof", "extra-revised-proof"}
)


class SentMessage(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    receipt: int
    message_id: str = Field(min_length=1)
    """Etsy's id for the sent message: the same message is applied once."""
    kind: BuyerMessageKind | None
    """The template the panel filled, or ``None`` for the seller's own words."""
    text: str
    at: datetime | None = None
    """When Etsy shows it sent; the reply clock starts there."""


class Sent(BaseModel):
    status: Status | None
    """``None`` for an order the app only follows up."""
    proof: int | None
    """``n`` of the ``proofs/<n>/`` this message recorded."""
    duplicate: bool
    """The message was already on the order, so nothing changed."""


def record_sent(workspace: Workspace, sent: SentMessage, *, at: datetime) -> Sent:
    store = OrderStore(workspace)
    conversations = ConversationStore(workspace)
    receipt = sent.receipt
    when = aware(sent.at or at)
    with store.lock(receipt):
        order = store.require(receipt)
        if conversations.load(receipt).known(sent.message_id):
            return Sent(status=order.status, proof=None, duplicate=True)
        try:
            order, proof = _apply(workspace, store, order, sent, when=when)
        except transitions.TransitionRefusedError as refused:
            # The message went out on Etsy whatever the order's status, so it is recorded;
            # refusing it would leave the extension re-reporting it on every capture.
            proof = None
            store.append(receipt, new_event(Warned(title=_UNEXPECTED, detail=str(refused)), when))
        conversations.append(receipt, *_said(sent, order, proof, when=when, at=at))
        return Sent(status=order.status, proof=proof, duplicate=False)


def _said(
    sent: SentMessage, order: CustomPart, proof: int | None, *, when: datetime, at: datetime
) -> tuple[Message, SendEntry]:
    """The message as Etsy shows it, and the send: the template it filled, and the proof it
    recorded."""
    message = Message(
        message_id=sent.message_id, sender="seller", text=sent.text, at=when, recorded_at=at
    )
    versions = [order.proofs_sent[-1].version] if proof is not None else []
    send = SendEntry(
        at=when,
        recorded_at=at,
        kind=sent.kind,
        message_id=sent.message_id,
        how="extension",
        proof=proof,
        versions=versions,
    )
    return message, send


_UNEXPECTED = "Sent a message the order wasn't waiting for"


def _apply(
    workspace: Workspace, store: OrderStore, order: CustomPart, sent: SentMessage, *, when: datetime
) -> tuple[CustomPart, int | None]:
    """Move the order as the sent message says, with the ``n`` of the proof it recorded."""
    receipt = sent.receipt
    if sent.kind in PROOF_KINDS:
        settings = workspace.capture_settings().custom_designs
        order = transitions.proof_sent(store, receipt, at=when, settings=settings)
        return order, _keep_proof(workspace, order, sent, when)
    if sent.kind == "reminder":
        return transitions.reminder_sent(store, receipt, at=when), None
    if sent.kind is None and transitions.allows(order, "question_answered"):
        settings = workspace.capture_settings().custom_designs
        return transitions.question_answered(store, receipt, at=when, settings=settings), None
    return order, None


def colour_slug(workspace: Workspace, colour: str) -> str:
    """The proof mockup's photo colour, as the deploy names Etsy's colour values:
    ``exceptions.yaml``, else the slug."""
    return workspace.load_exceptions().get(colour) or slugify(colour)


def proof_mockup(workspace: Workspace, order: CustomPart) -> ProofMockup | None:
    """The order's own mockup, else its listing's ``proof_mockup``."""
    if order.mockup is not None:
        return ProofMockup(template=order.mockup.template, position=order.mockup.position)
    try:
        custom = workspace.load_listing(order.listing).custom
    except (OSError, ValueError):
        return None
    return custom.proof_mockup if custom else None


def _keep_proof(workspace: Workspace, order: CustomPart, sent: SentMessage, at: datetime) -> int:
    """``proofs/<n>/``: the design the buyer saw (its key colour cut out, as sent), and the
    mockup it was shown on (template, position and colour, which re-render it)."""
    n = len(order.proofs_sent)
    version = order.proofs_sent[-1].version
    order_dir = workspace.order_dir(order.receipt)
    folder = order_dir / layout.ORDER_PROOFS_DIR / str(n)
    folder.mkdir(parents=True, exist_ok=True)
    design = order_dir / layout.ORDER_VERSIONS_DIR / f"{version}.png"
    if design.is_file():
        shutil.copyfile(proof_design(design, workspace.mockup_cutouts_dir()), folder / "design.png")
    mockup = proof_mockup(workspace, order)
    write_json_atomic(
        folder / "proof.json",
        {
            "version": version,
            "message_id": sent.message_id,
            "kind": sent.kind,
            "sent_at": at.isoformat(),
            "colour": order.variant.colour,
            "size": order.variant.size,
            "mockup": None if mockup is None else mockup.model_dump(mode="json"),
        },
    )
    return n
