"""`SingleFlight`: callers that arrive together share one computation, and none is handed an
answer from a computation that started before it arrived."""

from __future__ import annotations

import threading
from collections.abc import Callable

import pytest

from etsy_listings.core.single_flight import SingleFlight

WAIT = 10


class _Gated:
    """A computation that counts its starts and holds the first one until released."""

    def __init__(self) -> None:
        self.starts = 0
        self.first_started = threading.Event()
        self.release = threading.Event()
        self._lock = threading.Lock()

    def __call__(self) -> int:
        with self._lock:
            self.starts += 1
            started = self.starts
        if started == 1:
            self.first_started.set()
            assert self.release.wait(WAIT)
        return started


def _in_threads(count: int, call: Callable[[], int]) -> tuple[list[threading.Thread], list[int]]:
    results: list[int] = []
    threads = [threading.Thread(target=lambda: results.append(call())) for _ in range(count)]
    for thread in threads:
        thread.start()
    return threads, results


def _join(threads: list[threading.Thread]) -> None:
    for thread in threads:
        thread.join(WAIT)
        assert not thread.is_alive()


def test_sequential_calls_each_compute_afresh() -> None:
    flights: SingleFlight[str, int] = SingleFlight()
    answers = iter([1, 2, 3])

    assert [flights.run("root", lambda: next(answers)) for _ in range(3)] == [1, 2, 3]


def _counting_joins(flights: SingleFlight[str, int]) -> threading.Semaphore:
    joined = threading.Semaphore(0)
    join = flights._join_locked

    def counted_locked(key: str):  # type: ignore[no-untyped-def]  # -- mirrors the private signature
        answer = join(key)
        joined.release()
        return answer

    flights._join_locked = counted_locked  # type: ignore[method-assign]  # -- observes each caller join
    return joined


def test_callers_arriving_during_a_run_share_the_next_run_not_the_running_one() -> None:
    flights: SingleFlight[str, int] = SingleFlight()
    joined = _counting_joins(flights)
    compute = _Gated()
    first, first_result = _in_threads(1, lambda: flights.run("root", compute))
    assert compute.first_started.wait(WAIT)

    late, late_results = _in_threads(5, lambda: flights.run("root", compute))
    for _ in range(6):
        assert joined.acquire(timeout=WAIT)
    compute.release.set()
    _join(first + late)

    assert compute.starts == 2
    assert first_result == [1]
    assert late_results == [2] * 5


def test_different_keys_do_not_wait_for_each_other() -> None:
    flights: SingleFlight[str, int] = SingleFlight()
    compute = _Gated()
    first, _ = _in_threads(1, lambda: flights.run("one", compute))
    assert compute.first_started.wait(WAIT)

    assert flights.run("two", lambda: 42) == 42

    compute.release.set()
    _join(first)


def test_a_failure_reaches_every_caller_of_that_run_and_the_next_call_retries() -> None:
    flights: SingleFlight[str, int] = SingleFlight()
    release = threading.Event()
    started = threading.Event()

    def failing() -> int:
        started.set()
        assert release.wait(WAIT)
        raise ValueError("unreadable")

    errors: list[BaseException] = []

    def call(compute: Callable[[], int]) -> None:
        try:
            flights.run("root", compute)
        except ValueError as exc:
            errors.append(exc)

    leader = threading.Thread(target=call, args=(failing,))
    leader.start()
    assert started.wait(WAIT)
    followers = [threading.Thread(target=call, args=(failing,)) for _ in range(3)]
    for follower in followers:
        follower.start()
    release.set()
    _join([leader, *followers])

    assert len(errors) == 4
    assert flights.run("root", lambda: 7) == 7


def test_an_interrupted_run_is_an_error_for_its_waiters() -> None:
    flights: SingleFlight[str, int] = SingleFlight()

    def interrupted() -> int:
        raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        flights.run("root", interrupted)
    assert flights.run("root", lambda: 1) == 1


class _InterruptsFirstWait(threading.Event):
    """The running flight's ``done``: the first wait on it, the next caller's, is interrupted
    once ``interrupt`` is set."""

    def __init__(self, interrupt: threading.Event) -> None:
        super().__init__()
        self._interrupt = interrupt
        self._interrupted = False

    def wait(self, timeout: float | None = None) -> bool:
        if not self._interrupted:
            self._interrupted = True
            assert self._interrupt.wait(WAIT)
            raise KeyboardInterrupt
        return super().wait(timeout)


def test_a_caller_interrupted_while_waiting_its_turn_releases_its_followers_and_the_key() -> None:
    flights: SingleFlight[str, int] = SingleFlight()
    joined = _counting_joins(flights)
    compute = _Gated()
    first, first_result = _in_threads(1, lambda: flights.run("root", compute))
    assert compute.first_started.wait(WAIT)
    follower_joined = threading.Event()
    flights._running["root"].done = _InterruptsFirstWait(follower_joined)
    outcomes: list[BaseException | int] = []

    def run_and_record() -> None:
        try:
            outcomes.append(flights.run("root", lambda: 99))
        except BaseException as exc:  # noqa: BLE001 -- the test records what each caller met
            outcomes.append(exc)

    interrupted = threading.Thread(target=run_and_record)
    interrupted.start()
    assert joined.acquire(timeout=WAIT)
    assert joined.acquire(timeout=WAIT)
    follower = threading.Thread(target=run_and_record)
    follower.start()
    assert joined.acquire(timeout=WAIT)
    follower_joined.set()
    _join([interrupted, follower])
    compute.release.set()
    _join(first)

    assert first_result == [1]
    assert sorted(type(outcome).__name__ for outcome in outcomes) == [
        "KeyboardInterrupt",
        "RuntimeError",
    ]
    assert flights.run("root", lambda: 7) == 7
