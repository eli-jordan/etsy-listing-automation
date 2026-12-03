"""Design runs on disk, an order's and a listing's samples' alike: one ``run.json`` per
run folder (technical design, *Orders › Where they live*, *Starting a run*).

An order's run is ``orders/<receipt>/runs/<receipt>-<n>/``; a samples run is
``listings/<name>/samples/runs/samples-<name>-<n>/``. ``run.json`` is the run's state,
which the queue is rebuilt from at start, and the caps the server enforces; the folder
also holds the brief the agent was given and ``budget.json``, the skill's copy of the
budget. Every write is under the owner's lock (the order's, or the listing's), so the UI
server stays the only writer (ADR-0065).
"""

from __future__ import annotations

from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, JsonValue, ValidationError

from etsy_listings.core.errors import MissingError
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace import layout, locks
from etsy_listings.core.workspace.atomic import read_bytes_retrying, write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

RunJob = Literal["photo-check", "generate", "edit", "classify", "samples", "print-file"]
"""``samples`` runs belong to a listing, not an order (``application/orders/samples.py``).
``print-file`` is the agent session that fixes a blocked order's print file."""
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
"""What the skill's helpers read. The agent can write it, so the server reads its caps from
``run.json`` instead."""
LEDGER_FILE: Final = "ledger.jsonl"
"""The skill's helpers count generations and spend here (*Providers and budgets*)."""
SAMPLES_PREFIX: Final = "samples-"
SAMPLES_RUNS_DIR: Final = "runs"


class RunLogLine(BaseModel):
    """A line ``etsy-listings design log`` added to the run's timeline step."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    at: datetime
    text: str


class RunCaps(BaseModel):
    """The run's budget as the server holds it: ``add-version`` refuses past
    ``max_versions`` or a model outside ``allowed_models``, and a retried run takes the
    rest."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    max_generations: int
    max_spend: float
    max_versions: int
    allowed_models: list[str]

    @classmethod
    def of(cls, budget: Mapping[str, object]) -> RunCaps:
        """The caps out of a ``budget.json`` the run is queued with."""
        return cls.model_validate({key: budget[key] for key in cls.model_fields})


