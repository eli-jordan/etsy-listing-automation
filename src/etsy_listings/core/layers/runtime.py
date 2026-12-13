"""The layer renderer's runtime (technical design, *The Node renderer*, *Runtime*): a pinned Node
and the renderer's packages, installed per user like restic and realesrgan
(``core/pinned_release.py``), and the bundle that runs on them.

- Node ``NODE_VERSION`` goes to ``~/.etsy-listings/node/<version>/``, its archive checked
  against the SHA-256 pinned below (taken from nodejs.org's ``SHASUMS256.txt``).
- The renderer packages (``src/ui/renderer/package.json`` and its lockfile, pinning ``konva`` and
  ``@napi-rs/canvas``) go to ``~/.etsy-listings/layer-renderer/<lockfile hash>/`` through that
  Node's own ``npm ci``.
- The bundle (``render.mjs``) is copied beside them as ``render-<bundle hash>.mjs``, so Node
  resolves the packages from the bundle's folder and a new bundle never needs a reinstall.
"""

from __future__ import annotations

import hashlib
import platform
import shutil
import subprocess
import tarfile
import uuid
import zipfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Final

from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.pinned_release import (
    Fetch,
    InstallationError,
    download,
    fetch_verified,
    install_release,
)
from etsy_listings.core.user_directory import user_directory

NODE_VERSION: Final = "24.24.0"
"""Node 24 LTS, the version the spike measured the renderer on (P6)."""
NODE_URL: Final = f"https://nodejs.org/dist/v{NODE_VERSION}"
NPM_TIMEOUT_SECONDS: Final = 600.0
_SETUP: Final = "Run `etsy-listings setup` to try again."

Npm = Callable[[Sequence[str], Path], None]
"""Runs an npm command line (the pinned Node and npm's CLI first) in a directory."""


class LayerRuntimeError(UserFacingError):
    pass


@dataclass(frozen=True)
class NodeAsset:
    name: str
    sha256: str

    @property
    def folder(self) -> str:
        """The archive's one top-level folder."""
        return self.name.removesuffix(".zip").removesuffix(".tar.xz").removesuffix(".tar.gz")


NODE_ASSETS: Final[dict[tuple[str, str], NodeAsset]] = {
    ("Windows", "AMD64"): NodeAsset(
        f"node-v{NODE_VERSION}-win-x64.zip",
        "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc",
    ),
    ("Linux", "x86_64"): NodeAsset(
        f"node-v{NODE_VERSION}-linux-x64.tar.xz",
        "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17",
    ),
    ("Linux", "aarch64"): NodeAsset(
        f"node-v{NODE_VERSION}-linux-arm64.tar.xz",
        "1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31",
    ),
    ("Darwin", "arm64"): NodeAsset(
        f"node-v{NODE_VERSION}-darwin-arm64.tar.gz",
        "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14",
    ),
    ("Darwin", "x86_64"): NodeAsset(
        f"node-v{NODE_VERSION}-darwin-x64.tar.gz",
        "584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272",
    ),
}


@dataclass(frozen=True)
class RendererSources:
    """The built bundle and the renderer's package files this install copies from."""

    script: Path
    package: Path
    lockfile: Path

    @classmethod
    def find(cls) -> RendererSources:
        """A wheel carries them in ``core/layers/renderer/`` (``hatch_build.py``); a checkout
        has ``src/ui/renderer/`` and the bundle ``npm run build`` writes to
        ``src/ui/dist-renderer``."""
        packaged = Path(__file__).parent / "renderer"
        if (packaged / "render.mjs").is_file():
            return cls(
                packaged / "render.mjs", packaged / "package.json", packaged / "package-lock.json"
            )
        ui = Path(__file__).parents[3] / "ui"
        return cls(
            ui / "dist-renderer" / "render.mjs",
            ui / "renderer" / "package.json",
            ui / "renderer" / "package-lock.json",
        )


