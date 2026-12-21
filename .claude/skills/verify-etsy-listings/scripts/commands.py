"""What each verify.py command does."""

from __future__ import annotations

import argparse
import importlib.util
import json
import os
import shutil
import stat
import subprocess
import sys
import time
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import processes
from runs import (
    BUILD_STAMP,
    DIST,
    REAL_LOCK,
    REPO,
    UI,
    RefusedError,
    RunState,
    built_stamp,
    guard_port,
    guard_root,
    load_run,
    new_run,
    refuse_inherited_root,
    ui_source_stamp,
)

import browser

SERVE = Path(__file__).with_name("serve.py")
CLI_ENTRY = Path(__file__).with_name("cli_entry.py")
SECRET_PREFIXES = ("ETSY_", "PRINTIFY_", "KIE_", "KITTL_", "T3_")
READY_SECONDS = 180


def dispatch(args: argparse.Namespace) -> int:
    refuse_inherited_root()
    if args.command == "launch":
        return launch(args)
    state = load_run(args.run)
    handlers: dict[str, Callable[[RunState, argparse.Namespace], int]] = {
        "doctor": lambda s, _a: doctor(s),
        "cleanup": lambda s, _a: cleanup(s),
        "journey": journey,
        "cli": run_cli,
        "browser": browse,
        "archive-uploads": lambda s, _a: archive_uploads(s),
    }
    return handlers[args.command](state, args)


# --- launch -------------------------------------------------------------------------------


def launch(args: argparse.Namespace) -> int:
    state = new_run(args.run, mode="fake" if args.fake else "real")
    _say(f"{state.mode} run {state.run} in {state.folder}")
    try:
        _ensure_spa_build(state)
        _seed(state)
        if state.mode == "real":
            _prepare_real(state)
        if args.extension:
            _build_extension(state)
        _start_server(state)
        _wait_usable(state)
        if state.extension_dir:
            _point_extension_at_run(state)
        browser.start(state, extension=Path(state.extension_dir) if state.extension_dir else None)
    except BaseException:
        _say("launch failed; cleaning up what it started (evidence and server.log stay)")
        cleanup(state)
        raise
    _record_launch(state)
    return 0


def _ensure_spa_build(state: RunState) -> None:
    wanted = ui_source_stamp()
    if built_stamp() != wanted or not (DIST / "index.html").is_file():
        _say("src/ui/dist is missing or older than src/ui: building it (npm run build)")
        npm = _npm()
        done = subprocess.run([*npm, "run", "build"], cwd=UI, check=False)
        if done.returncode:
            raise RefusedError("npm run build failed in src/ui; fix the build first")
        BUILD_STAMP.write_text(wanted, encoding="utf-8")
    state.build_stamp = wanted
    state.save()


def _npm() -> list[str]:
    sys.path.insert(0, str(REPO / "scripts"))
    import frontend_gate  # noqa: PLC0415 -- the repo's own npm lookup, from scripts/

    npm = frontend_gate.npm_command()
    if npm is None:
        raise RefusedError("npm is not on PATH; the SPA cannot be built")
    return list(npm)


def _seed(state: RunState) -> None:
    import seed  # noqa: PLC0415 -- imports the app, which launch alone needs

    workspace = Path(state.workspace)
    guard_root(workspace.parent / "workspace")
    seed.build_workspace(workspace)
    guard_root(workspace)
    _say(f"workspace seeded: {workspace}")


def _prepare_real(state: RunState) -> None:
    """One real run at a time; the live shop's config and keys; a T3 project of its own."""
    import real  # noqa: PLC0415 -- real runs only

    _claim_real_lock(state)
    real.copy_live_config(Path(state.workspace))
    real.copy_live_sign_in(Path(state.workspace))
    real.prepare_stock_listing(Path(state.workspace), "take-a-hike-classic")
    real.prepare_custom_listing(Path(state.workspace), "take-a-hike")
    real.pre_write_agent_settings(Path(state.workspace))
    state.t3_project = real.add_t3_project(state)
    state.save()
    real.write_design_run_settings(Path(state.workspace), state.t3_project)
    _say(f"real services: live shop config copied, T3 project {state.t3_project}")


