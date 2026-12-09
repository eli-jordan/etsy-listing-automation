"""A background coordinator's one daemon thread: woken through ``_condition``, stopped once,
and idle when it has nothing left to do."""

from __future__ import annotations

import threading


class Worker:
    def __init__(self, name: str) -> None:
        self._name = name
        self._condition = threading.Condition()
        self._stopping = False
        self._idle = threading.Event()
        self._idle.set()
        self._thread: threading.Thread | None = None

    def _start_thread(self) -> None:
        self._thread = threading.Thread(target=self._loop, name=self._name, daemon=True)
        self._thread.start()

    def stop(self, *, timeout: float = 10.0) -> None:
        """Work outlasting ``timeout`` is abandoned with the daemon thread."""
        with self._condition:
            self._stopping = True
            self._drop_queued_locked()
            self._condition.notify_all()
        if self._thread is not None:
            self._thread.join(timeout=timeout)

    def wait_idle(self, *, timeout: float) -> bool:
        return self._idle.wait(timeout)

    def _drop_queued_locked(self) -> None:
        """What a stop leaves undone, dropped as it stops."""

    def _loop(self) -> None:
        raise NotImplementedError
