"""What the design agent may do to an order, behind ``etsy-listings design …`` and
``/api/design-runs/{run}/…`` (technical design, *What the agent can call*;
ADR-0065, P7).

The agent reads the order folder directly but writes only through these, so the
server stays the only writer. Nothing here changes status, sends a message or
touches Printify.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime

from etsy_listings.core.errors import ConflictError
from etsy_listings.core.orders.model import Version
from etsy_listings.core.orders.runs import RunRecord, load_run, receipt_of, save_run
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace


class RunNotRunningError(ConflictError):
    def __init__(self, record: RunRecord) -> None:
        super().__init__(f"design run {record.id} is {record.state}, not running")


@dataclass(frozen=True)
class AgentVersion:
    """What the agent says of a design it adds."""

    model: str
    verdict: str
    warning: str | None = None


def add_version(
    workspace: Workspace, run: str, image: bytes, said: AgentVersion, *, at: datetime | None = None
) -> Version:
    """Save a design to ``versions/<id>.png`` with its ``<id>.json`` and add it to the order."""
    store = OrderStore(workspace)
    receipt = receipt_of(run)
    with store.lock(receipt):
        record = load_run(store, run)
        if record.state != "running":
            raise RunNotRunningError(record)
        order = store.require(receipt)
        version = Version(
            id=f"v{len(order.versions) + 1}",
            model=said.model,
            made_at=at or datetime.now(UTC),
            verdict=said.verdict,
            warning=said.warning,
        )
        folder = workspace.order_dir(receipt) / layout.ORDER_VERSIONS_DIR
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{version.id}.png").write_bytes(image)
        write_json_atomic(
            folder / f"{version.id}.json", {**version.model_dump(mode="json"), "run": run}
        )
        store.update(receipt, lambda o: o.model_copy(update={"versions": [*o.versions, version]}))
        save_run(store, record.model_copy(update={"versions": [*record.versions, version.id]}))
        return version