def _claim_real_lock(state: RunState) -> None:
    if REAL_LOCK.exists():
        holder = REAL_LOCK.read_text(encoding="utf-8").strip()
        held = Path(REAL_LOCK.parent, holder, "state.json")
        if held.exists() and not load_run(holder).stopped_at:
            raise RefusedError(f"real run {holder} is still live; clean it up first")
    REAL_LOCK.write_text(state.run, encoding="utf-8")


def _build_extension(state: RunState) -> None:
    sys.path.insert(0, str(REPO / "scripts"))
    import build_extension  # noqa: PLC0415 -- the repo's extension build, from scripts/

    out = Path(state.folder) / "extension"
    build_extension.build_version = lambda: _extension_stamp(state)
    version = build_extension.build(out)
    state.extension_dir = str(out)
    state.save()
    _say(f"extension {version} built into {out}")


def _extension_stamp(state: RunState) -> str:
    """The build's version_name. build_extension's own asks git about a Windows path, which
    cygwin's git refuses."""
    commit = subprocess.run(
        ["git", "rev-parse", "--short", "HEAD"],
        cwd=REPO,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    return f"{commit}-verify-{state.run}"


LIVE_APP_URL = "http://localhost:8000"
"""The extension's default App URL: the seller's live app, which a run never calls."""


def _point_extension_at_run(state: RunState) -> None:
    """Rewrite the run's own build so its default App URL and host permission name this
    run's app; refuse if any trace of the live app's URL is left."""
    folder = Path(state.extension_dir)
    for path in folder.rglob("*"):
        if path.suffix in {".js", ".json", ".html"}:
            text = path.read_text(encoding="utf-8")
            if LIVE_APP_URL in text:
                path.write_text(text.replace(LIVE_APP_URL, state.url), encoding="utf-8")
    left = [
        p.name for p in folder.rglob("*") if p.is_file() and b"localhost:8000" in p.read_bytes()
    ]
    if left:
        raise RefusedError(f"the extension build still names localhost:8000 in {left}")
    _say(f"extension's App URL now {state.url}")


def _system_path() -> list[str]:
    """The operating system's own commands, and nothing a user installed."""
    if sys.platform == "win32":
        system = os.environ.get("SYSTEMROOT", r"C:\Windows")
        return [rf"{system}\System32", system]
    return ["/usr/bin", "/bin", "/usr/sbin", "/sbin"]


def child_env(state: RunState) -> dict[str, str]:
    """No vendor secrets, no inherited workspace, a home of the run's own, and a PATH that
    finds no AI, T3 or restic CLI."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(SECRET_PREFIXES)}
    env["PATH"] = os.pathsep.join([str(Path(sys.executable).parent), *_system_path()])
    env.update(USERPROFILE=state.home, HOME=state.home, ETSY_LISTINGS_ROOT=state.workspace)
    env["ETSY_LISTINGS_RESTIC_BINARY"] = str(Path(state.home) / "no-restic")
    if state.mode == "real":
        t3_bin = Path(state.real_home) / ".t3" / "bin"
        env["PATH"] = os.pathsep.join([str(t3_bin), env["PATH"]])
    # Never inherit a server from the launching shell (it may be the live app's); the run's own
    # server sets its address itself once it has bound its port.
    env.pop("ETSY_LISTINGS_SERVER", None)
    if state.url:
        env["ETSY_LISTINGS_SERVER"] = state.url
    return env


def server_env(state: RunState) -> dict[str, str]:
    """A real run's server keeps the seller's home and PATH, so the AI CLIs and ``t3`` find
    their sign-ins; the app's own user state is pointed into the run (``serve.py`` passes the
    backup home and extension folder), and restic is the seller's installed binary, only run."""
    env = child_env(state)
    if state.mode != "real":
        return env
    restic = "restic.exe" if sys.platform == "win32" else "restic"
    real_restic = Path(state.real_home) / ".etsy-listings" / "restic" / "0.19.1" / restic
    env.update(
        USERPROFILE=state.real_home,
        HOME=state.real_home,
        PATH=os.pathsep.join([str(Path(state.real_home) / ".t3" / "bin"), os.environ["PATH"]]),
    )
    if real_restic.is_file():
        env["ETSY_LISTINGS_RESTIC_BINARY"] = str(real_restic)
    return env


