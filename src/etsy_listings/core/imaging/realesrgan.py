"""realesrgan-ncnn-vulkan, the upscaler of every design before it is saved (ADR-0068). A pinned
release is installed into the user directory like restic, overridable with
:data:`REALESRGAN_BINARY_ENV_VAR`, and run through the ``CliHost``.

The release and model checksums are the upscaler spike's (upscaler-spike.md): GitHub
publishes no digests for these assets, so they were taken from downloads on 2026-12-03.
"""

from __future__ import annotations

import os
import platform
import shutil
import sys
import threading
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Final, Protocol

from etsy_listings.core.ai.host import CliHost
from etsy_listings.core.ai.models import Deadline
from etsy_listings.core.ai.process import CliProcessError
from etsy_listings.core.config.custom_designs import UPSCALER_MODEL, UpscalerModel
from etsy_listings.core.errors import UserFacingError
from etsy_listings.core.pinned_release import (
    Fetch,
    InstallationError,
    check_digest,
    download,
    fetch_verified,
    install_release,
)
from etsy_listings.core.user_directory import user_directory

REALESRGAN_BINARY_ENV_VAR: Final = "ETSY_LISTINGS_REALESRGAN_BINARY"
"""Names another realesrgan-ncnn-vulkan, with its ``models/`` folder beside it as in the
release zip."""

RELEASE_TAG: Final = "v0.2.5.0"
"""xinntao/Real-ESRGAN's newest ncnn-vulkan build (2022-04-24); each zip holds the binary
and both models."""
_BUILD: Final = "20220424"
RELEASE_URL: Final = f"https://github.com/xinntao/Real-ESRGAN/releases/download/{RELEASE_TAG}"
SCALE: Final = "4"
UPSCALE_SECONDS: Final = 600.0
"""18 to 23 s per design on an RTX 3070 in the spike; a slow GPU gets ample room."""
_NEEDS_GPU: Final = "The app upscales each design before saving it, which needs a Vulkan GPU."
_NO_GPU: Final = (
    "This computer has no working Vulkan GPU, and realesrgan-ncnn-vulkan has no CPU mode, so "
    "the app can't save any design here. Update the graphics driver or run the app on a machine "
    "with a Vulkan GPU, then add the design again."
)
"""ADR-0068, upscaler-spike.md finding 7: ``-g -1`` is refused, so there is no fallback."""
_GPU_FAILURES: Final = ("invalid gpu device", "vkcreateinstance", "vkenumeratephysicaldevices")
"""What the binary prints when Vulkan finds no usable device."""


class UpscalerInstallError(UserFacingError):
    pass


class UpscaleError(Exception):
    """Upscaling failed, in a sentence the design agent and the seller read."""


@dataclass(frozen=True)
class PinnedFile:
    member: str
    """Its path inside the zip, and under the installed release."""
    sha256: str | None = None
    """Checked after unpacking; the archive's own digest covers a file without one."""


@dataclass(frozen=True)
class ReleaseAsset:
    name: str
    sha256: str
    binary: str
    files: tuple[PinnedFile, ...]


_MODELS: Final = (
    PinnedFile(
        "models/realesrgan-x4plus.param",
        "35330ececcea33b6c397a72548e788d5d53becee4734c50b7fada36e89f10a86",
    ),
    PinnedFile(
        "models/realesrgan-x4plus.bin",
        "713ee713b0353afaa27976f0563a64a5043bd70b9bd8936c2e26e25ebcdbcddf",
    ),
    PinnedFile(
        "models/realesrgan-x4plus-anime.param",
        "2b8fb6e0ae4d2d85704ca08c119a2f5ea40add4f2ecd512eb7f4cd44b6127ed4",
    ),
    PinnedFile(
        "models/realesrgan-x4plus-anime.bin",
        "fe01c269cfd10cdef8e018ab66ebe750cf79c7af4d1f9c16c737e1295229bacc",
    ),
)
"""Identical in all three zips."""

_MACOS: Final = ReleaseAsset(
    name=f"realesrgan-ncnn-vulkan-{_BUILD}-macos.zip",
    sha256="e0ad05580abfeb25f8d8fb55aaf7bedf552c375b5b4d9bd3c8d59764d2cc333a",
    binary="realesrgan-ncnn-vulkan",
    files=_MODELS,
)
"""A universal binary: x86_64 and arm64."""

ASSETS: Final[dict[tuple[str, str], ReleaseAsset]] = {
    ("Windows", "AMD64"): ReleaseAsset(
        name=f"realesrgan-ncnn-vulkan-{_BUILD}-windows.zip",
        sha256="abc02804e17982a3be33675e4d471e91ea374e65b70167abc09e31acb412802d",
        binary="realesrgan-ncnn-vulkan.exe",
        files=(PinnedFile("vcomp140.dll"), *_MODELS),
    ),
    ("Darwin", "x86_64"): _MACOS,
    ("Darwin", "arm64"): _MACOS,
    ("Linux", "x86_64"): ReleaseAsset(
        name=f"realesrgan-ncnn-vulkan-{_BUILD}-ubuntu.zip",
        sha256="e5aa6eb131234b87c0c51f82b89390f5e3e642b7b70f2b9bbe95b6a285a40c96",
        binary="realesrgan-ncnn-vulkan",
        files=_MODELS,
    ),
}


