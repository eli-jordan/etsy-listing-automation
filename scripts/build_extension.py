"""Build the Studio assist Chrome extension into its fixed install folder.

The seller loaded that folder once with *Load unpacked* (Developer mode on). Every build
after that stamps a new ``version_name``; the app serves it from
``GET /api/extension/version``, and the extension reloads itself to match
(extension-updates.md). The folder is the app's user directory
(``~/.etsy-listings/browser-extension/chrome``), so it survives checkouts and worktrees.

Vite builds into a temporary folder beside the target, which is swapped in at the end, so
Chrome never reads a half-built extension. ``scripts/frontend_gate.py build`` (Servy's
pre-launch step) runs this after the SPA. CI never writes to the home folder: there, only
an explicit ``--out`` builds.

Usage: ``uv run python scripts/build_extension.py [--out DIR]``
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path

from frontend_gate import EXTENSION, npm_command

REPO = Path(__file__).resolve().parent.parent
DEFAULT_OUT = Path.home() / ".etsy-listings" / "browser-extension" / "chrome"


def build_version() -> str:
    def git(*args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=REPO, capture_output=True, text=True, check=True
        ).stdout.strip()

    commit = git("rev-parse", "--short", "HEAD")
    dirty = "-dirty" if git("status", "--porcelain", "--", str(EXTENSION)) else ""
    stamp = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
    return f"{commit}{dirty}-{stamp}"


def vite(staging: Path) -> None:
    """``npm run build`` in the extension, into ``staging`` (vite.config.ts reads the env)."""
    npm = npm_command()
    if npm is None:
        raise RuntimeError("npm is not on PATH")
    if not (EXTENSION / "node_modules").is_dir():
        subprocess.run([*npm, "ci", "--no-audit", "--no-fund"], cwd=EXTENSION, check=True)
    env = {**os.environ, "EXTENSION_OUT_DIR": str(staging)}
    subprocess.run([*npm, "run", "build"], cwd=EXTENSION, env=env, check=True)


def build(out: Path, *, vite: Callable[[Path], None] = vite) -> str:
    version = build_version()
    out.parent.mkdir(parents=True, exist_ok=True)
    staging = out.with_name(out.name + ".building")
    old = out.with_name(out.name + ".old")
    if old.exists() and not out.exists():
        old.rename(out)  # a swap that failed halfway: the old build is the only good one
    for leftover in (staging, old):
        if leftover.exists():
            shutil.rmtree(leftover)
    vite(staging)
    manifest_path = staging / "manifest.json"
    manifest = json.loads(manifest_path.read_bytes())
    manifest["version_name"] = version
    manifest_path.write_bytes(json.dumps(manifest, indent=2).encode("utf-8") + b"\n")
    # The skeleton's self-update read build.json; the app's version endpoint falls back to it.
    (staging / "build.json").write_bytes(json.dumps({"version": version}).encode("utf-8") + b"\n")
    if out.exists():
        out.rename(old)
    try:
        staging.rename(out)
    except OSError:
        if old.exists():
            old.rename(out)
        raise
    if old.exists():
        shutil.rmtree(old, ignore_errors=True)
    return version


def install_target(out: Path | None, env: Mapping[str, str]) -> Path | None:
    """Where to build: ``--out``, else the seller's install folder, except on CI, which
    doesn't own a home folder's install."""
    if out is not None:
        return out
    return None if env.get("CI") else DEFAULT_OUT


def install(
    out: Path | None = None,
    *,
    env: Mapping[str, str] = os.environ,
    vite: Callable[[Path], None] = vite,
) -> int:
    target = install_target(out, env)
    if target is None:
        print("== extension build skipped: CI never writes the home folder's install ==")
        return 0
    try:
        version = build(target, vite=vite)
    except subprocess.CalledProcessError as failed:
        print(f"== extension build failed; {target} keeps the loaded build ==")
        return failed.returncode
    except OSError as failed:
        print(f"== extension build failed ({failed}); {target} keeps the loaded build ==")
        return 1
    print(f"built {version} into {target}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("--out", type=Path, default=None)
    return install(parser.parse_args().out)


if __name__ == "__main__":
    raise SystemExit(main())