def _start_server(state: RunState) -> None:
    folder = Path(state.folder)
    ready = folder / "ready.json"
    with (folder / "server.log").open("ab") as log:
        argv = [sys.executable, str(SERVE), str(state.path)]
        state.launcher_pid = processes.spawn_detached(
            argv, env=server_env(state), log=log, cwd=folder
        )
    state.save()
    for _ in range(READY_SECONDS * 10):
        if ready.exists():
            info = json.loads(ready.read_bytes())
            state.server_pid, state.port = info["pid"], info["port"]
            break
        if not processes.alive(state.launcher_pid):
            raise RefusedError(f"the server exited at start; see {folder / 'server.log'}")
        time.sleep(0.1)
    else:
        raise RefusedError(f"the server did not start in {READY_SECONDS}s; see server.log")
    guard_port(state.port)
    state.url = f"http://127.0.0.1:{state.port}"
    state.save()


def _wait_usable(state: RunState) -> None:
    """Ready means the seeded workspace answers, not only that a port is open."""
    health = _get_json(state, "/api/health")
    if Path(health["workspace"]).resolve() != Path(state.workspace).resolve():
        raise RefusedError(f"the server on {state.url} serves {health['workspace']}")
    names = {item["name"] for item in _get_json(state, "/api/listings")}
    if not {"take-a-hike", "take-a-hike-classic"} <= names:
        raise RefusedError(f"the seeded listings are missing: {sorted(names)}")
    _say(f"app ready at {state.url}")


def _get_json(state: RunState, path: str) -> Any:
    with urllib.request.urlopen(state.url + path, timeout=30) as response:
        return json.loads(response.read())