class RealEsrganBinaries:
    """Which realesrgan-ncnn-vulkan runs, installing the pinned release on first use."""

    def __init__(
        self,
        *,
        home: Path | None = None,
        fetch: Fetch | None = None,
        asset: ReleaseAsset | None = None,
        on: tuple[str, str] | None = None,
    ) -> None:
        """``on`` is the platform as ``(system, machine)``, ``platform``'s own by default."""
        self._platform = on or (platform.system(), platform.machine())
        suffix = ".exe" if self._platform[0] == "Windows" else ""
        self.root = user_directory(home) / "realesrgan-ncnn-vulkan"
        self.pinned = self.root / RELEASE_TAG / f"realesrgan-ncnn-vulkan{suffix}"
        self._fetch = fetch or download
        self._asset = asset

    def installed(self) -> Path | None:
        return self.pinned if self.pinned.is_file() else None

    def locate(self) -> Path | None:
        from_env = os.environ.get(REALESRGAN_BINARY_ENV_VAR)
        return Path(from_env) if from_env else self.installed()

    def ensure(self) -> Path:
        return self.locate() or self.install()

    def install(self) -> Path:
        existing = self.installed()
        if existing is not None:
            return existing
        asset = self._asset or self._platform_asset()
        target = self.pinned

        def fill(staging: Path) -> None:
            archive = staging / asset.name
            fetch_verified(self._fetch, f"{RELEASE_URL}/{asset.name}", archive, asset.sha256)
            _unpack(archive, asset, staging, target.name)
            archive.unlink()

        try:
            install_release(target.parent, fill, done=target.is_file, label="realesrgan")
        except InstallationError as exc:
            raise UpscalerInstallError(
                f"Could not install realesrgan-ncnn-vulkan {RELEASE_TAG}: {exc}"
            ) from exc
        return target

    def _platform_asset(self) -> ReleaseAsset:
        asset = ASSETS.get(self._platform)
        if asset is None:
            system, machine = self._platform
            raise UpscalerInstallError(
                f"No pinned realesrgan-ncnn-vulkan for {system} {machine}. Install it yourself "
                f"and name it in {REALESRGAN_BINARY_ENV_VAR}."
            )
        return asset


def _unpack(archive: Path, asset: ReleaseAsset, staging: Path, binary: str) -> None:
    with zipfile.ZipFile(archive) as bundle:
        names = set(bundle.namelist())
        wanted = [
            (asset.binary, binary, None),
            *((f.member, f.member, f.sha256) for f in asset.files),
        ]
        for member, path, sha256 in wanted:
            if member not in names:
                raise InstallationError(f"{archive.name} does not contain {member}")
            target = staging / path
            target.parent.mkdir(parents=True, exist_ok=True)
            with bundle.open(member) as source, target.open("wb") as out:
                shutil.copyfileobj(source, out)
            if sha256 is not None:
                check_digest(target, sha256)
    if sys.platform != "win32":
        (staging / binary).chmod(0o755)


_ONE_AT_A_TIME = threading.Lock()
"""Two designs saved at once would share the GPU's memory."""


class Upscaler(Protocol):
    def upscale(self, source: Path, target: Path) -> None:
        """Write ``source`` upscaled to ``target`` as PNG, or raise :class:`UpscaleError`."""
        ...


class RealEsrganUpscaler:
    def __init__(
        self,
        host: CliHost,
        *,
        model: UpscalerModel,
        binaries: RealEsrganBinaries | None = None,
    ) -> None:
        self._host = host
        self._model = model
        self.binaries = binaries or RealEsrganBinaries()

    def upscale(self, source: Path, target: Path) -> None:
        try:
            binary = self.binaries.ensure()
        except UpscalerInstallError as exc:
            raise UpscaleError(f"{exc} {_NEEDS_GPU}") from exc
        argv = [
            *(str(binary), "-i", str(source), "-o", str(target)),
            *("-n", self._model, "-s", SCALE, "-f", "png", "-m", str(binary.parent / "models")),
        ]
        try:
            with _ONE_AT_A_TIME:
                result = self._host.run_managed(
                    argv,
                    cwd=target.parent,
                    input_text="",
                    deadline=Deadline.starting_now(seconds=UPSCALE_SECONDS),
                )
        except CliProcessError as exc:
            raise UpscaleError(f"Upscaling could not start: {exc}. {_NEEDS_GPU}") from exc
        if result.timed_out:
            minutes = round(UPSCALE_SECONDS / 60)
            raise UpscaleError(f"Upscaling took longer than {minutes} minutes. {_NEEDS_GPU}")
        if result.returncode != 0 or not target.is_file():
            if any(failure in result.stderr.lower() for failure in _GPU_FAILURES):
                raise UpscaleError(_NO_GPU)
            why = _last_message(result.stderr) or "it wrote no output"
            raise UpscaleError(f"Upscaling failed ({why}). {_NEEDS_GPU}")


def app_upscaler(host: CliHost) -> Upscaler:
    return RealEsrganUpscaler(host, model=UPSCALER_MODEL)


def _last_message(stderr: str) -> str | None:
    """The last line that isn't a progress percentage."""
    lines = [line.strip() for line in stderr.splitlines()]
    return next((line for line in reversed(lines) if line and not line.endswith("%")), None)
