"""The layer renderer's runtime: a pinned Node and the renderer packages, per user (P2, P6).

No network and no real Node: the download is a local archive with a matching digest, and
``npm ci`` is a recorded stand-in that writes what the real one would."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

import pytest

from etsy_listings.core.layers.runtime import (
    NODE_ASSETS,
    NODE_VERSION,
    LayerRuntime,
    LayerRuntimeError,
    NodeAsset,
    RendererSources,
    Tools,
)

from tests.support.layer_runtime import (
    LINUX,
    WINDOWS,
    FakeDownload,
    FakeNpm,
    linux_archive,
    renderer_sources,
    windows_archive,
)


def _runtime(
    tmp_path: Path,
    asset: NodeAsset,
    download: FakeDownload,
    *,
    on=WINDOWS,
    npm: FakeNpm | None = None,
) -> LayerRuntime:
    return LayerRuntime(
        home=tmp_path / "home",
        on=on,
        asset=asset,
        sources=renderer_sources(tmp_path),
        tools=Tools(fetch=download, npm=npm or FakeNpm()),
    )


def test_install_puts_node_the_packages_and_the_bundle_under_the_given_home(
    tmp_path: Path,
) -> None:
    npm = FakeNpm()
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    download = FakeDownload(archive)
    runtime = _runtime(tmp_path, windows_archive(archive), download, npm=npm)
    assert runtime.installed() is None

    installed = runtime.install()

    home = tmp_path / "home" / ".etsy-listings"
    assert installed.node == home / "node" / NODE_VERSION / "node.exe"
    assert installed.node.read_bytes() == b"MZ fake node"
    assert installed.script.read_bytes() == b"// bundle\n"
    assert installed.script.parent.parent == home / "layer-renderer"
    assert (installed.script.parent / "node_modules" / "konva").is_dir()
    [(argv, _cwd)] = npm.calls
    assert argv[:2] == [
        str(installed.node),
        str(installed.node.parent / "node_modules" / "npm" / "bin" / "npm-cli.js"),
    ]
    assert argv[2:4] == ["ci", "--omit=dev"]
    assert download.urls == [f"https://nodejs.org/dist/v{NODE_VERSION}/{archive.name}"]
    assert runtime.installed() == installed
    assert installed.command() == [str(installed.node), str(installed.script)]


def test_a_second_install_and_ensure_reuse_what_is_there(tmp_path: Path) -> None:
    npm = FakeNpm()
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    download = FakeDownload(archive)
    runtime = _runtime(tmp_path, windows_archive(archive), download, npm=npm)
    first = runtime.install()
    assert runtime.install() == first
    assert runtime.ensure() == first
    assert len(npm.calls) == 1
    assert len(download.urls) == 1


def test_ensure_installs_lazily(tmp_path: Path) -> None:
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    runtime = _runtime(tmp_path, windows_archive(archive), FakeDownload(archive))
    assert runtime.ensure() == runtime.installed()


def test_a_new_bundle_is_copied_beside_the_same_packages(tmp_path: Path) -> None:
    npm = FakeNpm()
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    runtime = _runtime(tmp_path, windows_archive(archive), FakeDownload(archive), npm=npm)
    first = runtime.install()
    runtime.sources.script.write_bytes(b"// a newer bundle\n")

    second = runtime.ensure()

    assert second.script != first.script
    assert second.script.parent == first.script.parent
    assert second.script.read_bytes() == b"// a newer bundle\n"
    assert len(npm.calls) == 1


def test_linux_unpacks_the_tarball_with_its_executable_and_links(tmp_path: Path) -> None:
    npm = FakeNpm()
    archive = tmp_path / NODE_ASSETS[LINUX].name
    runtime = _runtime(tmp_path, linux_archive(archive), FakeDownload(archive), on=LINUX, npm=npm)

    installed = runtime.install()

    assert (
        installed.node
        == tmp_path / "home" / ".etsy-listings" / "node" / NODE_VERSION / "bin" / "node"
    )
    assert installed.node.read_bytes() == b"\x7fELF fake node"
    [(argv, _cwd)] = npm.calls
    assert argv[1].endswith(str(Path("lib/node_modules/npm/bin/npm-cli.js")))


def test_a_corrupt_download_is_refused_and_installs_nothing(tmp_path: Path) -> None:
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    asset = windows_archive(archive)
    archive.write_bytes(archive.read_bytes() + b"tampered")
    npm = FakeNpm()
    runtime = _runtime(tmp_path, asset, FakeDownload(archive), npm=npm)

    with pytest.raises(LayerRuntimeError, match=r"SHA-256.*etsy-listings setup"):
        runtime.install()

    assert runtime.installed() is None
    assert npm.calls == []
    node_root = tmp_path / "home" / ".etsy-listings" / "node"
    assert list(node_root.iterdir()) == []


def test_a_failed_npm_ci_names_setup_and_leaves_no_half_install(tmp_path: Path) -> None:
    def failing(argv: Sequence[str], cwd: Path) -> None:
        (cwd / "node_modules").mkdir()
        raise OSError("registry unreachable")

    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    runtime = LayerRuntime(
        home=tmp_path / "home",
        on=WINDOWS,
        asset=windows_archive(archive),
        sources=renderer_sources(tmp_path),
        tools=Tools(fetch=FakeDownload(archive), npm=failing),
    )

    with pytest.raises(LayerRuntimeError, match=r"registry unreachable.*etsy-listings setup"):
        runtime.install()

    assert not (tmp_path / "home" / ".etsy-listings" / "layer-renderer").exists() or not any(
        (tmp_path / "home" / ".etsy-listings" / "layer-renderer").iterdir()
    )


def test_an_unbuilt_checkout_says_how_to_build_the_bundle(tmp_path: Path) -> None:
    sources = renderer_sources(tmp_path)
    sources.script.unlink()
    runtime = LayerRuntime(home=tmp_path / "home", on=WINDOWS, sources=sources)
    with pytest.raises(LayerRuntimeError, match="npm run build"):
        runtime.ensure()


def test_an_unknown_platform_is_a_clear_refusal(tmp_path: Path) -> None:
    runtime = LayerRuntime(
        home=tmp_path / "home", on=("Plan9", "mips"), sources=renderer_sources(tmp_path)
    )
    with pytest.raises(LayerRuntimeError, match="Plan9 mips"):
        runtime.install()


def test_every_pinned_node_is_the_same_version_with_a_digest() -> None:
    assert NODE_ASSETS[WINDOWS].name == f"node-v{NODE_VERSION}-win-x64.zip"
    for asset in NODE_ASSETS.values():
        assert f"node-v{NODE_VERSION}-" in asset.name
        assert len(asset.sha256) == 64


def test_the_checkout_sources_are_the_renderer_package_and_its_bundle() -> None:
    sources = RendererSources.find()
    assert sources.package.name == "package.json"
    assert sources.package.parent.name == "renderer"
    assert sources.lockfile.is_file()
    assert sources.script.name == "render.mjs"


def test_the_renderer_pins_the_editors_konva() -> None:
    """Parity holds only while both sides draw with the same Konva (P6)."""
    import json

    sources = RendererSources.find()
    renderer = json.loads(sources.package.read_text(encoding="utf-8"))["dependencies"]
    editor = json.loads((sources.package.parents[1] / "package.json").read_text(encoding="utf-8"))
    assert renderer["konva"] == editor["dependencies"]["konva"]
    assert renderer["@napi-rs/canvas"] == "1.2.1"


def test_a_new_bundle_replaces_the_old_copies_but_keeps_the_packages(tmp_path: Path) -> None:
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    runtime = _runtime(tmp_path, windows_archive(archive), FakeDownload(archive))
    first = runtime.install()
    unrelated = first.script.parent / "notes.txt"
    unrelated.write_bytes(b"kept")
    runtime.sources.script.write_bytes(b"// a newer bundle\n")

    second = runtime.ensure()

    folder = second.script.parent
    assert sorted(p.name for p in folder.glob("render-*.mjs")) == [second.script.name]
    assert not first.script.exists()
    assert (folder / "node_modules" / "konva" / "package.json").is_file()
    assert (folder / "package-lock.json").is_file()
    assert unrelated.read_bytes() == b"kept"


def test_an_old_bundle_a_running_worker_holds_is_left_for_later(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    runtime = _runtime(tmp_path, windows_archive(archive), FakeDownload(archive))
    first = runtime.install()
    runtime.sources.script.write_bytes(b"// a newer bundle\n")
    unlink = Path.unlink

    def held(path: Path, *, missing_ok: bool = False) -> None:
        if path == first.script:
            raise PermissionError("in use")
        unlink(path, missing_ok=missing_ok)

    monkeypatch.setattr(Path, "unlink", held)

    second = runtime.ensure()

    assert second.script.is_file()
    assert first.script.is_file()


def test_identity_names_the_bundle_and_packages_without_installing(tmp_path: Path) -> None:
    """What the render stage hashes as the renderer version (technical design, *Render
    stage*): known before Node starts, so an unchanged layered listing plans without it."""
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    runtime = _runtime(tmp_path, windows_archive(archive), FakeDownload(archive))
    first = runtime.identity()

    assert not (tmp_path / "home").exists()
    runtime.sources.script.write_bytes(b"// a newer bundle\n")
    second = runtime.identity()
    runtime.sources.lockfile.write_bytes(b'{"lockfileVersion": 4}\n')

    assert len({first, second, runtime.identity()}) == 3
