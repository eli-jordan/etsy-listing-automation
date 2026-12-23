"""A proof's images as the extension attaches them and the order's timeline shows them."""

from __future__ import annotations

import json
from urllib.parse import urlencode

from etsy_listings.core.application.orders.proofs import colour_slug, proof_mockup
from etsy_listings.core.application.receipts.outbox import Outgoing
from etsy_listings.core.application.receipts.panel import Proof
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.workspace import ORDER_DESIGN_REF, Workspace
from etsy_listings.server.api.schemas import ExtensionAttachment


def approved_with(workspace: Workspace, outgoing: Outgoing) -> list[ExtensionAttachment]:
    """The pictures an approved message goes with: those of the version a proof was approved
    with; none for any other message."""
    if outgoing.version is None:
        return []
    order = OrderStore(workspace).require_custom(outgoing.receipt)
    return proof_attachments(workspace, Proof(order, outgoing.version))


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
