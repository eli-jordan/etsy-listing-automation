"""Fakes for the layer renderer's runtime: a local Node archive with a matching digest and a
recorded ``npm ci``, so an install needs no network and no real Node (P2, P6)."""

from __future__ import annotations

import hashlib
import io
import tarfile
import zipfile
from collections.abc import Sequence
from pathlib import Path

from etsy_listings.core.layers.runtime import (
    NODE_ASSETS,
    NODE_VERSION,
    LayerRuntime,
    NodeAsset,
    RendererSources,
    Tools,
)

WINDOWS = ("Windows", "AMD64")
LINUX = ("Linux", "x86_64")


def renderer_sources(tmp_path: Path) -> RendererSources:
    folder = tmp_path / "sources"
    folder.mkdir()
    (folder / "render.mjs").write_bytes(b"// bundle\n")
    (folder / "package.json").write_bytes(b'{"name": "renderer"}\n')
    (folder / "package-lock.json").write_bytes(b'{"lockfileVersion": 3}\n')
    return RendererSources(
        script=folder / "render.mjs",
        package=folder / "package.json",
        lockfile=folder / "package-lock.json",
    )


def windows_archive(path: Path) -> NodeAsset:
    top = f"node-v{NODE_VERSION}-win-x64"
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr(f"{top}/node.exe", b"MZ fake node")
        archive.writestr(f"{top}/node_modules/npm/bin/npm-cli.js", b"// npm")
    return NodeAsset(path.name, hashlib.sha256(path.read_bytes()).hexdigest())


def linux_archive(path: Path) -> NodeAsset:
    top = f"node-v{NODE_VERSION}-linux-x64"
    with tarfile.open(path, "w:xz") as archive:
        for name, data in (
            ("bin/node", b"\x7fELF fake node"),
            ("lib/node_modules/npm/bin/npm-cli.js", b"// npm"),
        ):
            info = tarfile.TarInfo(f"{top}/{name}")
            info.size, info.mode = len(data), 0o755
            archive.addfile(info, io.BytesIO(data))
        link = tarfile.TarInfo(f"{top}/bin/npm")
        link.type, link.linkname = tarfile.SYMTYPE, "../lib/node_modules/npm/bin/npm-cli.js"
        archive.addfile(link)
    return NodeAsset(path.name, hashlib.sha256(path.read_bytes()).hexdigest())


class FakeDownload:
    """Serves the local archive for any URL, and records the URLs asked for."""

    def __init__(self, archive: Path) -> None:
        self.archive = archive
        self.urls: list[str] = []

    def __call__(self, url: str, target: Path) -> None:
        self.urls.append(url)
        target.write_bytes(self.archive.read_bytes())


class FakeNpm:
    """Stands in for the pinned Node running ``npm ci``: records it, writes node_modules."""

    def __init__(self) -> None:
        self.calls: list[tuple[list[str], Path]] = []

    def __call__(self, argv: Sequence[str], cwd: Path) -> None:
        self.calls.append((list(argv), cwd))
        assert (cwd / "package-lock.json").is_file()
        (cwd / "node_modules" / "konva").mkdir(parents=True)
        (cwd / "node_modules" / "konva" / "package.json").write_bytes(b"{}")


def fake_layer_runtime(tmp_path: Path, *, corrupt: bool = False) -> LayerRuntime:
    """A Windows runtime under ``tmp_path / "home"`` whose download is a fake Node archive,
    tampered with after its digest was taken when ``corrupt``."""
    archive = tmp_path / NODE_ASSETS[WINDOWS].name
    asset = windows_archive(archive)
    if corrupt:
        archive.write_bytes(archive.read_bytes() + b"tampered")
    return LayerRuntime(
        home=tmp_path / "home",
        on=WINDOWS,
        asset=asset,
        sources=renderer_sources(tmp_path),
        tools=Tools(fetch=FakeDownload(archive), npm=FakeNpm()),
    )
