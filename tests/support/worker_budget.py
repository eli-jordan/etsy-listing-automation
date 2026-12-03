"""How many xdist workers `-n auto` starts: as many as the machine can spare now.

xdist's own `auto` starts one worker per core. That is right on an idle
machine and wrong on a busy one. When several agents run `poe check` at
once, each run starts a worker per core. The cores are oversubscribed many
times over, the workers (up to ~1.5 GB each with a browser) exhaust memory,
and the machine swaps until every run crawls. So `auto` counts what is free
when the run starts:

* CPU: logical cores minus the cores already busy (load average, or on
  Windows a short sample of system CPU time).
* Memory: available physical memory, less a reserve for everything else,
  divided by a per-worker allowance.

The run gets the smaller of the two, at least one and at most one per core.
When a probe is unsupported or fails, that limit is skipped. A machine we
cannot measure is treated as idle, which is xdist's own behaviour.

``PYTEST_XDIST_AUTO_NUM_WORKERS`` (xdist's own override) still wins, and
an explicit ``-n 4`` never reaches here.
"""

from __future__ import annotations

import ctypes
import math
import os
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

OVERRIDE_ENV_VAR = "PYTEST_XDIST_AUTO_NUM_WORKERS"

GIB = 1024**3
WORKER_MEMORY_BYTES = 1 * GIB
"""Allowance per worker. Most workers settle at 200-600 MB, but the ones that
drive a browser or render goldens reach ~1.5 GB, and worksteal can put
several of those on the machine at once."""
RESERVED_MEMORY_BYTES = 2 * GIB
"""Left for the controller, the OS and whatever else is running."""
CPU_SAMPLE_SECONDS = 0.5


@dataclass(frozen=True)
class Resources:
    cores: int
    busy_cores: float | None
    """Cores' worth of CPU already in use; None when unmeasurable."""
    available_memory: int | None
    """Bytes of physical memory available; None when unmeasurable."""


@dataclass(frozen=True)
class Budget:
    workers: int
    reason: str


def plan(resources: Resources) -> Budget:
    """The worker count for these resources, and why: pure, for the tests."""
    cores = max(1, resources.cores)
    limits = {"cores": cores}
    if resources.busy_cores is not None:
        limits["idle cores"] = math.floor(cores - resources.busy_cores + 0.5)
    if resources.available_memory is not None:
        spare = resources.available_memory - RESERVED_MEMORY_BYTES
        limits["free memory"] = spare // WORKER_MEMORY_BYTES
    bound_by = min(limits, key=lambda name: limits[name])
    workers = max(1, min(cores, limits[bound_by]))
    return Budget(workers, f"{workers} of {cores} cores, bound by {bound_by}{_describe(resources)}")


def _describe(resources: Resources) -> str:
    parts = []
    if resources.busy_cores is not None:
        parts.append(f"{resources.busy_cores:.1f} cores busy")
    if resources.available_memory is not None:
        parts.append(f"{resources.available_memory / GIB:.1f} GiB free")
    return f" ({', '.join(parts)})" if parts else ""


def budget() -> Budget:
    """Workers for a run starting now; the override env var wins."""
    override = os.environ.get(OVERRIDE_ENV_VAR, "").strip()
    if override.isdigit() and int(override) > 0:
        return Budget(int(override), f"{override} from {OVERRIDE_ENV_VAR}")
    return plan(measure())


def measure() -> Resources:
    return Resources(
        cores=os.cpu_count() or 1,
        busy_cores=_guard(_busy_cores),
        available_memory=_guard(_available_memory),
    )


def _guard[T](probe: Callable[[], T | None]) -> T | None:
    """A failed probe means no limit from it, never a failed test run."""
    try:
        return probe()
    except (OSError, ValueError, AttributeError):
        return None


def _busy_cores() -> float | None:
    if sys.platform == "win32":
        return _windows_busy_fraction() * (os.cpu_count() or 1)
    return os.getloadavg()[0]


def _available_memory() -> int | None:
    if sys.platform == "win32":
        return _windows_available_memory()
    meminfo = Path("/proc/meminfo")
    if not meminfo.is_file():
        return None  # macOS: no cheap probe, so CPU alone bounds the run
    for line in meminfo.read_text().splitlines():
        name, _, value = line.partition(":")
        if name == "MemAvailable":
            return int(value.split()[0]) * 1024
    return None


class _FileTime(ctypes.Structure):
    _fields_ = [("low", ctypes.c_uint32), ("high", ctypes.c_uint32)]

    def ticks(self) -> int:
        return (int(self.high) << 32) | int(self.low)


def _windows_cpu_times() -> tuple[int, int]:
    """(idle, total) 100 ns ticks since boot, summed over every core."""
    idle, kernel, user = _FileTime(), _FileTime(), _FileTime()
    kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined,unused-ignore]  # -- windll exists only in Windows stubs
    if not kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)):
        raise OSError("GetSystemTimes failed")
    # Kernel time includes idle time.
    return idle.ticks(), kernel.ticks() + user.ticks()


def _windows_busy_fraction() -> float:
    idle_before, total_before = _windows_cpu_times()
    time.sleep(CPU_SAMPLE_SECONDS)
    idle_after, total_after = _windows_cpu_times()
    total = total_after - total_before
    if total <= 0:
        raise ValueError("no CPU time elapsed")
    return 1 - (idle_after - idle_before) / total


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_uint32),
        ("dwMemoryLoad", ctypes.c_uint32),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("ullAvailExtendedVirtual", ctypes.c_uint64),
    ]


def _windows_available_memory() -> int:
    status = _MemoryStatusEx()
    status.dwLength = ctypes.sizeof(_MemoryStatusEx)
    kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined,unused-ignore]  # -- windll exists only in Windows stubs
    if not kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        raise OSError("GlobalMemoryStatusEx failed")
    return int(status.ullAvailPhys)
