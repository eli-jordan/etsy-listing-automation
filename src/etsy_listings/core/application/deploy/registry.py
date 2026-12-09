from __future__ import annotations

import queue
import threading
import uuid
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Literal

from etsy_listings.core.application.deploy.events import (
    TERMINAL_PHASES,
    AnyRunEvent,
    ApplyRunPhase,
    PhaseEvent,
    PlanRunPhase,
    RunKind,
    RunPhase,
    RunScope,
)
from etsy_listings.core.application.event_log import EventLog

CancelOutcome = Literal["cancelled", "refused", "missing"]

_WAKE = ""
"""Queued by :meth:`RunRegistry.wake`; never a run id (ids are non-empty),
so :meth:`RunRegistry.drain_and_cancel` finds no run for it and skips it."""


@dataclass(frozen=True, kw_only=True)
class _Publishes:
    publish: bool = False


@dataclass(frozen=True)
class ListingPlan(_Publishes):
    listings: tuple[str, ...]


@dataclass(frozen=True)
class WorkspacePlan(_Publishes):
    listings: tuple[str, ...]


@dataclass(frozen=True)
class ListingApply(_Publishes):
    listings: tuple[str, ...]
    expect: Mapping[str, str]


@dataclass(frozen=True)
class WorkspaceApply(_Publishes):
    listings: tuple[str, ...]
    expect: Mapping[str, str]
    reviewed_run_id: str


@dataclass(frozen=True)
class BatchPlan(_Publishes):
    batch_id: str
    listings: tuple[str, ...]


@dataclass(frozen=True)
class BatchApply(_Publishes):
    batch_id: str
    listings: tuple[str, ...]
    expect: Mapping[str, str]
    reviewed_run_id: str


RunCommand = ListingPlan | WorkspacePlan | BatchPlan | ListingApply | WorkspaceApply | BatchApply
ReviewedApply = WorkspaceApply | BatchApply
"""An apply that must repeat a reviewed plan of its own scope (``review``)."""


@dataclass
class PlanRunState:
    phase: PlanRunPhase = "queued"
    cancel_requested: bool = False


@dataclass
class ApplyRunState:
    phase: ApplyRunPhase = "queued"


@dataclass(eq=False)
class Run(EventLog[AnyRunEvent]):
    id: str
    command: RunCommand
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    seen: bool = False
    _state: PlanRunState | ApplyRunState = field(init=False, repr=False)

    def __post_init__(self) -> None:
        """The ``queued`` phase is the first event, so a stream read from 0
        sees one history however early it connects."""

        self._state = (
            PlanRunState()
            if isinstance(self.command, ListingPlan | WorkspacePlan | BatchPlan)
            else ApplyRunState()
        )
        self.events.append(PhaseEvent(id=1, phase="queued"))

    @property
    def kind(self) -> RunKind:
        return (
            "plan" if isinstance(self.command, ListingPlan | WorkspacePlan | BatchPlan) else "apply"
        )

    @property
    def scope(self) -> RunScope:
        if isinstance(self.command, WorkspacePlan | WorkspaceApply):
            return "workspace"
        if isinstance(self.command, BatchPlan | BatchApply):
            return "batch"
        return "listings"

    @property
    def batch_id(self) -> str | None:
        return self.command.batch_id if isinstance(self.command, BatchPlan | BatchApply) else None

    @property
    def listings(self) -> tuple[str, ...]:
        return self.command.listings

    @property
    def expect(self) -> Mapping[str, str] | None:
        if isinstance(self.command, ListingApply | WorkspaceApply | BatchApply):
            return self.command.expect
        return None

    @property
    def publish(self) -> bool:
        return self.command.publish

    @property
    def reviewed_run_id(self) -> str | None:
        if isinstance(self.command, WorkspaceApply | BatchApply):
            return self.command.reviewed_run_id
        return None

    @property
    def phase(self) -> RunPhase:
        return self._state.phase

    @property
    def plan_phase(self) -> PlanRunPhase:
        if not isinstance(self._state, PlanRunState):
            raise TypeError("an apply run has no plan phase")
        return self._state.phase

    @property
    def apply_phase(self) -> ApplyRunPhase:
        if not isinstance(self._state, ApplyRunState):
            raise TypeError("a plan run has no apply phase")
        return self._state.phase

    @property
    def cancel_requested(self) -> bool:
        return self._state.cancel_requested if isinstance(self._state, PlanRunState) else False

    @property
    def finished(self) -> bool:
        return self.phase in TERMINAL_PHASES

    def transition_plan(self, phase: PlanRunPhase) -> None:
        if not isinstance(self._state, PlanRunState):
            raise TypeError("an apply run cannot enter a plan phase")
        with self.condition:
            self._state.phase = phase
            self._append_locked(lambda i: PhaseEvent(id=i, phase=phase))

    def transition_apply(self, phase: ApplyRunPhase) -> None:
        if not isinstance(self._state, ApplyRunState):
            raise TypeError("a plan run cannot enter an apply phase")
        with self.condition:
            self._state.phase = phase
            self._append_locked(lambda i: PhaseEvent(id=i, phase=phase))

    def request_cancel(self) -> None:
        if not isinstance(self._state, PlanRunState):
            raise TypeError("an apply run cannot be cancelled")
        self._state.cancel_requested = True

    def mark_seen(self) -> None:
        with self.condition:
            self.seen = True


