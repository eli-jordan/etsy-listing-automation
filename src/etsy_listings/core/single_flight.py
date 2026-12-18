"""Concurrent callers asking for the same key share one computation that started after they all
arrived, so coalescing never hands anyone an answer older than their own call."""

from __future__ import annotations

import threading
from collections.abc import Callable, Hashable
from dataclasses import dataclass, field

_INTERRUPTED = RuntimeError("the shared computation was interrupted")


@dataclass
class _Flight[V]:
    done: threading.Event = field(default_factory=threading.Event)
    value: V | None = None
    error: BaseException | None = None

    def result(self) -> V:
        self.done.wait()
        if self.error is not None:
            raise self.error
        return self.value  # type: ignore[return-value]  # -- set before done, V may be None


class SingleFlight[K: Hashable, V]:
    """At most one computation runs per key. A caller arriving while one runs cannot use its
    answer, which may predate the caller's own view of the files, so it joins the next one,
    which starts when the running one ends. Fifteen simultaneous callers cost two runs."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._running: dict[K, _Flight[V]] = {}
        self._next: dict[K, _Flight[V]] = {}

    def run(self, key: K, compute: Callable[[], V]) -> V:
        with self._lock:
            flight, leads, ahead = self._join_locked(key)
        if not leads:
            return flight.result()
        flight.error = _INTERRUPTED
        try:
            if ahead is not None:
                ahead.done.wait()
                with self._lock:
                    del self._next[key]
                    self._running[key] = flight
            try:
                flight.value, flight.error = compute(), None
            except Exception as exc:  # noqa: BLE001 -- handed to every caller of this flight
                flight.error = exc
        finally:
            with self._lock:
                self._land_locked(key, flight)
            flight.done.set()
        return flight.result()

    def _land_locked(self, key: K, flight: _Flight[V]) -> None:
        """Interrupted while waiting its turn, ``flight`` is still the next one."""
        for flights in (self._running, self._next):
            if flights.get(key) is flight:
                del flights[key]

    def _join_locked(self, key: K) -> tuple[_Flight[V], bool, _Flight[V] | None]:
        waiting = self._next.get(key)
        if waiting is not None:
            return waiting, False, None
        flight: _Flight[V] = _Flight()
        ahead = self._running.get(key)
        if ahead is None:
            self._running[key] = flight
        else:
            self._next[key] = flight
        return flight, True, ahead