def _record_launch(state: RunState) -> None:
    lines = [
        f"run:        {state.run}",
        f"app:        {state.url}",
        f"workspace:  {state.workspace}",
        f"evidence:   {state.evidence}",
        f"server pid: {state.server_pid} (launcher {state.launcher_pid})",
        f"browser:    pid {state.browser_pid}, {state.cdp_url}",
        f"extension:  {state.extension_dir or 'not loaded'}",
        f"build:      src/ui stamp {state.build_stamp}",
    ]
    Path(state.evidence, "launch.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    _say("\n".join([*lines, f"export VERIFY_RUN={state.run}"]))


# --- doctor -------------------------------------------------------------------------------


def doctor(state: RunState) -> int:
    checks: list[tuple[str, Callable[[RunState], str]]] = [
        ("run is live", _check_live),
        ("workspace is the throwaway copy", _check_root),
        ("server process is up", lambda s: _check_pid(s.server_pid)),
        ("port is ours", _check_port),
        ("/api/health answers for this workspace", _check_health),
        ("SPA build matches the checkout", _check_build),
        ("browser answers on its DevTools port", _check_browser),
        ("extension build matches the app", _check_extension),
        ("real services are this run's", _check_real),
    ]
    failed = 0
    for label, check in checks:
        try:
            detail = check(state)
        except (RefusedError, OSError, ValueError, KeyError) as problem:
            failed += 1
            _say(f"FAIL  {label}: {problem}")
        else:
            _say(f"ok    {label}: {detail}")
    _say("doctor: healthy" if not failed else f"doctor: {failed} check(s) failed")
    return 1 if failed else 0


def _check_live(state: RunState) -> str:
    if state.stopped_at:
        raise RefusedError(f"cleaned up at {state.stopped_at}; launch a new run")
    return f"{state.run}, started {state.started_at}"


def _check_root(state: RunState) -> str:
    guard_root(Path(state.workspace))
    return state.workspace


def _check_pid(pid: int) -> str:
    if not processes.alive(pid):
        raise RefusedError(f"pid {pid} is not running")
    return f"pid {pid}"


def _check_port(state: RunState) -> str:
    guard_port(state.port)
    owner = processes.listener(state.port)
    if owner != state.server_pid:
        raise RefusedError(f"port {state.port} is held by pid {owner}, not {state.server_pid}")
    return f"{state.port} held by pid {owner}"


def _check_health(state: RunState) -> str:
    health = _get_json(state, "/api/health")
    if Path(health["workspace"]).resolve() != Path(state.workspace).resolve():
        raise RefusedError(f"serves {health['workspace']}")
    return f"{health['status']}, {health['workspace']}"


def _check_build(state: RunState) -> str:
    now, built = ui_source_stamp(), built_stamp()
    if not (now == built == state.build_stamp):
        raise RefusedError(
            f"src/ui is {now}, dist is {built or 'unstamped'}, the run served {state.build_stamp}:"
            " clean up and launch again"
        )
    return f"stamp {now}"


def _check_browser(state: RunState) -> str:
    _check_pid(state.browser_pid)
    with urllib.request.urlopen(f"{state.cdp_url}/json/version", timeout=10) as response:
        version = json.loads(response.read())["Browser"]
    return f"pid {state.browser_pid}, {version}"


def _check_extension(state: RunState) -> str:
    if not state.extension_dir:
        return "not loaded (launch --extension to load it)"
    served = _get_json(state, "/api/extension/version")
    manifest = json.loads(Path(state.extension_dir, "manifest.json").read_bytes())
    if manifest.get("version_name") not in json.dumps(served):
        raise RefusedError(f"app serves {served}, the build is {manifest.get('version_name')}")
    return f"{manifest.get('version_name')}"


def _check_real(state: RunState) -> str:
    if state.mode != "real":
        return "fake run: every service is a test double"
    import real  # noqa: PLC0415 -- real runs only

    if not REAL_LOCK.exists() or REAL_LOCK.read_text(encoding="utf-8").strip() != state.run:
        raise RefusedError("this run does not hold the real-run lock")
    tokens = json.loads(real.LIVE_TOKENS.read_bytes())
    if "listings_d" not in tokens.get("scope", ""):
        raise RefusedError("the live Etsy sign-in lacks listings_d, so drafts can't be deleted")
    spent = real.spend(Path(state.workspace))
    fresh = datetime.fromisoformat(tokens["expires_at"]) > datetime.now(UTC)
    etsy = "fresh" if fresh else "STALE: Etsy calls are refused until the live app refreshes it"
    return (
        f"T3 project {state.t3_project}, spend ${spent} of ${real.SPEND_CAP}, live Etsy "
        f"access token until {tokens['expires_at']} ({etsy}; this run never refreshes it)"
    )


# --- cleanup ------------------------------------------------------------------------------


def cleanup(state: RunState) -> int:
    _stop_processes(state)
    folder = Path(state.folder)
    if state.mode == "real" and Path(state.workspace).exists():
        _tear_down_real(state)
    for log in ("server.log", "chrome.log"):
        if (folder / log).exists():
            shutil.copy2(folder / log, Path(state.evidence) / log)
    for name in (
        "workspace",
        "home",
        "chrome",
        "extension",
        "ready.json",
        "server.log",
        "chrome.log",
        "backup-repo",
        "restore-check",
    ):
        _remove(folder / name)
    state.stopped_at = datetime.now(UTC).isoformat()
    state.save()
    kept = sorted(p.relative_to(state.evidence).as_posix() for p in Path(state.evidence).rglob("*"))
    _say(f"evidence kept in {state.evidence} ({len(kept)} files):")
    _say("\n".join(f"  {name}" for name in kept))
    return 0


def _stop_processes(state: RunState) -> None:
    pids = [state.browser_pid, state.server_pid, state.launcher_pid]
    for pid in pids:
        if pid:
            _say(f"stop {processes.stop_tree(pid)}")
    _wait_gone(pids)


def _tear_down_real(state: RunState) -> None:
    """After the server stops, so nothing new is made while the run's own things go."""
    import real  # noqa: PLC0415 -- real runs only

    report = real.teardown(state)
    lines = "\n".join(report)
    Path(state.evidence, "real-cleanup.txt").write_text(lines + "\n", encoding="utf-8")
    _say(f"real cleanup:\n{lines}")
    if REAL_LOCK.exists() and REAL_LOCK.read_text(encoding="utf-8").strip() == state.run:
        REAL_LOCK.unlink()


def archive_uploads(state: RunState) -> int:
    """For a run already cleaned up: archive the Printify uploads its ledger records, with
    the live workspace's Printify token (read only) since the run's copy is gone."""
    import real  # noqa: PLC0415 -- real runs only

    workspace = Path(state.workspace)
    credentials = workspace if workspace.exists() else real.LIVE_WORKSPACE
    report = real.archive_uploads(real.Ledger(Path(state.evidence)), credentials)
    with Path(state.evidence, "real-cleanup.txt").open("a", encoding="utf-8") as log:
        log.writelines(f"{line}\n" for line in report)
    _say("\n".join(report) or "no uploads recorded")
    return 0


def _wait_gone(pids: list[int]) -> None:
    """Chromium can outlive its first tree kill by seconds: ask again every 5s, up to 30s."""
    for _ in range(6):
        if _gone_within(pids, seconds=5):
            return
        for pid in _alive(pids):
            _say(f"stop again {processes.stop_tree(pid)}")
    _say(f"warning: still running after cleanup: {_alive(pids)}")


def _alive(pids: list[int]) -> list[int]:
    return [pid for pid in pids if pid and processes.alive(pid)]


def _gone_within(pids: list[int], *, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if not _alive(pids):
            return True
        time.sleep(0.1)
    return False


def _remove(path: Path) -> None:
    """Chromium's helper processes let go of the profile a few seconds after the tree is
    stopped, so a locked file is retried for up to 20s."""
    for _ in range(40):
        try:
            _remove_once(path)
        except PermissionError:
            time.sleep(0.5)
        else:
            return
    _remove_once(path)


def _remove_once(path: Path) -> None:
    def writable_then_retry(func: Callable[[str], object], target: str, _exc: object) -> None:
        Path(target).chmod(stat.S_IWRITE)
        func(target)

    if path.is_dir():
        shutil.rmtree(path, onexc=writable_then_retry)
    elif path.exists():
        path.unlink()


# --- journeys and the CLI -----------------------------------------------------------------


def journey(state: RunState, args: argparse.Namespace) -> int:
    import journey_kit  # noqa: PLC0415 -- Playwright loads only for driving commands

    path = Path(args.file).resolve()
    spec = importlib.util.spec_from_file_location(path.stem, path)
    if spec is None or spec.loader is None:
        raise RefusedError(f"cannot import {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return journey_kit.run_journey(state, module.run, name=path.stem)


def run_cli(state: RunState, args: argparse.Namespace) -> int:
    argv = list(args.args)
    command = [sys.executable, str(CLI_ENTRY), str(state.path), *argv]
    stdin = Path(args.stdin).read_text(encoding="utf-8") if args.stdin else None
    started = time.monotonic()
    try:
        done = subprocess.run(
            command,
            cwd=state.workspace,
            env=child_env(state),
            input=stdin,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=args.timeout,
            check=False,
        )
        code, out, err = done.returncode, done.stdout, done.stderr
    except subprocess.TimeoutExpired as late:
        code, out, err = -1, str(late.stdout or ""), f"timed out after {args.timeout}s"
    took = time.monotonic() - started
    header = (
        f"$ etsy-listings {' '.join(argv)}\n"
        f"cwd: {state.workspace}\n"
        f"env: ETSY_LISTINGS_ROOT={state.workspace} USERPROFILE={state.home}"
        f" ETSY_LISTINGS_SERVER={state.url} (vendor secrets and PATH stripped)\n"
        f"exit: {code} after {took:.1f}s\n"
    )
    transcript = Path(state.evidence) / "cli" / f"{args.name}.txt"
    transcript.parent.mkdir(exist_ok=True)
    transcript.write_text(f"{header}--- stdout\n{out}\n--- stderr\n{err}\n", encoding="utf-8")
    _say(f"exit {code}; transcript {transcript}\n--- stdout\n{out}--- stderr\n{err}")
    return 0


# --- browser steps ------------------------------------------------------------------------


def add_browser_parser(sub: Any, common: argparse.ArgumentParser) -> None:
    import steps  # noqa: PLC0415 -- keeps the step table beside its handlers

    steps.add_parser(sub, common)


def browse(state: RunState, args: argparse.Namespace) -> int:
    import steps  # noqa: PLC0415 -- Playwright loads only for driving commands

    return steps.run_step(state, args)


def _say(text: str) -> None:
    """Output never stops a command: a reader that closed the pipe early still gets a full
    cleanup."""
    try:
        sys.stdout.write(text + "\n")
        sys.stdout.flush()
    except OSError:
        pass
