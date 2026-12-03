from __future__ import annotations

import pytest

from tests.support import worker_budget
from tests.support.worker_budget import GIB, Resources, budget, plan


def test_an_idle_machine_gets_a_worker_per_core() -> None:
    chosen = plan(Resources(cores=10, busy_cores=0.3, available_memory=32 * GIB))
    assert chosen.workers == 10
    assert "bound by cores" in chosen.reason


def test_busy_cores_are_left_to_whoever_is_using_them() -> None:
    chosen = plan(Resources(cores=10, busy_cores=6.2, available_memory=32 * GIB))
    assert chosen.workers == 4
    assert "bound by idle cores" in chosen.reason


def test_memory_caps_the_workers_after_a_reserve() -> None:
    # 2 GiB reserved, then 1 GiB a worker.
    chosen = plan(Resources(cores=10, busy_cores=0.0, available_memory=5 * GIB + GIB // 2))
    assert chosen.workers == 3
    assert "bound by free memory" in chosen.reason


def test_a_swamped_machine_still_runs_one_worker() -> None:
    chosen = plan(Resources(cores=10, busy_cores=14.0, available_memory=GIB))
    assert chosen.workers == 1


def test_an_unmeasurable_machine_is_treated_as_idle() -> None:
    chosen = plan(Resources(cores=8, busy_cores=None, available_memory=None))
    assert chosen.workers == 8
    assert chosen.reason == "8 of 8 cores, bound by cores"


def test_the_xdist_override_wins(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(worker_budget.OVERRIDE_ENV_VAR, "3")
    monkeypatch.setattr(worker_budget, "measure", _fail)
    assert budget().workers == 3


def test_the_probes_measure_this_machine_without_failing() -> None:
    measured = worker_budget.measure()
    assert measured.cores >= 1
    assert measured.busy_cores is None or measured.busy_cores >= 0
    assert measured.available_memory is None or measured.available_memory > 0


def _fail() -> Resources:
    raise AssertionError("measured despite the override")
