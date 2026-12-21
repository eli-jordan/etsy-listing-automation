"""Native installer boundary. Only explicit setup/update calls reach downloads."""

from __future__ import annotations

import hashlib
import json
import platform
import shutil
import subprocess
import tomllib
from collections.abc import Iterable
from pathlib import Path
from typing import Any, NoReturn, Protocol

from packaging.markers import Marker, default_environment
from PIL import Image

from etsy_listings.core.preparation.distribution.src.marigold_worker.protocol import (
    CHECKPOINT_REVISIONS,
    ROLES,
    Capabilities,
)
from etsy_listings.core.preparation.runtime import Capability, SetupError
from etsy_listings.core.preparation.worker_client import InferenceCall, Worker, WorkerError
from etsy_listings.core.workspace.atomic import write_json_atomic

VERIFIED_FILE = "verified.json"
"""Inside an installation: the file stamps and worker report of its last full
verification."""

PYTHON_VERSION = "3.12.14"
PYTHON_MINOR = PYTHON_VERSION.rsplit(".", 1)[0]
REVISIONS = tuple(CHECKPOINT_REVISIONS.values())
WORKER_PACKAGE = "etsy-marigold-worker"
SUPPORTED_PLATFORMS = {("Windows", "AMD64"), ("Darwin", "arm64")}


def _venv_python(project: Path) -> Path:
    if platform.system() == "Windows":
        return project / ".venv" / "Scripts" / "python.exe"
    return project / ".venv" / "bin" / "python"


def _venv_metadata(project: Path) -> Iterable[Path]:
    if platform.system() == "Windows":
        site_packages = project / ".venv" / "Lib" / "site-packages"
    else:
        site_packages = project / ".venv" / "lib" / f"python{PYTHON_MINOR}" / "site-packages"
    return site_packages.glob("*.dist-info/METADATA")


def worker_environment() -> dict[str, str]:
    """Marker values for the worker's interpreter on this machine."""
    return {
        **{key: str(value) for key, value in default_environment().items()},
        "python_version": PYTHON_MINOR,
        "python_full_version": PYTHON_VERSION,
        "implementation_name": "cpython",
        "platform_python_implementation": "CPython",
    }


def locked_packages(lock: dict[str, Any], environment: dict[str, str]) -> dict[str, str]:
    """The lock's packages that ``uv sync`` installs for ``environment``: the
    worker and every dependency reachable through markers that hold there."""
    candidates: dict[str, list[dict[str, Any]]] = {}
    for package in lock["package"]:
        candidates.setdefault(package["name"], []).append(package)
    installed: dict[str, str] = {}
    pending = [*candidates[WORKER_PACKAGE]]
    while pending:
        package = pending.pop()
        if package["name"] not in installed:
            installed[package["name"]] = package["version"]
            pending.extend(_dependencies(package, candidates, environment))
    return installed


def _dependencies(
    package: dict[str, Any],
    candidates: dict[str, list[dict[str, Any]]],
    environment: dict[str, str],
) -> list[dict[str, Any]]:
    """The lock entries ``package`` depends on in ``environment``."""
    return [
        _entry(dependency, candidates)
        for dependency in package.get("dependencies", [])
        if "marker" not in dependency or Marker(dependency["marker"]).evaluate(environment)
    ]


def _entry(
    dependency: dict[str, Any], candidates: dict[str, list[dict[str, Any]]]
) -> dict[str, Any]:
    version = dependency.get("version")
    matches = [p for p in candidates[dependency["name"]] if version in (None, p["version"])]
    if len(matches) != 1:
        _unverified(f"Ambiguous worker lock entry for {dependency['name']}")
    return matches[0]


def _unverified(message: str) -> NoReturn:
    raise SetupError(message)


def _run(command: list[str], *, timeout: float = 1800) -> str:
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            check=True,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        details = getattr(exc, "stderr", "") or str(exc)
        raise SetupError(f"Marigold setup failed: {details[-8192:]}") from exc
    else:
        return result.stdout


def _digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def worker_command(python: Path, weights: Path, cache_root: Path | None = None) -> list[str]:
    command = [str(python), "-m", "marigold_worker", "--weights", str(weights.resolve())]
    if cache_root is not None:
        command.extend(["--cache-root", str(cache_root.resolve())])
    return command


