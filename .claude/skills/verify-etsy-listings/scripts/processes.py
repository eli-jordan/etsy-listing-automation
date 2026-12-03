"""Processes this run started, by PID only: started detached, checked, and stopped as a tree.

Other agents and the seller run node, python and uvicorn on this machine, so nothing here
looks a process up by name.
"""

from __future__ import annotations

import ctypes
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import IO

WINDOWS = sys.platform == "win32"
STILL_ACTIVE = 259
QUERY_LIMITED = 0x1000
DETACHED = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
BREAKAWAY = 0x01000000  # CREATE_BREAKAWAY_FROM_JOB: outlive a `uv run` job object


def spawn_detached(argv: list[str], *, env: dict[str, str], log: IO[bytes], cwd: Path) -> int:
    """Start ``argv`` so it outlives this command; returns its PID."""
    options: dict[str, object] = {"env": env, "stdout": log, "stderr": log, "cwd": cwd}
    if not WINDOWS:
        return subprocess.Popen(argv, start_new_session=True, **options).pid  # type: ignore[call-overload]  # -- Popen's keyword overloads
    try:
        flags = DETACHED | BREAKAWAY
        return subprocess.Popen(argv, creationflags=flags, **options).pid  # type: ignore[call-overload]  # -- as above
    except OSError:
        return subprocess.Popen(argv, creationflags=DETACHED, **options).pid  # type: ignore[call-overload]  # -- as above


def alive(pid: int) -> bool:
    if pid <= 0:
        return False
    if not WINDOWS:
        try:
            os.kill(pid, 0)
        except OSError:
            return False
        return True
    kernel = ctypes.windll.kernel32  # type: ignore[attr-defined]  # -- Windows only
    inherit_handle = 0
    handle = kernel.OpenProcess(QUERY_LIMITED, inherit_handle, pid)
    if not handle:
        return False
    code = ctypes.c_ulong()
    try:
        kernel.GetExitCodeProcess(handle, ctypes.byref(code))
    finally:
        kernel.CloseHandle(handle)
    return code.value == STILL_ACTIVE


def stop_tree(pid: int) -> str:
    """Stop ``pid`` and its children; returns what happened, for the cleanup report."""
    if not alive(pid):
        return f"{pid}: already gone"
    if WINDOWS:
        done = subprocess.run(
            ["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, text=True, check=False
        )
        return f"{pid}: {(done.stdout or done.stderr).strip()}"
    os.killpg(os.getpgid(pid), 15)
    return f"{pid}: SIGTERM sent to its process group"


def listener(port: int) -> int | None:
    """The PID listening on ``127.0.0.1:port``, or None."""
    if WINDOWS:
        out = subprocess.run(
            ["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True, check=False
        ).stdout
        pattern = re.compile(rf"^\s*TCP\s+\S+:{port}\s+\S+\s+LISTENING\s+(\d+)\s*$", re.MULTILINE)
    else:
        out = subprocess.run(
            ["lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN", "-Fp"],
            capture_output=True,
            text=True,
            check=False,
        ).stdout
        pattern = re.compile(r"^p(\d+)$", re.MULTILINE)
    found = pattern.search(out)
    return int(found.group(1)) if found else None
