"""Design runs on disk, an order's and a listing's samples' alike: one ``run.json`` per
run folder, and the owner's one T3 thread in ``thread.json`` beside them (technical
design, *Orders › Where they live*, *Threads and turns*).

An order's run is ``.state/orders/<receipt>/runs/<receipt>-<n>/``; a samples run is
``listings/<name>/samples/runs/samples-<name>-<n>/``. ``run.json`` is the run's state,
which the queue is rebuilt from at start, and the caps the server enforces; the folder
also holds the brief the agent was given and ``budget.json``, the skill's copy of the
budget. Every write is under the owner's lock (the order's, or the listing's), so the UI
server stays the only writer (ADR-0065).
"""

from __future__ import annotations

import json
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

RunJob = Literal["photo-check", "generate", "edit", "classify", "samples", "print-file", "session"]
"""``samples`` runs belong to a listing, not an order (``application/orders/samples.py``).
``print-file`` fixes a blocked order's print file. ``session`` is a seller session on an
order; a listing's is a ``samples`` run in the ``interactive`` state."""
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
"""``interactive``: a seller session the agent opened in the owner's thread with ``design
session`` (before 2026-12-04, one the seller opened from the order page). The queue never
sends it; it takes writes until it closes (``application/orders/design_sessions.py``)."""
ACTIVE: Final[frozenset[RunState]] = frozenset({"queued", "running", "asking"})
"""An order with a run in one of these has its design work in hand; ``asking`` waits on the
seller in the run's T3 thread."""

RUN_FILE: Final = "run.json"
THREAD_FILE: Final = "thread.json"
"""The owner's T3 thread, in its runs folder."""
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
    max_versions: int | None
    """``None`` for a seller session, which has no version cap."""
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
    """The thread the run's turn went into: its owner's (a run from before 2026-12-04 had
    a thread of its own)."""
    link: str | None = None
    sent_at: datetime | None = None
    """When the app sent the run's turn into the thread; a restart watches a sent run
    again rather than sending it twice."""
    context_read_at: datetime | None = None
    """When the agent last read ``design context``: a sample saved after it refuses the
    run's proof, which would show its old inputs."""
    written_at: datetime | None = None
    """The run's last write; a seller session closes an hour after it."""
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
    """When a run that stopped to ask first wrote again: the seller answered in the thread
    and the agent carried on."""
    summary: str | None = None
    """What ``design finish`` said; while ``asking``, the question."""
    spend: float | None = None
    error: str | None = None
    caps: RunCaps | None = None
    """``None`` on a run saved before caps moved here: today's shop budget applies."""

    @property
    def order_receipt(self) -> int:
        if self.receipt is None:
            raise RunMissingError(self.id)
        return self.receipt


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


class AgentThread(BaseModel):
    """The owner's one T3 thread, which every design run of its is sent into."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    thread_id: str
    link: str | None = None
    started_at: datetime | None = None
    """``None`` for a thread adopted from a run that started it before 2026-12-04."""


def saved_thread(workspace: Workspace, run_id: str) -> AgentThread | None:
    """The thread saved for the run's owner; ``None`` before its first job (or 2026-12-04)."""
    return _read_thread(run_dir(workspace, run_id).parent)


def save_thread(workspace: Workspace, run_id: str, thread: AgentThread) -> None:
    """Under the owner's lock, which the caller holds."""
    folder = run_dir(workspace, run_id).parent
    write_json_atomic(folder / THREAD_FILE, thread.model_dump(mode="json"))


def adopted_thread(records: list[RunRecord]) -> AgentThread | None:
    """The thread an owner from before 2026-12-04 takes: its newest run's."""
    newest = next((r for r in reversed(records) if r.thread_id), None)
    if newest is None or newest.thread_id is None:
        return None
    return AgentThread(thread_id=newest.thread_id, link=newest.link)


def order_thread(workspace: Workspace, receipt: int) -> AgentThread | None:
    """The thread the order page links to: the saved one, else the one it will adopt."""
    folder = workspace.order_dir(receipt) / layout.ORDER_RUNS_DIR
    return _read_thread(folder) or adopted_thread(order_runs(workspace, receipt))


def save_order_thread(workspace: Workspace, receipt: int, thread: AgentThread) -> None:
    """The order's one thread, started by a job with no run (a reply's reading turn) or
    carried over by the orders migration; under the order's lock, which the caller holds."""
    folder = workspace.order_dir(receipt) / layout.ORDER_RUNS_DIR
    folder.mkdir(parents=True, exist_ok=True)
    write_json_atomic(folder / THREAD_FILE, thread.model_dump(mode="json"))


def listing_thread(workspace: Workspace, listing: str) -> AgentThread | None:
    """The thread the samples panel links to: the saved one, else the one it will adopt."""
    folder = workspace.listing_samples_dir(listing) / SAMPLES_RUNS_DIR
    return _read_thread(folder) or adopted_thread(listing_runs(workspace, listing))


def _read_thread(folder: Path) -> AgentThread | None:
    try:
        return AgentThread.model_validate_json(read_bytes_retrying(folder / THREAD_FILE))
    except (OSError, ValidationError):
        return None


def ledger_spend(workspace: Workspace, run_id: str) -> float:
    """US dollars the run's ``ledger.jsonl`` holds: what the skill's helper reserved, less
    what it refunded, as its ``spend`` command counts it."""
    entries = _ledger_entries(run_dir(workspace, run_id) / LEDGER_FILE)
    failed = {e.get("id") for e in entries if e.get("state") == "failed"}
    kept = [e for e in entries if e.get("state") == "reserved" and e.get("id") not in failed]
    return round(sum(_cost(e.get("cost")) for e in kept), 2)


def _ledger_entries(path: Path) -> list[dict[str, object]]:
    try:
        lines = read_bytes_retrying(path).splitlines()
    except OSError:
        return []
    entries = [_entry(line) for line in lines]
    return [e for e in entries if e is not None]


def _entry(line: bytes) -> dict[str, object] | None:
    try:
        entry = json.loads(line)
    except ValueError:
        return None
    return entry if isinstance(entry, dict) else None


def _cost(value: object) -> float:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else 0.0


def output_text(output: JsonValue, key: str) -> str | None:
    """The text a run's end (what ``design finish`` said) gives under ``key``, or ``None``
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
