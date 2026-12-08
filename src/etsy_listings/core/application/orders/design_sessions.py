"""Seller sessions: the run the design agent opens with ``etsy-listings design session`` when
the seller asks for changes in the owner's thread and no run is open for them (technical
design, *Threads and turns*).

A session is an ``interactive`` run (job ``session`` on an order, ``samples`` on a listing)
the queue never sends. It takes writes under the shop's per-run spend cap, read from its own
ledger, and no version cap, until it closes: when the app sends its next job into the
thread, when the buyer approves, or an hour after its last write. Its order gets one
timeline entry when it closes, with its versions and total cost.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Final

from etsy_listings.core.application.orders import samples
from etsy_listings.core.application.orders.run_budgets import allowed_models, run_budget
from etsy_listings.core.errors import ConflictError
from etsy_listings.core.orders import transitions
from etsy_listings.core.orders.events import AgentRunStep
from etsy_listings.core.orders.model import CustomPart, new_event
from etsy_listings.core.orders.runs import (
    BRIEF_FILE,
    BUDGET_FILE,
    AgentThread,
    RunCaps,
    RunRecord,
    adopted_thread,
    is_samples_run,
    ledger_spend,
    listing_of,
    listing_runs,
    new_run,
    order_runs,
    receipt_of,
    run_dir,
    saved_thread,
    update_run,
)
from etsy_listings.core.orders.store import OrderStore
from etsy_listings.core.workspace.atomic import write_json_atomic
from etsy_listings.core.workspace.workspace import Workspace

IDLE_LIMIT: Final = timedelta(hours=1)
"""A session with no write for this long closes."""

CLOSED_BY_JOB: Final = "Closed: the app sent its next job into the thread."
CLOSED_BY_APPROVAL: Final = "Closed: the buyer approved the design."
CLOSED_IDLE: Final = "Closed after an hour with no changes."
CLOSED_SPENT: Final = "Closed: its budget was spent."

_ORDER_SESSION: Final = (
    "The seller is working on this order's design with you in this thread. Save each version "
    "they ask for with `etsy-listings design add-version`.\n"
)


class SessionRefusedError(ConflictError): ...


def open_session(workspace: Workspace, owner: str, *, at: datetime) -> RunRecord:
    """``design session <receipt|listing>``: the owner's open session, or a new one."""
    if owner.isdigit():
        return _open_order_session(workspace, int(owner), at)
    return _open_samples_session(workspace, owner, at)


def _open_order_session(workspace: Workspace, receipt: int, at: datetime) -> RunRecord:
    store = OrderStore(workspace)
    with store.lock(receipt):
        order = store.require_custom(receipt)
        if _settled_for_session(order):
            raise SessionRefusedError(
                f"order {receipt} is settled (approved or cancelled), so it takes no more design "
                "work"
            )
        runs = order_runs(workspace, receipt)
        if found := _open_one(workspace, runs, at, order):
            return found
        planned = run_budget(workspace, order, models=allowed_models(workspace, order.listing))
        planned["max_versions"] = None
        record = new_run(
            workspace,
            receipt,
            job="session",
            notes="",
            at=at,
            caps=RunCaps.of(planned),
            state="interactive",
        )
        thread = _thread(workspace, record.id, runs)
        record = update_run(workspace, record.id, lambda r: _started(r, at, thread))
        folder = run_dir(workspace, record)
        (folder / BRIEF_FILE).write_bytes(_brief(record).encode("utf-8"))
        write_json_atomic(folder / BUDGET_FILE, planned)
        return record


def _open_samples_session(workspace: Workspace, listing: str, at: datetime) -> RunRecord:
    with samples.lock(workspace, listing):
        runs = listing_runs(workspace, listing)
        if found := _open_one(workspace, runs, at, None):
            return found
        thread = (saved_thread(workspace, runs[-1].id) if runs else None) or adopted_thread(runs)
        ids = (thread.thread_id, thread.link) if thread else (None, None)
        return samples.new_run(
            workspace, listing, state="interactive", at=at, session=True, thread=ids
        )


def _open_one(
    workspace: Workspace, runs: list[RunRecord], at: datetime, order: CustomPart | None
) -> RunRecord | None:
    """The newest session that still takes writes. One whose budget is spent closes, so the
    seller's "carry on" gets a fresh session; others past their time are left to the tick."""
    opened = [r for r in runs if r.state == "interactive" and closed_why(r, order, at) is None]
    for record in opened:
        if _spent(workspace, record) is not None:
            close(workspace, record, at=at, why=CLOSED_SPENT)
    kept = [r for r in opened if _spent(workspace, r) is None]
    return kept[-1] if kept else None


def _thread(workspace: Workspace, run_id: str, runs: list[RunRecord]) -> AgentThread | None:
    return saved_thread(workspace, run_id) or adopted_thread(runs)


