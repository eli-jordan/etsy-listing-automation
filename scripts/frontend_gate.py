"""Run npm scripts in src/ui, or in the Chrome extension, in order (spec S09).

    python scripts/frontend_gate.py format lint typecheck test:coverage test:design
    python scripts/frontend_gate.py --package extension typecheck lint test

`build` in src/ui (Servy's pre-launch step) also builds the extension into the folder the
seller loaded (scripts/build_extension.py; extension-updates.md). The extension's packages
are installed on first use.

Stops at the first failing script with its exit code. When npm is not on PATH
it prints that the frontend checks were skipped and exits 0: a Python-only
contributor's `poe check` should not fail for a toolchain they do not use,
the same self-skip the browser pytest layer makes for a missing chromium.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

UI = Path(__file__).resolve().parents[1] / "src" / "ui"
EXTENSION = UI.parent / "browser-extension" / "chrome"
PACKAGES = {"ui": UI, "extension": EXTENSION}


def npm_command() -> list[str] | None:
    """How to run npm from this Python, or None when npm is not on PATH.

    On Windows, Node's bundled npm CLI rather than a launcher: cygwin's is a
    shell script Windows Python cannot run, and npm.cmd brings cmd.exe
    quoting (the same choice as hatch_build.py).
    """
    npm = shutil.which("npm")
    if npm is None:
        return None
    if sys.platform == "win32":
        node = shutil.which("node")
        cli = Path(npm).parent / "node_modules" / "npm" / "bin" / "npm-cli.js"
        if node is not None and cli.is_file():
            return [node, str(cli)]
    return [npm]


def run_scripts(npm: list[str], cwd: Path, scripts: list[str]) -> int:
    for script in scripts:
        print(f"== frontend: npm run {script} ({cwd.name}) ==", flush=True)
        code = subprocess.run([*npm, "run", script], cwd=cwd, check=False).returncode
        if code:
            return code
    return 0


def install_packages(npm: list[str], cwd: Path) -> int:
    print(f"== frontend: npm ci ({cwd.name}) ==", flush=True)
    return subprocess.run([*npm, "ci", "--no-audit", "--no-fund"], cwd=cwd, check=False).returncode


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--package", choices=PACKAGES, default="ui")
    parser.add_argument("scripts", nargs="*")
    args = parser.parse_args(argv)
    npm = npm_command()
    if npm is None:
        print("== frontend checks skipped: npm not on PATH ==")
        return 0
    cwd = PACKAGES[args.package]
    if not (cwd / "node_modules").is_dir() and args.package == "extension":
        code = install_packages(npm, cwd)
        if code:
            return code
    code = run_scripts(npm, cwd, args.scripts)
    if code or args.package != "ui" or "build" not in args.scripts:
        return code
    import build_extension  # noqa: PLC0415 -- it imports this module

    return build_extension.install()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
