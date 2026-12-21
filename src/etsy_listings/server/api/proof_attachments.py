"""A proof's images as the extension attaches them and the order's timeline shows them."""

from __future__ import annotations

import json
from urllib.parse import urlencode

from etsy_listings.core.application.orders.proofs import PROOF_KINDS, colour_slug, proof_mockup
from etsy_listings.core.application.receipts.panel import Proof
from etsy_listings.core.application.receipts.sendable import PanelKind
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import ORDER_DESIGN_REF, Workspace
from etsy_listings.server.api.schemas import ExtensionAttachment


def sent_with(workspace: Workspace, receipt: int, kind: PanelKind) -> list[ExtensionAttachment]:
    """The pictures a message of ``kind`` goes with: a proof's current version's; none for
    any other message."""
    order = OrderStore(workspace).load_custom(receipt) if kind in PROOF_KINDS else None
    version = transitions.proof_version(order) if order else None
    if order is None or version is None:
        return []
    return proof_attachments(workspace, Proof(order, version))


def proof_attachments(workspace: Workspace, proof: Proof) -> list[ExtensionAttachment]:
    """The design, and the same design on the order's proof mockup in the ordered colour, as
    the order page shows them (technical design, *Proof mockup*)."""
    order, version = proof.order, proof.version
    path = f"versions/{version}.png"
    found = [
        ExtensionAttachment(
            role="design", url=f"/api/orders/{order.receipt}/proof-design/{version}"
        )
    ]
    mockup = proof_mockup(workspace, order)
    if mockup is not None:
        query = {
            "design": f"{ORDER_DESIGN_REF}/{order.receipt}/{path}",
            "template": mockup.template,
            "colour": colour_slug(workspace, order.variant.colour),
        }
        if mockup.position is not None:
            query["position"] = json.dumps(mockup.position.model_dump(mode="json"))
        found.append(
            ExtensionAttachment(role="mockup", url=f"/api/mockup-preview?{urlencode(query)}")
        )
    return found