def _contained(root: Path, relatives: Iterable[str], message: str) -> list[Path]:
    paths = []
    for relative in relatives:
        path = root / relative
        if not path.resolve().is_relative_to(root.resolve()):
            raise SetupError(message)
        paths.append(path)
    return paths


def _check_distribution(project: Path, files: dict[str, str]) -> None:
    for relative, checksum in files.items():
        path = project / relative
        if not path.resolve().is_relative_to(project.resolve()) or _digest(path) != checksum:
            _unverified("Worker distribution integrity mismatch")


def _check_weights(weights: Path, revisions: dict[str, dict[str, dict[str, Any]]]) -> None:
    if set(revisions) != set(REVISIONS):
        _unverified("Incomplete pinned checkpoints")
    for revision, files in revisions.items():
        for relative, descriptor in files.items():
            _check_weight(weights / revision, relative, descriptor)


def _check_weight(folder: Path, relative: str, descriptor: dict[str, Any]) -> None:
    path = folder / relative
    if not path.resolve().is_relative_to(folder.resolve()):
        _unverified("Unsafe checkpoint path")
    if path.stat().st_size != descriptor["size"] or _digest(path) != descriptor["sha256"]:
        _unverified("Pinned weights failed integrity verification")


class CommandRunner(Protocol):
    def __call__(self, command: list[str], *, timeout: float = 1800) -> str: ...


