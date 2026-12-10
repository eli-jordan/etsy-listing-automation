"""A run's event log: events numbered from 1 in the order they were appended, under the
condition the SSE stream waits on, until the run says it is finished."""

from __future__ import annotations

import threading
from collections.abc import Callable
from dataclasses import dataclass, field


@dataclass(eq=False)
class EventLog[E]:
    events: list[E] = field(default_factory=list, kw_only=True)
    condition: threading.Condition = field(
        default_factory=threading.Condition, repr=False, kw_only=True
    )

    @property
    def finished(self) -> bool:
        raise NotImplementedError

    def append(self, make_event: Callable[[int], E]) -> E:
        """``make_event`` takes the number assigned under the lock, so no caller holds a stale
        one."""
        with self.condition:
            return self._append_locked(make_event)

    def _append_locked(self, make_event: Callable[[int], E]) -> E:
        event = make_event(len(self.events) + 1)
        self.events.append(event)
        self.condition.notify_all()
        return event

    def wait_for_events(self, after: int, /, *, timeout: float) -> tuple[list[E], bool]:
        """The events after number ``after``, waiting up to ``timeout`` for one, and whether
        the log is done; the bounded wait lets a caller looping until done notice shutdown."""
        with self.condition:
            pending = self.events[max(after, 0) :]
            if not pending and not self.finished:
                self.condition.wait(timeout=timeout)
                pending = self.events[max(after, 0) :]
            return pending, not pending and self.finished
