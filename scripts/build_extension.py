"""Build the Studio assist Chrome extension into its fixed install folder.

The seller loads that folder once with *Load unpacked* (Developer mode on). Every build
after that writes a new ``build.json``, and the extension, which re-reads it from disk
every 30 seconds, reloads itself. The folder is the app's user directory
(``~/.etsy-listings/browser-extension/chrome``), so it survives checkouts and worktrees.

The build is copied into a temporary folder beside the target and swapped in at the end,
so Chrome never reads a half-built extension.

Usage: ``uv run python scripts/build_extension.py [--out DIR]``
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
from datetime import UTC, datetime
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SOURCE = REPO / "src" / "browser-extension" / "chrome"
DEFAULT_OUT = Path.home() / ".etsy-listings" / "browser-extension" / "chrome"


def build_version() -> str:
    def git(*args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=REPO, capture_output=True, text=True, check=True
        ).stdout.strip()

    commit = git("rev-parse", "--short", "HEAD")
    dirty = "-dirty" if git("status", "--porcelain", "--", str(SOURCE)) else ""
    stamp = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
    return f"{commit}{dirty}-{stamp}"


def build(out: Path) -> str:
    version = build_version()
    out.parent.mkdir(parents=True, exist_ok=True)
    staging = out.with_name(out.name + ".building")
    old = out.with_name(out.name + ".old")
    for leftover in (staging, old):
        if leftover.exists():
            shutil.rmtree(leftover)
    shutil.copytree(SOURCE, staging)
    manifest_path = staging / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["version_name"] = version
    manifest_path.write_bytes(json.dumps(manifest, indent=2).encode("utf-8") + b"\n")
    (staging / "build.json").write_bytes(json.dumps({"version": version}).encode("utf-8") + b"\n")
    if out.exists():
        out.rename(old)
    staging.rename(out)
    if old.exists():
        shutil.rmtree(old, ignore_errors=True)
    return version


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    version = build(args.out)
    print(f"built {version} into {args.out}")


if __name__ == "__main__":
    main()
