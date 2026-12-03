"""The extension's build: stamped, swapped into the folder Chrome loaded, and never into a
home folder from CI (extension-updates.md; plan PR 15)."""

import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build_extension  # noqa: E402 -- scripts/ is not a package; the path is set above
import frontend_gate  # noqa: E402 -- as above

PUBLIC_MANIFEST = ROOT / "src" / "browser-extension" / "chrome" / "public" / "manifest.json"
STAMP = re.compile(r"^[0-9a-f]{7,}(-dirty)?-\d{14}$")


def fake_vite(staging: Path) -> None:
    """What `npm run build` leaves in the staging folder: public/ plus the bundles."""
    staging.mkdir(parents=True, exist_ok=True)
    (staging / "manifest.json").write_bytes(PUBLIC_MANIFEST.read_bytes())
    (staging / "service-worker.js").write_bytes(b"// built\n")


def test_a_build_is_stamped_and_swapped_into_the_install_folder(tmp_path: Path) -> None:
    out = tmp_path / "chrome"
    out.mkdir()
    (out / "stale.js").write_bytes(b"// the build Chrome has loaded\n")

    version = build_extension.build(out, vite=fake_vite)

    manifest = json.loads((out / "manifest.json").read_bytes())
    assert STAMP.match(version)
    assert manifest["version_name"] == version
    assert manifest["key"] == json.loads(PUBLIC_MANIFEST.read_bytes())["key"]
    assert json.loads((out / "build.json").read_bytes()) == {"version": version}
    assert (out / "service-worker.js").is_file()
    assert not (out / "stale.js").exists()
    assert sorted(p.name for p in tmp_path.iterdir()) == ["chrome"]


def test_a_failed_build_leaves_the_loaded_extension_alone(tmp_path: Path) -> None:
    out = tmp_path / "chrome"
    out.mkdir()
    (out / "manifest.json").write_bytes(b'{"version_name": "old"}')

    def failing(staging: Path) -> None:
        raise subprocess.CalledProcessError(2, ["npm", "run", "build"])

    assert build_extension.install(out, env={}, vite=failing) == 2
    assert (out / "manifest.json").read_bytes() == b'{"version_name": "old"}'


def test_a_swap_that_fails_puts_the_loaded_extension_back(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Windows refuses a rename while something holds the folder open."""
    out = tmp_path / "chrome"
    out.mkdir()
    (out / "manifest.json").write_bytes(b'{"version_name": "old"}')
    rename = Path.rename

    def refuse_staging(self: Path, target: Path) -> Path:
        if self.name.endswith(".building"):
            raise PermissionError("in use")
        return rename(self, target)

    monkeypatch.setattr(Path, "rename", refuse_staging)

    assert build_extension.install(out, env={}, vite=fake_vite) == 1
    assert (out / "manifest.json").read_bytes() == b'{"version_name": "old"}'


def test_a_build_after_a_half_done_swap_keeps_the_old_build(tmp_path: Path) -> None:
    out = tmp_path / "chrome"
    old = tmp_path / "chrome.old"
    old.mkdir()
    (old / "manifest.json").write_bytes(b'{"version_name": "old"}')

    def failing(staging: Path) -> None:
        raise subprocess.CalledProcessError(2, ["npm", "run", "build"])

    assert build_extension.install(out, env={}, vite=failing) == 2
    assert (out / "manifest.json").read_bytes() == b'{"version_name": "old"}'


def test_ci_never_installs_into_the_home_folder(tmp_path: Path) -> None:
    assert build_extension.install_target(None, {"CI": "true"}) is None
    assert build_extension.install_target(None, {}) == build_extension.DEFAULT_OUT
    assert build_extension.install_target(tmp_path, {"CI": "true"}) == tmp_path
    assert build_extension.install(None, env={"CI": "true"}, vite=fake_vite) == 0


def test_the_gates_build_builds_the_extension_after_the_spa(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[object] = []
    monkeypatch.setattr(frontend_gate, "npm_command", lambda: ["npm"])
    monkeypatch.setattr(frontend_gate, "install_packages", lambda npm, cwd: 0)
    monkeypatch.setattr(
        frontend_gate, "run_scripts", lambda npm, cwd, scripts: calls.append((cwd, scripts)) or 0
    )
    monkeypatch.setattr(build_extension, "install", lambda out=None, **_: calls.append("ext") or 0)

    assert frontend_gate.main(["build"]) == 0
    assert frontend_gate.main(["lint"]) == 0
    assert frontend_gate.main(["--package", "extension", "typecheck", "lint", "test"]) == 0

    assert calls == [
        (frontend_gate.UI, ["build"]),
        "ext",
        (frontend_gate.UI, ["lint"]),
        (frontend_gate.EXTENSION, ["typecheck", "lint", "test"]),
    ]
