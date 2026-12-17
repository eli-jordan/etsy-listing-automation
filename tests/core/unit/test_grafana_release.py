"""Installing the pinned Grafana and its SQLite connector. Downloads are faked."""

from __future__ import annotations

import hashlib
import io
import tarfile
import zipfile
from pathlib import Path

import pytest

from etsy_listings.core.performance_dashboard import GrafanaInstallError, GrafanaRelease
from etsy_listings.core.performance_dashboard.release import Archive, Archives

WINDOWS = ("Windows", "AMD64")


def _grafana() -> bytes:
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w:gz") as archive:
        for name in (
            "bin/grafana.exe",
            "conf/defaults.ini",
            "public/app.js",
            "public/app.js.map",
            "docs/manual.md",
            "data/plugins-bundled/mysql/plugin.json",
        ):
            info = tarfile.TarInfo(f"grafana-test/{name}")
            info.size = 4
            archive.addfile(info, io.BytesIO(b"data"))
    return buffer.getvalue()


def _connector() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("sqlite/plugin.json", b"{}")
        archive.writestr("sqlite/module.js.map", b"{}")
    return buffer.getvalue()


FILES = {"https://g.test/grafana.tar.gz": _grafana(), "https://c.test/sqlite.zip": _connector()}


def _archive(url: str, folder: str) -> Archive:
    return Archive(url, hashlib.sha256(FILES[url]).hexdigest(), folder)


ARCHIVES = Archives(
    grafana=_archive("https://g.test/grafana.tar.gz", "grafana-test"),
    connector=_archive("https://c.test/sqlite.zip", "sqlite"),
)


def _serve(url: str, target: Path) -> None:
    target.write_bytes(FILES[url])


def _release(home: Path) -> GrafanaRelease:
    return GrafanaRelease(home=home, fetch=_serve, archives=ARCHIVES, on=WINDOWS)


def test_installs_what_grafana_needs_and_the_whole_connector(tmp_path: Path) -> None:
    release = _release(tmp_path)
    assert not release.installed()

    release.install()

    assert release.installed()
    files = {p.relative_to(release.folder).as_posix() for p in release.folder.rglob("*")}
    assert {name for name in files if (release.folder / name).is_file()} == {
        "bin/grafana.exe",
        "conf/defaults.ini",
        "public/app.js",
        "plugins/sqlite/plugin.json",
        "plugins/sqlite/module.js.map",
    }
    assert [path.name for path in release.root.iterdir()] == [release.folder.name]


def test_replaces_an_older_release_but_keeps_grafanas_data(tmp_path: Path) -> None:
    release = _release(tmp_path)
    (release.root / "12.0.0" / "bin").mkdir(parents=True)
    release.data.mkdir()

    release.install()

    assert {path.name for path in release.root.iterdir()} == {"data", release.folder.name}


def test_a_tampered_download_installs_nothing(tmp_path: Path) -> None:
    def tampered(url: str, target: Path) -> None:
        target.write_bytes(FILES[url] + b"!")

    release = GrafanaRelease(home=tmp_path, fetch=tampered, archives=ARCHIVES, on=WINDOWS)
    with pytest.raises(GrafanaInstallError, match="SHA-256"):
        release.install()

    assert list(release.root.iterdir()) == []


def test_refuses_a_platform_it_has_no_grafana_for(tmp_path: Path) -> None:
    release = GrafanaRelease(home=tmp_path, fetch=_serve, on=("Linux", "x86_64"))

    with pytest.raises(GrafanaInstallError, match="Linux x86_64"):
        release.install()
    assert not release.root.exists()