def _started(record: RunRecord, at: datetime, thread: AgentThread | None) -> RunRecord:
    update: dict[str, object] = {"started_at": at}
    if thread is not None:
        update |= {"thread_id": thread.thread_id, "link": thread.link}
    return record.model_copy(update=update)


def _brief(record: RunRecord) -> str:
    return (
        "Use the custom-order-design skill.\n"
        "Job: session\n"
        f"Order: {record.receipt}\n"
        f"Run: {record.id}\n"
        f"Read the run with `etsy-listings design context {record.id}` at the start of every "
        "turn and change the order only through `etsy-listings design`.\n"
        f"{_ORDER_SESSION}"
    )


def closed_why(record: RunRecord, order: CustomPart | None, now: datetime) -> str | None:
    """Why the session takes no more writes, or ``None`` while it does. A session opened
    before 2026-12-04 (a job's own ``print-file`` session) keeps its old rule."""
    if order is not None and _settled(record, order):
        return CLOSED_BY_APPROVAL
    last = record.written_at or record.started_at or record.queued_at
    if record.job in ("session", "samples") and now - last >= IDLE_LIMIT:
        return CLOSED_IDLE
    return None


def _settled(record: RunRecord, order: CustomPart) -> bool:
    if record.job == "print-file":
        return transitions.blocked_on(order) != "print_file"
    return _settled_for_session(order)


def _settled_for_session(order: CustomPart) -> bool:
    """Settled, unless a failed print file waits on the seller: a session supplies one."""
    return transitions.design_settled(order) and transitions.blocked_on(order) != "print_file"


class SessionSpentError(ConflictError):
    def __init__(self, record: RunRecord, spent: float, cap: float) -> None:
        super().__init__(
            f"seller session {record.id} has spent ${spent:.2f} of its ${cap:.2f} budget: tell "
            "the seller, and open a fresh session with `etsy-listings design session` if they "
            "say to carry on"
        )


def require_budget(workspace: Workspace, record: RunRecord) -> None:
    """Refuse a write once the session's ledger is past its spend cap."""
    spent = _spent(workspace, record)
    if spent is not None and record.caps is not None:
        raise SessionSpentError(record, spent, record.caps.max_spend)


def _spent(workspace: Workspace, record: RunRecord) -> float | None:
    """What the session spent once it is past its cap; ``None`` while within it."""
    if record.state != "interactive" or record.caps is None:
        return None
    spent = ledger_spend(workspace, record.id)
    return spent if spent > record.caps.max_spend else None


def close_open(workspace: Workspace, run_id: str, *, at: datetime) -> None:
    """The app sent ``run_id`` into its owner's thread: the owner's open sessions close."""
    if is_samples_run(run_id):
        runs = listing_runs(workspace, listing_of(run_id))
    else:
        runs = order_runs(workspace, receipt_of(run_id))
    for record in runs:
        if record.state == "interactive" and record.id != run_id:
            close(workspace, record, at=at, why=CLOSED_BY_JOB)


def close_finished(workspace: Workspace, *, now: datetime) -> None:
    """The ``design_runs`` job: close the sessions whose buyer approved or that sat idle an
    hour."""
    for order in OrderStore(workspace).all_custom():
        _close_finished(workspace, order_runs(workspace, order.receipt), order, now)
    for name in workspace.listing_directory_names():
        _close_finished(workspace, listing_runs(workspace, name), None, now)


def _close_finished(
    workspace: Workspace, runs: list[RunRecord], order: CustomPart | None, now: datetime
) -> None:
    for record in runs:
        why = closed_why(record, order, now) if record.state == "interactive" else None
        if why is not None:
            close(workspace, record, at=now, why=why)


def close(workspace: Workspace, record: RunRecord, *, at: datetime, why: str) -> None:
    """End the session as ``finished`` with its ledger's spend; an order's gets its timeline
    entry."""
    spend = ledger_spend(workspace, record.id)
    if record.receipt is None:
        samples.end_run(
            workspace,
            record.id,
            state="finished",
            at=at,
            summary=why,
            spend=spend,
            error=None,
            ending=frozenset({"interactive"}),
        )
        return
    store = OrderStore(workspace)
    with store.lock(record.receipt):
        ended = {"state": "finished", "ended_at": at, "summary": why, "spend": spend}
        closing: list[RunRecord] = []

        def end(fresh: RunRecord) -> RunRecord:
            if fresh.state != "interactive":
                return fresh
            closing.append(fresh.model_copy(update=ended))
            return closing[-1]

        update_run(workspace, record.id, end)
        if closing:
            store.append(record.receipt, new_event(_entry(closing[-1]), at))


def _entry(record: RunRecord) -> AgentRunStep:
    return AgentRunStep(
        run=record.id,
        job=record.job,
        outcome="completed",
        thread=record.thread_id,
        link=record.link,
        summary=record.summary,
        spend=record.spend,
        versions=list(record.versions),
        log=[line.text for line in record.log] or None,
    )