@dataclass(frozen=True)
class Installed:
    node: Path
    script: Path

    def command(self) -> list[str]:
        return [str(self.node), str(self.script)]


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def run_npm(argv: Sequence[str], cwd: Path) -> None:
    try:
        result = subprocess.run(
            list(argv),
            cwd=cwd,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=NPM_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise InstallationError(f"npm ci took longer than {NPM_TIMEOUT_SECONDS:.0f} s") from exc
    if result.returncode != 0:
        lines = [line for line in result.stderr.splitlines() if line.strip()]
        raise InstallationError(f"npm ci failed: {' '.join(lines[-3:]) or result.returncode}")


@dataclass(frozen=True)
class Tools:
    """What an install reaches outside with; tests replace both."""

    fetch: Fetch = download
    npm: Npm = run_npm


class LayerRuntime:
    """Where the renderer runs from, installing what's missing. ``home`` keeps tests out of the
    real ``~/.etsy-listings`` (P2)."""

    def __init__(
        self,
        *,
        home: Path | None = None,
        on: tuple[str, str] | None = None,
        asset: NodeAsset | None = None,
        sources: RendererSources | None = None,
        tools: Tools | None = None,
    ) -> None:
        """``on`` is the platform as ``(system, machine)``, ``platform``'s own by default."""
        self._platform = on or (platform.system(), platform.machine())
        self._windows = self._platform[0] == "Windows"
        self._asset = asset
        self._tools = tools or Tools()
        self.sources = sources or RendererSources.find()
        root = user_directory(home)
        self.node_dir = root / "node" / NODE_VERSION
        self.packages_root = root / "layer-renderer"

    @property
    def node(self) -> Path:
        return self.node_dir / ("node.exe" if self._windows else "bin/node")

    def _npm_cli(self) -> Path:
        modules = self.node_dir / ("node_modules" if self._windows else "lib/node_modules")
        return modules / "npm" / "bin" / "npm-cli.js"

    def _packages(self) -> Path:
        return self.packages_root / _digest(self.sources.lockfile)

    def _script(self) -> Path:
        if not self.sources.script.is_file():
            raise LayerRuntimeError(
                f"The layer renderer isn't built ({self.sources.script} is missing): run "
                "`npm run build` in src/ui."
            )
        return self._packages() / f"render-{_digest(self.sources.script)}.mjs"

    def identity(self) -> str:
        """The renderer this runtime runs, by its packages' lockfile and its bundle, read from
        the sources so nothing is installed or started to know it."""
        return f"{_digest(self.sources.lockfile)}/{self._script().stem.removeprefix('render-')}"

    def installed(self) -> Installed | None:
        script = self._script()
        if self.node.is_file() and script.is_file():
            return Installed(self.node, script)
        return None

    def ensure(self) -> Installed:
        return self.installed() or self.install()

    def install(self) -> Installed:
        script = self._script()
        try:
            if not self.node.is_file():
                self._install_node()
            if not self._packages().is_dir():
                self._install_packages()
            if not script.is_file():
                _copy_atomically(self.sources.script, script)
            _remove_other_bundles(script)
        except (InstallationError, OSError) as exc:
            raise LayerRuntimeError(
                f"Could not install the layer renderer: {exc}. {_SETUP}"
            ) from exc
        return Installed(self.node, script)

    def _install_node(self) -> None:
        asset = self._asset or NODE_ASSETS.get(self._platform)
        if asset is None:
            system, machine = self._platform
            raise LayerRuntimeError(
                f"No pinned Node for {system} {machine}, so layers can't render here."
            )

        def fill(staging: Path) -> None:
            archive = staging.parent / f".{uuid.uuid4().hex}-{asset.name}"
            try:
                fetch_verified(self._tools.fetch, f"{NODE_URL}/{asset.name}", archive, asset.sha256)
                _unpack(archive, asset.folder, staging)
            finally:
                archive.unlink(missing_ok=True)

        self.node_dir.parent.mkdir(parents=True, exist_ok=True)
        install_release(self.node_dir, fill, done=self.node.is_file, label="Node")

    def _install_packages(self) -> None:
        target = self._packages()

        def fill(staging: Path) -> None:
            shutil.copyfile(self.sources.package, staging / "package.json")
            shutil.copyfile(self.sources.lockfile, staging / "package-lock.json")
            argv = [str(self.node), str(self._npm_cli()), "ci", "--omit=dev"]
            self._tools.npm([*argv, "--ignore-scripts", "--no-audit", "--no-fund"], staging)

        target.parent.mkdir(parents=True, exist_ok=True)
        install_release(target, fill, done=target.is_dir, label="layer renderer")


def _remove_other_bundles(script: Path) -> None:
    """Earlier bundles beside the same packages; one a running worker still holds stays."""
    for old in script.parent.glob("render-*.mjs"):
        if old != script:
            try:
                old.unlink()
            except PermissionError:
                continue


def _copy_atomically(source: Path, target: Path) -> None:
    partial = target.with_name(f".{uuid.uuid4().hex}.partial")
    shutil.copyfile(source, partial)
    partial.replace(target)


def _unpack(archive: Path, folder: str, staging: Path) -> None:
    """Unpacks the archive's ``folder`` into ``staging``, dropping that top level."""
    if archive.name.endswith(".zip"):
        _unzip(archive, f"{folder}/", staging)
    else:
        _untar(archive, f"{folder}/", staging)


def _unzip(archive: Path, prefix: str, staging: Path) -> None:
    with zipfile.ZipFile(archive) as bundle:
        for member in bundle.infolist():
            if member.filename.startswith(prefix) and not member.is_dir():
                target = staging / member.filename.removeprefix(prefix)
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.open(member) as source, target.open("wb") as out:
                    shutil.copyfileobj(source, out)


def _untar(archive: Path, prefix: str, staging: Path) -> None:
    def strip(member: tarfile.TarInfo, path: str) -> tarfile.TarInfo | None:
        if not member.name.startswith(prefix):
            return None
        linkname = member.linkname.removeprefix(prefix) if member.islnk() else member.linkname
        renamed = member.replace(name=member.name.removeprefix(prefix), linkname=linkname)
        return tarfile.data_filter(renamed, path)

    with tarfile.open(archive) as bundle:
        bundle.extractall(staging, filter=strip)