class RunRecord(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str
    """``<receipt>-<n>`` for an order's run, ``samples-<listing>-<n>`` for a listing's."""
    job: RunJob
    receipt: int | None = None
    listing: str | None = None
    """A samples run's listing; an order's run has its ``receipt`` instead."""
    notes: str = ""
    """What the seller typed when they asked for the run."""
    state: RunState = "queued"
    queued_at: datetime
    started_at: datetime | None = None
    ended_at: datetime | None = None
    """When the run ended, or stopped to ask (``asking``)."""
    thread_id: str | None = None
    """Set while the run goes, once ``t3 thread list`` shows its thread, and again when it
    ends: the end's thread wins."""
    link: str | None = None
    versions: list[str] = []
    """Versions ``add-version`` saved during the run: the app trusts these, not the output. A
    samples run's are ``<sample>/<proof>``."""
    log: list[RunLogLine] = []
    photo_problem: str | None = None
    """photo-check only: the sentence ``design photo-crop`` saved, which the run ends on."""
    crop_saved: bool = False
    """photo-check only: ``design photo-crop`` saved a crop of the buyer's photo."""
    messages: list[str] = []
    """classify only: the Etsy message ids of the buyer messages the run reads."""
    resumed_at: datetime | None = None
    """When a run that stopped to ask (exit 2) first wrote again: the seller answered in its
    T3 thread and the agent carried on."""
    summary: str | None = None
    spend: float | None = None
    error: str | None = None
    caps: RunCaps | None = None
    """``None`` on a run saved before caps moved here: today's shop budget applies."""

    @property
    def order_receipt(self) -> int:
        if self.receipt is None:
            raise RunMissingError(self.id)
        return self.receipt

    def ended_thread(self, thread_id: str | None, link: str | None) -> dict[str, str | None]:
        """The thread a run's end names wins over the one found while it went; an end that
        names none (timed out, cancelled) keeps the one found, so its session still opens."""
        if thread_id is None:
            return {"thread_id": self.thread_id, "link": self.link}
        if link is None and thread_id == self.thread_id:
            link = self.link
        return {"thread_id": thread_id, "link": link}


class RunMissingError(MissingError):
    def __init__(self, run: str) -> None:
        super().__init__(f"no design run {run!r}")


def is_samples_run(run_id: str) -> bool:
    return run_id.startswith(SAMPLES_PREFIX)


def receipt_of(run_id: str) -> int:
    receipt, _, number = run_id.partition("-")
    if not (receipt.isdigit() and number.isdigit()):
        raise RunMissingError(run_id)
    return int(receipt)


def listing_of(run_id: str) -> str:
    listing, _, number = run_id.removeprefix(SAMPLES_PREFIX).rpartition("-")
    if not (is_samples_run(run_id) and listing and number.isdigit()):
        raise RunMissingError(run_id)
    return listing


def run_dir(workspace: Workspace, run: RunRecord | str) -> Path:
    run_id = run if isinstance(run, str) else run.id
    if is_samples_run(run_id):
        return workspace.listing_samples_dir(listing_of(run_id)) / SAMPLES_RUNS_DIR / run_id
    return workspace.order_dir(receipt_of(run_id)) / layout.ORDER_RUNS_DIR / run_id


@contextmanager
def run_lock(workspace: Workspace, run_id: str) -> Iterator[None]:
    """The owner's lock: the order's for its runs, the listing's for its samples runs."""
    if is_samples_run(run_id):
        with locks.hold(workspace, "listing", listing_of(run_id)):
            yield
    else:
        with OrderStore(workspace).lock(receipt_of(run_id)):
            yield


def save_run(workspace: Workspace, record: RunRecord) -> None:
    with run_lock(workspace, record.id):
        write_json_atomic(run_dir(workspace, record) / RUN_FILE, record.model_dump(mode="json"))


def load_run(workspace: Workspace, run_id: str) -> RunRecord:
    try:
        return RunRecord.model_validate_json(
            read_bytes_retrying(run_dir(workspace, run_id) / RUN_FILE)
        )
    except (OSError, ValidationError) as exc:
        raise RunMissingError(run_id) from exc


def update_run(
    workspace: Workspace, run_id: str, change: Callable[[RunRecord], RunRecord]
) -> RunRecord:
    """Read, change and write ``run.json`` under the owner's lock, so a write the agent made
    meanwhile (a version, a log line) is never lost."""
    with run_lock(workspace, run_id):
        changed = change(load_run(workspace, run_id))
        save_run(workspace, changed)
        return changed


def order_runs(workspace: Workspace, receipt: int) -> list[RunRecord]:
    """The order's runs, oldest first; a folder without a readable ``run.json`` is skipped."""
    folder = workspace.order_dir(receipt) / layout.ORDER_RUNS_DIR
    return _sorted(_read_all(folder), lambda record: record.receipt == receipt)


def listing_runs(workspace: Workspace, listing: str) -> list[RunRecord]:
    """The listing's samples runs, oldest first. A run whose id names another listing, left
    by a rename or a copied folder, is not this listing's: its folder resolves elsewhere."""
    folder = workspace.listing_samples_dir(listing) / SAMPLES_RUNS_DIR
    prefix = f"{SAMPLES_PREFIX}{listing}-"
    return _sorted(
        _read_all(folder),
        lambda record: record.id.startswith(prefix) and record.id.removeprefix(prefix).isdigit(),
    )


def all_listing_runs(workspace: Workspace) -> list[RunRecord]:
    """Every listing's samples runs, for the design-run queue."""
    return [
        r for name in workspace.listing_directory_names() for r in listing_runs(workspace, name)
    ]


def output_text(output: JsonValue, key: str) -> str | None:
    """The text a run's output (``design-run.schema.json``) gives under ``key``, or ``None``
    when it gives none or only whitespace."""
    value = output.get(key) if isinstance(output, dict) else None
    return value if isinstance(value, str) and value.strip() else None


def run_number(run_id: str) -> int:
    tail = run_id.rpartition("-")[2]
    return int(tail) if tail.isdigit() else 0


def next_run_id(folder: Path, prefix: str) -> str:
    """From the folders, not the readable records: a torn ``run.json`` still owns its id."""
    numbers = [
        int(path.name.removeprefix(prefix))
        for path in (folder.iterdir() if folder.is_dir() else ())
        if path.name.startswith(prefix) and path.name.removeprefix(prefix).isdigit()
    ]
    return f"{prefix}{max(numbers, default=0) + 1}"


def new_run(  # noqa: PLR0913 -- the run's job, notes, first state, messages and caps
    workspace: Workspace,
    receipt: int,
    *,
    job: RunJob,
    notes: str,
    at: datetime,
    caps: RunCaps | None = None,
    state: RunState = "queued",
    messages: list[str] | None = None,
) -> RunRecord:
    """An order's run, numbered after its last."""
    with OrderStore(workspace).lock(receipt):
        folder = workspace.order_dir(receipt) / layout.ORDER_RUNS_DIR
        record = RunRecord(
            id=next_run_id(folder, f"{receipt}-"),
            receipt=receipt,
            job=job,
            notes=notes,
            queued_at=at,
            state=state,
            messages=messages or [],
            caps=caps,
        )
        save_run(workspace, record)
        return record


def _read_all(folder: Path) -> list[RunRecord]:
    found: list[RunRecord] = []
    for path in folder.glob(f"*/{RUN_FILE}"):
        try:
            found.append(RunRecord.model_validate_json(read_bytes_retrying(path)))
        except (OSError, ValidationError):
            continue
    return found


def _sorted(records: list[RunRecord], mine: Callable[[RunRecord], bool]) -> list[RunRecord]:
    return sorted((r for r in records if mine(r)), key=lambda record: run_number(record.id))
