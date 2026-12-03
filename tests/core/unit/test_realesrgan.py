"""The pinned realesrgan-ncnn-vulkan the app upscales print files with: which binary runs,
installing the pinned release and its models, and running it through the ``CliHost``
(ADR-0068; plan PR 16). Provisioning mirrors restic's (``test_restic_binary.py``).

Downloads are faked: ``fetch`` writes the bytes a URL would serve. No test runs the real
binary; a scripted host answers for it. Every test passes ``home`` under ``tmp_path`` and
proves the real home is untouched.
"""

from __future__ import annotations

import hashlib
import io
import zipfile
from pathlib import Path

import pytest

from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.imaging.realesrgan import (
    REALESRGAN_BINARY_ENV_VAR,
    RELEASE_TAG,
    PinnedFile,
    RealEsrganBinaries,
    RealEsrganUpscaler,
    ReleaseAsset,
    UpscaleError,
    UpscalerInstallError,
)

from tests.support.cli_host import ScriptedCliHost, finished

BINARY = b"realesrgan-ncnn-vulkan stand-in"
MODEL = b"x4plus weights stand-in"
RELEASE = f"https://github.com/xinntao/Real-ESRGAN/releases/download/{RELEASE_TAG}"


@pytest.fixture(autouse=True)
def real_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    home = tmp_path / "real-home"
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: home))
    monkeypatch.delenv(REALESRGAN_BINARY_ENV_VAR, raising=False)
    return home


def _zip(model: bytes = MODEL) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("README_windows.md", b"not the binary")
        archive.writestr("realesrgan-ncnn-vulkan.exe", BINARY)
        archive.writestr("vcomp140.dll", b"openmp")
        archive.writestr("models/realesrgan-x4plus.bin", model)
        archive.writestr("onepiece_demo.mp4", b"not needed")
    return buffer.getvalue()


def _asset(archive: bytes) -> ReleaseAsset:
    return ReleaseAsset(
        name="realesrgan-ncnn-vulkan-test.zip",
        sha256=hashlib.sha256(archive).hexdigest(),
        binary="realesrgan-ncnn-vulkan.exe",
        files=(
            PinnedFile("vcomp140.dll"),
            PinnedFile("models/realesrgan-x4plus.bin", hashlib.sha256(MODEL).hexdigest()),
        ),
    )


class Served:
    def __init__(self, archive: bytes) -> None:
        self.archive = archive
        self.urls: list[str] = []

    def __call__(self, url: str, target: Path) -> None:
        self.urls.append(url)
        target.write_bytes(self.archive)


def _binaries(
    home: Path, archive: bytes, asset: ReleaseAsset | None = None
) -> tuple[RealEsrganBinaries, Served]:
    served = Served(archive)
    asset = asset or _asset(archive)
    return RealEsrganBinaries(home=home, fetch=served, asset=asset, on=("Windows", "AMD64")), served


def _installed_tree(root: Path) -> list[str]:
    return sorted(p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file())


# ------------------------------------------------------------------ provisioning


def test_installing_unpacks_the_binary_and_its_models_under_the_user_directory(
    tmp_path: Path, real_home: Path
) -> None:
    archive = _zip()
    binaries, served = _binaries(tmp_path / "home", archive)

    installed = binaries.install()

    release = tmp_path / "home" / ".etsy-listings" / "realesrgan-ncnn-vulkan" / RELEASE_TAG
    assert installed == release / "realesrgan-ncnn-vulkan.exe"
    assert installed.read_bytes() == BINARY
    assert _installed_tree(release) == [
        "models/realesrgan-x4plus.bin",
        "realesrgan-ncnn-vulkan.exe",
        "vcomp140.dll",
    ]
    assert served.urls == [f"{RELEASE}/realesrgan-ncnn-vulkan-test.zip"]
    assert not real_home.exists()


def test_an_archive_checksum_mismatch_is_refused_and_leaves_nothing_installed(
    tmp_path: Path, real_home: Path
) -> None:
    binaries, _ = _binaries(tmp_path, _zip(b"tampered"), _asset(_zip()))

    with pytest.raises(UpscalerInstallError, match="SHA-256"):
        binaries.install()

    assert binaries.installed() is None
    assert list(binaries.root.iterdir()) == []
    assert not real_home.exists()


def test_a_model_checksum_mismatch_is_refused_even_in_a_pinned_archive(tmp_path: Path) -> None:
    """The model files carry their own digests, so the pinned weights are what upscale."""
    tampered = _zip(b"other weights")
    binaries, _ = _binaries(tmp_path, tampered, _asset(tampered))

    with pytest.raises(UpscalerInstallError, match=r"realesrgan-x4plus\.bin.*SHA-256"):
        binaries.install()

    assert list(binaries.root.iterdir()) == []


def test_a_failed_download_leaves_nothing_installed(tmp_path: Path) -> None:
    def offline(url: str, target: Path) -> None:
        target.write_bytes(b"partial")
        raise OSError("connection reset")

    binaries = RealEsrganBinaries(home=tmp_path, fetch=offline, asset=_asset(_zip()))

    with pytest.raises(UpscalerInstallError, match="connection reset"):
        binaries.install()

    assert list(binaries.root.iterdir()) == []


def test_an_installed_release_is_not_downloaded_again(tmp_path: Path) -> None:
    binaries, served = _binaries(tmp_path, _zip())
    first = binaries.install()

    assert binaries.ensure() == first
    assert binaries.install() == first
    assert len(served.urls) == 1