class NativeInstaller:
    def __init__(self, *, command_runner: CommandRunner = _run) -> None:
        self._run = command_runner

    def install(self, target: Path, weights: Path, version: str) -> Capability:
        try:
            return self._install(target, weights, version)
        except (WorkerError, OSError, ValueError, KeyError, TypeError) as exc:
            raise SetupError(f"Native Marigold setup failed: {exc}") from exc

    def _install(self, target: Path, weights: Path, version: str) -> Capability:
        if (platform.system(), platform.machine()) not in SUPPORTED_PLATFORMS:
            raise SetupError(
                "Marigold setup supports native Windows x64 with NVIDIA CUDA, and macOS on "
                "Apple silicon for testing. WSL is not required."
            )
        uv = shutil.which("uv")
        if uv is None:
            raise SetupError("Install uv, then run etsy-listings marigold setup.")
        distribution = Path(__file__).with_name("distribution")
        shutil.copytree(
            distribution,
            target / "distribution",
            ignore=shutil.ignore_patterns(".venv", "__pycache__", "*.pyc"),
        )
        project = target / "distribution"
        self._run(
            [
                uv,
                "sync",
                "--frozen",
                "--no-dev",
                "--no-editable",
                "--link-mode",
                "copy",
                "--python",
                PYTHON_VERSION,
                "--project",
                str(project.resolve()),
            ]
        )
        python = _venv_python(project)
        command = worker_command(python, weights)
        self._run([*command, "--install-weights"])
        capabilities = Capabilities.model_validate_json(
            self._run([*command, "--capabilities"], timeout=120)
        )
        self._verify_packages(project, capabilities)
        evidence = target / "smoke"
        evidence.mkdir()
        Image.new("RGB", (128, 128), (110, 150, 90)).save(evidence / "crop.png")
        smoke = {}
        with Worker(
            worker_command(python, weights, evidence), cache_root=evidence, engine_version=version
        ) as worker:
            for role in ROLES:
                result = worker.infer(
                    InferenceCall(
                        request_id="setup-" + role,
                        role=role,
                        input="crop.png",
                        output=role + ".npz",
                        size=(128, 128),
                    )
                )
                smoke[role] = result.metadata.model_dump(mode="json")
        verified = {}
        for revision in REVISIONS:
            manifest = json.loads(
                (weights / revision / "verified.json").read_text(encoding="utf-8")
            )
            if manifest["revision"] != revision:
                raise SetupError("Unexpected checkpoint revision")
            verified[revision] = manifest["files"]
        files = {
            p.relative_to(project).as_posix(): _digest(p)
            for p in project.rglob("*")
            if p.is_file() and ".venv" not in p.parts
        }
        write_json_atomic(
            target / "installation.json",
            {
                "schema_version": 1,
                "engine_version": version,
                "python": PYTHON_VERSION,
                "files": files,
                "weights": verified,
                "packages": capabilities.installed_packages,
                "smoke": smoke,
            },
        )
        return Capability(
            available=True,
            problem=None,
            engine_version=version,
            python=str(python),
            details=capabilities.model_dump(mode="json"),
        )

    def _verify_packages(self, project: Path, capabilities: Capabilities) -> None:
        lock = tomllib.loads((project / "uv.lock").read_text(encoding="utf-8"))
        if capabilities.installed_packages != locked_packages(lock, worker_environment()):
            raise SetupError("Installed packages do not match the complete worker lock")

    def _stamps(self, target: Path, weights: Path) -> dict[str, list[int]]:
        manifest_file = target / "installation.json"
        if manifest_file.stat().st_size > 1024 * 1024:
            raise SetupError("Runtime installation manifest exceeds size limit")
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
        project = target / "distribution"
        paths = [
            manifest_file,
            *_contained(project, manifest["files"], "Unsafe worker distribution path"),
        ]
        for revision, files in manifest["weights"].items():
            relatives = [f"{revision}/{relative}" for relative in files]
            paths.extend(_contained(weights, relatives, "Unsafe checkpoint path"))
        paths.extend(_venv_metadata(project))
        stamps = {}
        for path in paths:
            stat = path.stat()
            stamps[str(path)] = [stat.st_size, stat.st_mtime_ns]
        return stamps

    def inspect(self, target: Path, weights: Path, version: str) -> Capability:
        """Everyday check: compare sizes and modification times against the last full
        verification, as hashing ~7 GB of weights and starting the worker takes ~30 s."""
        try:
            stamps = self._stamps(target, weights)
            record_file = target / VERIFIED_FILE
            if record_file.is_file():
                record = json.loads(record_file.read_text(encoding="utf-8"))
                if (
                    record.get("schema_version") == 1
                    and record.get("engine_version") == version
                    and record.get("stamps") == stamps
                ):
                    return Capability(
                        available=True,
                        problem=None,
                        engine_version=version,
                        python=record["python"],
                        details=record["capabilities"],
                    )
        except (OSError, ValueError, KeyError, TypeError, AttributeError, SetupError) as exc:
            return Capability(
                available=False,
                problem=f"{exc}. Run etsy-listings marigold update.",
                engine_version=version,
            )
        return self.verify(target, weights, version)

    def verify(self, target: Path, weights: Path, version: str) -> Capability:
        """Full check: hash every file, ask the worker for its packages and GPU,
        and record the file stamps that :meth:`inspect` compares against."""
        record_file = target / VERIFIED_FILE
        try:
            before = self._stamps(target, weights)
            report = self._inspect(target, weights, version)
            # A file that changed while it was being hashed was not verified.
            if report.available and self._stamps(target, weights) == before:
                write_json_atomic(
                    record_file,
                    {
                        "schema_version": 1,
                        "engine_version": version,
                        "python": report.python,
                        "capabilities": report.details,
                        "stamps": before,
                    },
                )
            else:
                record_file.unlink(missing_ok=True)
        except (OSError, ValueError, KeyError, TypeError, SetupError) as exc:
            return Capability(
                available=False,
                problem=f"{exc}. Run etsy-listings marigold update.",
                engine_version=version,
            )
        else:
            return report

    def _inspect(self, target: Path, weights: Path, version: str) -> Capability:
        try:
            manifest = json.loads((target / "installation.json").read_text(encoding="utf-8"))
            if manifest["schema_version"] != 1 or manifest["engine_version"] != version:
                _unverified("Unsupported runtime installation manifest")
            project = target / "distribution"
            _check_distribution(project, manifest["files"])
            _check_weights(weights, manifest["weights"])
            python = _venv_python(project)
            capabilities = Capabilities.model_validate_json(
                self._run([*worker_command(python, weights), "--capabilities"], timeout=120)
            )
            self._verify_packages(project, capabilities)
            if capabilities.engine_version != version or not capabilities.has_gpu:
                _unverified("Native worker or GPU capability is unavailable")
            return Capability(
                available=True,
                problem=None,
                engine_version=version,
                python=str(python),
                details=capabilities.model_dump(mode="json"),
            )
        except (OSError, ValueError, KeyError, TypeError, SetupError) as exc:
            return Capability(
                available=False,
                problem=f"{exc}. Run etsy-listings marigold setup/update to repair the runtime.",
                engine_version=version,
            )
