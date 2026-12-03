"""A verification run's folder, its state file and the guards every command passes first.

A run lives in ``<temp>/verify-etsy-listings/<run>/``: ``workspace/`` (the throwaway copy),
``home/`` (the user directory the app and CLI see), ``chrome/`` (the browser profile),
``extension/`` (an extension build) and ``evidence/``, which cleanup never removes.
"""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
FIXTURE = REPO / "tests" / "fixtures" / "workspace"
UI = REPO / "src" / "ui"
DIST = UI / "dist"
BUILD_STAMP = DIST / ".verify-stamp"
RUNS = Path(tempfile.gettempdir()) / "verify-etsy-listings"
LIVE_WORKSPACE = Path(r"C:\Users\Admin\naturally-inked-studio-workspace")
RESERVED_PORTS = frozenset({8000, 9000})
REAL_LOCK = RUNS / "real.lock"
"""Names the one live real run: two would share the live Etsy sign-in and the shop."""
UI_SOURCES = ("src", "public", "index.html", "package.json", "package-lock.json", "vite.config.ts")


class RefusedError(RuntimeError):
    """A guard refused: the message says what to change."""


@dataclass
class RunState:
    run: str
    folder: str
    workspace: str
    home: str
    evidence: str
    mode: str = "real"
    """``real`` (the default: real shop, T3, Kittl, Kie and Marigold behind guards) or ``fake``."""
    real_home: str = ""
    """The seller's home, for the real ``t3`` and Marigold; children still get ``home``."""
    t3_project: str = ""
    url: str = ""
    port: int = 0
    server_pid: int = 0
    launcher_pid: int = 0
    browser_pid: int = 0
    cdp_url: str = ""
    extension_dir: str = ""
    build_stamp: str = ""
    started_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    stopped_at: str = ""

    @property
    def path(self) -> Path:
        return Path(self.folder) / "state.json"

    def save(self) -> None:
        self.path.write_bytes(json.dumps(asdict(self), indent=2).encode())


def new_run(name: str | None, *, mode: str = "real") -> RunState:
    run = name or datetime.now().strftime("%Y%m%d-%H%M%S")  # noqa: DTZ005 -- a local-time folder name the reader recognises
    folder = RUNS / run
    if (folder / "state.json").exists():
        raise RefusedError(f"run {run} already exists at {folder}; pick another --run name")
    for sub in ("evidence", "home"):
        (folder / sub).mkdir(parents=True, exist_ok=True)
    state = RunState(
        run=run,
        folder=str(folder),
        workspace=str(folder / "workspace"),
        home=str(folder / "home"),
        evidence=str(folder / "evidence"),
        mode=mode,
        real_home=str(Path.home()),
    )
    state.save()
    return state


def load_run(name: str | None) -> RunState:
    """The named run, else ``$VERIFY_RUN``, else the newest run that is not stopped."""
    name = name or os.environ.get("VERIFY_RUN")
    if name:
        path = RUNS / name / "state.json"
        if not path.exists():
            raise RefusedError(f"no run {name} under {RUNS}")
        return _read(path)
    live = [s for s in (_read(p) for p in RUNS.glob("*/state.json")) if not s.stopped_at]
    if not live:
        raise RefusedError(f"no running verification run under {RUNS}; run `verify.py launch`")
    return max(live, key=lambda s: s.started_at)


def _read(path: Path) -> RunState:
    return RunState(**json.loads(path.read_bytes()))


def refuse_inherited_root() -> None:
    """Agent shells export the seller's live workspace; every command here runs without it."""
    if os.environ.get("ETSY_LISTINGS_ROOT"):
        raise RefusedError(
            "ETSY_LISTINGS_ROOT is set (agent shells point it at the seller's live workspace). "
            "Run every verify.py command as `env -u ETSY_LISTINGS_ROOT uv run python ...`."
        )


def guard_root(root: Path) -> None:
    """The workspace must be a throwaway copy inside this skill's runs folder."""
    resolved = root.resolve()
    live = LIVE_WORKSPACE.resolve()
    if resolved == live or live in resolved.parents or resolved in live.parents:
        raise RefusedError(f"{resolved} is the seller's live workspace; refusing to touch it")
    if RUNS.resolve() not in resolved.parents:
        raise RefusedError(f"{resolved} is not a throwaway copy under {RUNS}; refusing")


def guard_port(port: int) -> None:
    if port in RESERVED_PORTS:
        raise RefusedError(f"port {port} belongs to the seller's app or the orchestrator")


def ui_source_stamp() -> str:
    """A hash of every file the SPA build reads, to tell a stale ``src/ui/dist`` apart."""
    digest = hashlib.sha256()
    for path in _ui_source_files():
        digest.update(path.relative_to(UI).as_posix().encode())
        digest.update(path.read_bytes())
    return digest.hexdigest()[:16]


def _ui_source_files() -> list[Path]:
    found: list[Path] = []
    for name in UI_SOURCES:
        top = UI / name
        found.extend(sorted(top.rglob("*")) if top.is_dir() else [top])
    return [path for path in found if path.is_file()]


def built_stamp() -> str:
    return BUILD_STAMP.read_text(encoding="utf-8").strip() if BUILD_STAMP.exists() else ""
