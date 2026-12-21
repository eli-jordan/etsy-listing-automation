import hashlib
import json
import os
import tomllib
from pathlib import Path

import pytest

from etsy_listings.core.preparation.installation import (
    REVISIONS,
    NativeInstaller,
    locked_packages,
    worker_environment,
)
from etsy_listings.core.preparation.runtime import ENGINE_VERSION, SetupError

from tests.support.marigold import capabilities_document


def test_status_reuses_verified_report_and_changed_weights_invalidate_it(tmp_path):
    target = tmp_path / "installation"
    project = target / "distribution"
    project.mkdir(parents=True)
    (project / "uv.lock").write_text(
        '[[package]]\nname="etsy-marigold-worker"\nversion="1.0.0"', encoding="utf-8"
    )
    weights = tmp_path / "weights"
    descriptors = {}
    for revision in REVISIONS:
        folder = weights / revision
        folder.mkdir(parents=True)
        path = folder / "weights.safetensors"
        path.write_bytes(b"valid pinned weights")
        descriptors[revision] = {
            "weights.safetensors": {
                "size": path.stat().st_size,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        }
    (target / "installation.json").write_text(
        json.dumps(
            {
                "schema_version": 1,
                "engine_version": "1.0.0",
                "files": {},
                "weights": descriptors,
            }
        ),
        encoding="utf-8",
    )
    calls = []
    packages = {"etsy-marigold-worker": "1.0.0"}

    def runner(command, **kwargs):
        calls.append(command)
        return json.dumps({**capabilities_document(), "installed_packages": packages})

    installer = NativeInstaller(command_runner=runner)
    assert installer.inspect(target, weights, "1.0.0").available
    assert installer.inspect(target, weights, "1.0.0").available
    assert len(calls) == 1
    # A restarted server answers from the recorded verification, without the worker.
    assert NativeInstaller(command_runner=runner).inspect(target, weights, "1.0.0").available
    assert len(calls) == 1
    # Setup and update always re-verify.
    assert installer.verify(target, weights, "1.0.0").available
    assert len(calls) == 2
    packages["unlocked-library"] = "9.9.9"
    manifest_file = target / "installation.json"
    manifest_file.write_text(manifest_file.read_text() + " ", encoding="utf-8")
    assert not installer.inspect(target, weights, "1.0.0").available
    (weights / REVISIONS[0] / "weights.safetensors").write_bytes(b"damaged")
    report = installer.inspect(target, weights, "1.0.0")
    assert not report.available
    assert "integrity" in report.problem


def test_same_size_damage_is_caught_by_explicit_verification_only(tmp_path):
    """The trade-off: everyday status trusts unchanged sizes and times."""
    target = tmp_path / "installation"
    (target / "distribution").mkdir(parents=True)
    (target / "distribution" / "uv.lock").write_text(
        '[[package]]\nname="etsy-marigold-worker"\nversion="1.0.0"', encoding="utf-8"
    )
    weights = tmp_path / "weights"
    descriptors = {}
    for revision in REVISIONS:
        (weights / revision).mkdir(parents=True)
        path = weights / revision / "weights.safetensors"
        path.write_bytes(b"valid pinned weights")
        descriptors[revision] = {
            "weights.safetensors": {
                "size": path.stat().st_size,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        }
    (target / "installation.json").write_text(
        json.dumps(
            {"schema_version": 1, "engine_version": "1.0.0", "files": {}, "weights": descriptors}
        ),
        encoding="utf-8",
    )

    def runner(command, **kwargs):
        return json.dumps(capabilities_document())

    installer = NativeInstaller(command_runner=runner)
    assert installer.verify(target, weights, "1.0.0").available
    damaged = weights / REVISIONS[0] / "weights.safetensors"
    stat = damaged.stat()
    damaged.write_bytes(b"xalid pinned weights")
    os.utime(damaged, ns=(stat.st_atime_ns, stat.st_mtime_ns))
    assert installer.inspect(target, weights, "1.0.0").available
    report = installer.verify(target, weights, "1.0.0")
    assert not report.available
    assert "integrity" in report.problem
    # A failed verification is not remembered as a pass.
    assert not installer.inspect(target, weights, "1.0.0").available


DISTRIBUTION = Path(__file__).parents[3] / "src/etsy_listings/core/preparation/distribution"
WINDOWS = {"sys_platform": "win32", "platform_machine": "AMD64", "platform_system": "Windows"}
MAC = {"sys_platform": "darwin", "platform_machine": "arm64", "platform_system": "Darwin"}


@pytest.mark.parametrize(
    ("machine", "torch", "only_here", "elsewhere"),
    [
        (WINDOWS, "2.8.0+cu128", "colorama", "hf-xet"),
        (MAC, "2.8.0", "hf-xet", "colorama"),
    ],
)
def test_the_worker_lock_is_read_for_the_platform_it_installs_on(
    machine, torch, only_here, elsewhere
):
    lock = tomllib.loads(
        (DISTRIBUTION / "uv.lock").read_text(encoding="utf-8"),
    )
    packages = locked_packages(lock, {**worker_environment(), **machine})
    assert packages["etsy-marigold-worker"] == ENGINE_VERSION
    assert packages["torch"] == torch
    assert only_here in packages
    assert elsewhere not in packages


def test_a_lock_entry_matching_two_packages_is_refused():
    lock = {
        "package": [
            {
                "name": "etsy-marigold-worker",
                "version": "1.0.0",
                "dependencies": [{"name": "torch"}],
            },
            {"name": "torch", "version": "2.8.0"},
            {"name": "torch", "version": "2.8.0+cu128"},
        ]
    }
    with pytest.raises(SetupError, match="Ambiguous"):
        locked_packages(lock, worker_environment())


def test_a_worker_without_a_gpu_is_not_available(tmp_path):
    target = tmp_path / "installation"
    (target / "distribution").mkdir(parents=True)
    (target / "distribution" / "uv.lock").write_text(
        '[[package]]\nname="etsy-marigold-worker"\nversion="1.0.0"', encoding="utf-8"
    )
    (target / "installation.json").write_text(
        json.dumps({"schema_version": 1, "engine_version": "1.0.0", "files": {}, "weights": {}}),
        encoding="utf-8",
    )
    tmp_path.joinpath("weights").mkdir()

    def runner(command, **kwargs):
        return json.dumps({**capabilities_document(), "cuda": False})

    report = NativeInstaller(command_runner=runner).verify(target, tmp_path / "weights", "1.0.0")
    assert not report.available
