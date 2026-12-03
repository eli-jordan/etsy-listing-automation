"""Design runs on disk: ``orders/<receipt>/runs/<run_id>/`` (technical design,
*Orders › Where they live*, *Starting a run*).

``run.json`` is the run's state, which the queue is rebuilt from at start; the
folder also holds the brief the agent was given and the budget it must keep.
Written under the order's lock, so the UI server stays the only writer
(ADR-0065).
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, ValidationError

from etsy_listings.core.errors import MissingError
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic

RunJob = Literal["photo-check", "generate", "edit", "classify", "samples"]
"""``samples`` runs belong to a listing, not an order (``application/orders/samples.py``)."""
RunState = Literal[
    "queued",
    "running",
    "finished",
    "asking",
    "failed",
    "timed_out",
    "blocked",
    "cancelled",
    "interactive",
]
"""``interactive``: a session the seller opened in T3 Code from the Design editor. The queue
never starts or ends it; it takes writes until the buyer approves."""
ACTIVE: Final[frozenset[RunState]] = frozenset({"queued", "running", "asking"})
"""An order with a run in one of these has its design work in hand; ``asking`` waits on the
seller in the run's T3 thread."""

RUN_FILE: Final = "run.json"
BRIEF_FILE: Final = "brief.txt"
BUDGET_FILE: Final = "budget.json"
LEDGER_FILE: Final = "ledger.jsonl"
"""The skill's helpers count generations and spend here (*Providers and budgets*)."""


class RunLogLine(BaseModel):
    """A line ``etsy-listings design log`` added to the run's timeline step."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    at: datetime
    text: str


class RunRecord(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    """``<receipt>-<n>``, so a run id names its order."""
    receipt: int
    job: RunJob
    notes: str = ""
    """What the seller typed when they asked for the run."""
    state: RunState = "queued"
    queued_at: datetime
    started_at: datetime | None = None
    ended_at: datetime | None = None
    thread_id: str | None = None
    link: str | None = None
    versions: list[str] = []
    """Versions ``add-version`` saved during the run: the app trusts these, not the output."""
    log: list[RunLogLine] = []
    photo_problem: str | None = None
    """photo-check only: the sentence ``design photo-crop`` saved, which the run ends on."""
    messages: list[str] = []
    """classify only: the Etsy message ids of the buyer messages the run reads."""
    resumed_at: datetime | None = None
    """When a run that stopped to ask (exit 2) first wrote again: the seller answered in its
    T3 thread and the agent carried on."""


class RunMissingError(MissingError):
    def __init__(self, run: str) -> None:
        super().__init__(f"no design run {run!r}")


def run_dir(store: OrderStore, run: RunRecord | str) -> Path:
    run_id = run if isinstance(run, str) else run.id
    receipt = receipt_of(run_id)
    return store.workspace.order_dir(receipt) / layout.ORDER_RUNS_DIR / run_id


def receipt_of(run_id: str) -> int:
    receipt, _, number = run_id.partition("-")
    if not (receipt.isdigit() and number.isdigit()):
        raise RunMissingError(run_id)
    return int(receipt)


def new_run(  # noqa: PLR0913 -- the run's job, notes, first state and messages
    store: OrderStore,
    receipt: int,
    *,
    job: RunJob,
    notes: str,
    at: datetime,
    state: RunState = "queued",
    messages: list[str] | None = None,
) -> RunRecord:
    with store.lock(receipt):
        number = _last_number(store, receipt) + 1
        record = RunRecord(
            id=f"{receipt}-{number}",
            receipt=receipt,
            job=job,
            notes=notes,
            queued_at=at,
            state=state,
            messages=messages or [],
        )
        save_run(store, record)
        return record


def _last_number(store: OrderStore, receipt: int) -> int:
    """From the folders, not the readable records: a torn ``run.json`` still owns its id."""
    folder = store.workspace.order_dir(receipt) / layout.ORDER_RUNS_DIR
    prefix = f"{receipt}-"
    numbers = [
        int(path.name.removeprefix(prefix))
        for path in (folder.iterdir() if folder.is_dir() else ())
        if path.name.startswith(prefix) and path.name.removeprefix(prefix).isdigit()
    ]
    return max(numbers, default=0)


def save_run(store: OrderStore, record: RunRecord) -> None:
    with store.lock(record.receipt):
        write_json_atomic(run_dir(store, record) / RUN_FILE, record.model_dump(mode="json"))


def load_run(store: OrderStore, run_id: str) -> RunRecord:
    try:
        return RunRecord.model_validate_json(read_bytes_retrying(run_dir(store, run_id) / RUN_FILE))
    except (OSError, ValidationError) as exc:
        raise RunMissingError(run_id) from exc


def runs_of(store: OrderStore, receipt: int) -> list[RunRecord]:
    """The order's runs, oldest first; a folder without a readable ``run.json`` is skipped."""
    folder = store.workspace.order_dir(receipt) / layout.ORDER_RUNS_DIR
    found: list[RunRecord] = []
    for path in folder.glob(f"*/{RUN_FILE}"):
        try:
            found.append(RunRecord.model_validate_json(read_bytes_retrying(path)))
        except (OSError, ValidationError):
            continue
    return sorted(found, key=lambda record: int(record.id.rpartition("-")[2]))