def test_nothing_is_installed_until_asked(tmp_path: Path) -> None:
    binaries, served = _binaries(tmp_path, _zip())

    assert binaries.locate() is None
    assert served.urls == []
    assert not (tmp_path / ".etsy-listings").exists()


def test_the_environment_variable_names_another_binary_and_nothing_downloads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    own = tmp_path / "tools" / "realesrgan-ncnn-vulkan"
    monkeypatch.setenv(REALESRGAN_BINARY_ENV_VAR, str(own))
    binaries, served = _binaries(tmp_path, _zip())

    assert binaries.ensure() == own
    assert served.urls == []


def test_an_unsupported_platform_is_refused_by_name(tmp_path: Path) -> None:
    with pytest.raises(UpscalerInstallError, match="Linux aarch64"):
        RealEsrganBinaries(home=tmp_path, on=("Linux", "aarch64")).install()


@pytest.mark.parametrize(
    ("system", "machine", "suffix"),
    [
        ("Windows", "AMD64", "windows.zip"),
        ("Darwin", "arm64", "macos.zip"),
        ("Darwin", "x86_64", "macos.zip"),
        ("Linux", "x86_64", "ubuntu.zip"),
    ],
)
def test_each_supported_platform_downloads_its_own_release(
    tmp_path: Path, system: str, machine: str, suffix: str
) -> None:
    served = Served(b"not the pinned archive")
    binaries = RealEsrganBinaries(home=tmp_path, fetch=served, on=(system, machine))

    with pytest.raises(UpscalerInstallError, match="SHA-256"):
        binaries.install()

    assert served.urls == [f"{RELEASE}/realesrgan-ncnn-vulkan-20220424-{suffix}"]


# ------------------------------------------------------------------ upscaling


def _upscaler(
    tmp_path: Path, answer: ProcessResult, *, writes: bool = True
) -> tuple[RealEsrganUpscaler, ScriptedCliHost]:
    binaries, _ = _binaries(tmp_path / "home", _zip())

    def run(argv: list[str], **_: object) -> ProcessResult:
        if writes:
            Path(argv[argv.index("-o") + 1]).write_bytes(b"upscaled")
        return answer

    host = ScriptedCliHost(managed={(): run})
    return RealEsrganUpscaler(host, model="realesrgan-x4plus", binaries=binaries), host


def test_an_upscale_runs_the_pinned_binary_with_the_chosen_model_at_4x(tmp_path: Path) -> None:
    upscaler, host = _upscaler(tmp_path, finished())
    source, target = tmp_path / "approved.png", tmp_path / "print" / "upscaled.png"
    target.parent.mkdir()

    upscaler.upscale(source, target)

    binary = upscaler.binaries.pinned
    assert host.last_managed.argv == [
        str(binary),
        "-i",
        str(source),
        "-o",
        str(target),
        "-n",
        "realesrgan-x4plus",
        "-s",
        "4",
        "-f",
        "png",
        "-m",
        str(binary.parent / "models"),
    ]
    assert target.read_bytes() == b"upscaled"


@pytest.mark.parametrize(
    ("answer", "writes", "reason"),
    [
        (finished(stderr="12.50%\nout of memory\n25.00%\n", returncode=255), False, "memory"),
        (finished(), False, "no output"),
        (ProcessResult(None, "", "", timed_out=True, cancelled=False), False, "minutes"),
    ],
)
def test_a_failed_upscale_says_why_and_points_at_a_supplied_print_file(
    tmp_path: Path, answer: ProcessResult, *, writes: bool, reason: str
) -> None:
    upscaler, _ = _upscaler(tmp_path, answer, writes=writes)

    with pytest.raises(UpscaleError, match=reason) as failed:
        upscaler.upscale(tmp_path / "approved.png", tmp_path / "upscaled.png")

    assert "design print-file" in str(failed.value)
    assert "%" not in str(failed.value)


NO_GPU = (
    "This computer has no working Vulkan GPU, and realesrgan-ncnn-vulkan has no CPU mode, so "
    "the app can't upscale any print file here."
)


@pytest.mark.parametrize(
    "stderr",
    [
        "[0 NVIDIA GeForce RTX 3070]\ninvalid gpu device\n",
        "vkCreateInstance failed -9\n",
        "vkEnumeratePhysicalDevices failed -3\n",
    ],
)
def test_no_working_vulkan_gpu_says_so_and_what_to_do(tmp_path: Path, stderr: str) -> None:
    """ADR-0068 and the upscaler spike: there is no CPU path, so every print file would block
    on such a machine until a GPU works or the print file is supplied by hand."""
    upscaler, _ = _upscaler(tmp_path, finished(stderr=stderr, returncode=255), writes=False)

    with pytest.raises(UpscaleError) as failed:
        upscaler.upscale(tmp_path / "approved.png", tmp_path / "upscaled.png")

    reason = str(failed.value)
    assert reason.startswith(NO_GPU)
    for step in ("graphics driver", "design print-file", "Retry now"):
        assert step in reason


def test_an_install_that_fails_is_an_upscale_failure(tmp_path: Path) -> None:
    binaries, _ = _binaries(tmp_path, _zip(b"tampered"), _asset(_zip()))
    upscaler = RealEsrganUpscaler(ScriptedCliHost(), model="realesrgan-x4plus", binaries=binaries)

    with pytest.raises(UpscaleError, match="SHA-256"):
        upscaler.upscale(tmp_path / "approved.png", tmp_path / "upscaled.png")
