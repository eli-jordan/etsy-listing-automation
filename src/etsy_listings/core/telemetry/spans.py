"""``span`` times a block as an event of its own; ``tally`` adds a short, repeated step to the
span around it. Both cost a global read and nothing else while nothing records."""

from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar, Token
from functools import wraps
from typing import Any, Self

from etsy_listings.core.telemetry.recorder import Device, Event, Recorder


class _Active:
    recorder: Recorder | None = None


_current: ContextVar[Span | None] = ContextVar("telemetry_span", default=None)
"""A thread pool starts with an empty context: submit ``copy_context().run`` to keep the link."""


def active() -> Recorder | None:
    return _Active.recorder


def record(event: Event) -> None:
    if (recorder := _Active.recorder) is not None:
        recorder.put(event)


@contextmanager
def recording(recorder: Recorder) -> Iterator[Recorder]:
    recorder.start()
    _Active.recorder = recorder
    try:
        yield recorder
    finally:
        _Active.recorder = None
        recorder.stop()


class Span:
    __slots__ = (
        "_recorder",
        "_started",
        "_tallies",
        "_token",
        "attributes",
        "device",
        "id",
        "kind",
        "name",
        "parent_id",
        "session_id",
        "trace_id",
        "view_id",
    )

    def __init__(self, kind: str, name: str, attributes: dict[str, Any]) -> None:
        self.kind = kind
        self.name = name
        self.attributes = attributes
        self.id = self.trace_id = ""
        self.parent_id: str | None = None
        self.session_id: str | None = None
        self.view_id: str | None = None
        self.device: Device | None = None
        self._recorder: Recorder | None = None
        self._tallies: dict[str, list[float]] = {}
        self._token: Token[Span | None] | None = None
        self._started = 0.0

    def __enter__(self) -> Self:
        recorder = _Active.recorder
        if recorder is None:
            return self
        self._recorder = recorder
        self.id = self.trace_id = recorder.next_id()
        parent = _current.get()
        if parent is not None:
            self.parent_id = parent.id
            self.trace_id = parent.trace_id
            self.session_id = parent.session_id
            self.view_id = parent.view_id
            self.device = parent.device
        self._token = _current.set(self)
        self._started = time.perf_counter()
        return self

    def __exit__(self, exc_type: type[BaseException] | None, *_: object) -> None:
        if exc_type is not None:
            self.attributes["error"] = exc_type.__name__
        self.finish()
        if self._token is not None:
            _current.reset(self._token)

    def elapsed_ms(self) -> float:
        return (time.perf_counter() - self._started) * 1000

    def add(self, step: str, seconds: float) -> None:
        entry = self._tallies.setdefault(step, [0, 0.0])
        entry[0] += 1
        entry[1] += seconds * 1000

    def finish(self) -> None:
        """Records the span as it stands; a later call does nothing."""
        recorder, self._recorder = self._recorder, None
        if recorder is None:
            return
        duration = self.elapsed_ms()
        for step, (count, spent) in self._tallies.items():
            self.attributes[f"{step}_count"] = count
            self.attributes[f"{step}_ms"] = round(spent, 3)
        recorder.put(
            Event(
                kind=self.kind,
                name=self.name,
                started_at=recorder.wall(self._started),
                duration_ms=round(duration, 3),
                id=self.id,
                trace_id=self.trace_id,
                parent_id=self.parent_id,
                session_id=self.session_id,
                view_id=self.view_id,
                device=self.device,
                attributes=self.attributes,
            )
        )


def span(kind: str, name: str, **attributes: Any) -> Span:
    return Span(kind, name, attributes)


@contextmanager
def tally(step: str) -> Iterator[None]:
    """Adds to the surrounding span's ``<step>_count`` and ``<step>_ms``."""
    current = _current.get()
    if current is None:
        yield
        return
    started = time.perf_counter()
    try:
        yield
    finally:
        current.add(step, time.perf_counter() - started)


def timed[**P, R](name: str) -> Callable[[Callable[P, R]], Callable[P, R]]:
    """Every call of the function is a ``work`` span."""

    def decorate(function: Callable[P, R]) -> Callable[P, R]:
        @wraps(function)
        def call(*args: P.args, **kwargs: P.kwargs) -> R:
            if _Active.recorder is None:
                return function(*args, **kwargs)
            with span("work", name):
                return function(*args, **kwargs)

        return call

    return decorate


def tallied[**P, R](step: str) -> Callable[[Callable[P, R]], Callable[P, R]]:
    """Every call of the function is added to the span it runs in."""

    def decorate(function: Callable[P, R]) -> Callable[P, R]:
        @wraps(function)
        def call(*args: P.args, **kwargs: P.kwargs) -> R:
            if _current.get() is None:
                return function(*args, **kwargs)
            with tally(step):
                return function(*args, **kwargs)

        return call

    return decorate