def abandon(run: Run) -> None:
    if run.phase in TERMINAL_PHASES:
        return
    if run.kind == "plan":
        run.transition_plan("cancelled")
    else:
        run.transition_apply("failed")


@dataclass(frozen=True)
class Conflict:
    active_run: str


@dataclass
class RunRegistry:
    _lock: threading.Lock = field(default_factory=threading.Lock)
    _runs: dict[str, Run] = field(default_factory=dict)
    _holder: dict[str, str] = field(default_factory=dict)
    _workspace_holder: str | None = None
    _batch_holder: dict[str, str] = field(default_factory=dict)
    _queue: queue.Queue[str] = field(default_factory=queue.Queue)
    _id_source: Callable[[], str] = field(default=lambda: uuid.uuid4().hex)

    def create(self, command: RunCommand) -> Run | Conflict:
        with self._lock:
            blocking = self._blocking_run(command)
            if blocking is not None:
                return Conflict(active_run=blocking.id)
            run = Run(id=self._id_source(), command=command)
            self._runs[run.id] = run
            if run.scope == "workspace":
                self._workspace_holder = run.id
            elif run.batch_id is not None:
                self._batch_holder[run.batch_id] = run.id
            else:
                for name in run.listings:
                    self._holder[name] = run.id
            self._queue.put(run.id)
            return run

    def _blocking_run(self, command: RunCommand) -> Run | None:
        blocking = self._active(self._workspace_holder or "")
        if blocking is not None:
            return blocking
        if isinstance(command, WorkspacePlan | WorkspaceApply):
            holder_ids: Iterable[str] = [*self._holder.values(), *self._batch_holder.values()]
            return next((run for run in map(self._active, holder_ids) if run is not None), None)
        wanted = set(command.listings)
        holder_ids = [
            *(self._holder.get(name, "") for name in command.listings),
            *self._batch_holder.values(),
        ]
        return next(
            (
                run
                for run in map(self._active, holder_ids)
                if run is not None and wanted.intersection(run.listings)
            ),
            None,
        )

    def _active(self, run_id: str) -> Run | None:
        run = self._runs.get(run_id)
        return run if run is not None and run.phase not in TERMINAL_PHASES else None

    def get(self, run_id: str) -> Run | None:
        with self._lock:
            return self._runs.get(run_id)

    def all_runs(self) -> list[Run]:
        with self._lock:
            return list(self._runs.values())

    def for_listing(self, name: str) -> Run | None:
        with self._lock:
            return self._runs.get(self._holder.get(name, ""))

    def for_workspace(self) -> Run | None:
        with self._lock:
            return self._runs.get(self._workspace_holder or "")

    def for_batch(self, batch_id: str) -> Run | None:
        with self._lock:
            return self._runs.get(self._batch_holder.get(batch_id, ""))

    def for_scope(self, scope: RunScope) -> list[Run]:
        with self._lock:
            return [run for run in self._runs.values() if run.scope == scope]

    def dequeue(self, *, timeout: float) -> str | None:
        """``None`` on a timeout or a :meth:`wake`, so the worker can notice a
        stop."""
        try:
            run_id = self._queue.get(timeout=timeout)
        except queue.Empty:
            return None
        return None if run_id == _WAKE else run_id

    def wake(self) -> None:
        self._queue.put(_WAKE)

    def drain_and_cancel(self) -> None:
        while True:
            try:
                run_id = self._queue.get_nowait()
            except queue.Empty:
                return
            run = self.get(run_id)
            if run is not None:
                abandon(run)

    def cancel(self, run_id: str) -> CancelOutcome:
        """A running plan stops at its next boundary, in the worker."""
        run = self.get(run_id)
        if run is None:
            return "missing"
        if run.kind == "apply" or run.phase in TERMINAL_PHASES:
            return "refused"
        run.request_cancel()
        if run.phase == "queued":
            run.transition_plan("cancelled")
        return "cancelled"
