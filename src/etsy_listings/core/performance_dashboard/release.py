"""The pinned Grafana and its SQLite connector, installed per user (``core/pinned_release.py``)."""

from __future__ import annotations

import contextlib
import platform
import uuid
from collections.abc import Callable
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
    unpack_folder,
)
from etsy_listings.core.user_directory import user_directory
from etsy_listings.core.workspace.trees import remove_tree

GRAFANA_VERSION: Final = "13.4.0"
CONNECTOR_VERSION: Final = "4.1.3"

_KEPT: Final = ("bin/", "conf/", "public/", "LICENSE", "NOTICE.md", "VERSION")
"""What Grafana needs to run. Left out are its manual and the connectors to other databases it
bundles, each of which it would start as a process of its own."""


class GrafanaInstallError(UserFacingError):
    pass


@dataclass(frozen=True)
class Archive:
    url: str
    sha256: str
    folder: str
    """The archive's one top-level folder."""


@dataclass(frozen=True)
class Archives:
    grafana: Archive
    connector: Archive


def _grafana(build: str, sha256: str) -> Archive:
    # The digest is the one Grafana publishes beside the file, at <url>.sha256.
    return Archive(
        f"https://dl.grafana.com/grafana/release/{GRAFANA_VERSION}/"
        f"grafana_{GRAFANA_VERSION}_47910217634_{build}.tar.gz",
        sha256,
        f"grafana-{GRAFANA_VERSION}",
    )


_CONNECTOR: Final = Archive(
    "https://github.com/fr-ser/grafana-sqlite-datasource/releases/download/"
    f"v{CONNECTOR_VERSION}/frser-sqlite-datasource-{CONNECTOR_VERSION}.zip",
    "bab71b796ecbb230bfe0fa66c32cde8693f4e014db24724c9c14702ff653d7ee",
    "frser-sqlite-datasource",
)
"""Carries the connector's backend for every platform Grafana runs on."""

PINNED: Final[dict[tuple[str, str], Archives]] = {
    ("Windows", "AMD64"): Archives(
        grafana=_grafana(
            "windows_amd64", "f08399b77b1725de5bdd127d819c642ce8c90bd00ace72f7a7215916ce610029"
        ),
        connector=_CONNECTOR,
    ),
    ("Darwin", "arm64"): Archives(
        grafana=_grafana(
            "darwin_arm64", "254f19bbc0fd3ec8a6b120ae5e5225d3f553b73e3741f1effe825e7b0d6afcf5"
        ),
        connector=_CONNECTOR,
    ),
}


def _kept(path: str) -> bool:
    return path.startswith(_KEPT) and not path.endswith(".map")


class GrafanaRelease:
    """``home`` keeps tests out of the real ``~/.etsy-listings``."""

    def __init__(
        self,
        *,
        home: Path | None = None,
        fetch: Fetch = download,
        archives: Archives | None = None,
        on: tuple[str, str] | None = None,
    ) -> None:
        """``on`` is the platform as ``(system, machine)``, ``platform``'s own by default."""
        self.root = user_directory(home) / "grafana"
        self.folder = self.root / f"{GRAFANA_VERSION}-sqlite-{CONNECTOR_VERSION}"
        self.data = self.root / "data"
        """Grafana's own database, settings and logs, kept when the release changes."""
        self._fetch = fetch
        self._platform = on or (platform.system(), platform.machine())
        self._archives = archives or PINNED.get(self._platform)

    @property
    def binary(self) -> Path:
        name = "grafana.exe" if self._platform[0] == "Windows" else "grafana"
        return self.folder / "bin" / name

    @property
    def plugins(self) -> Path:
        return self.folder / "plugins"

    def installed(self) -> bool:
        return self.binary.is_file()

    def install(self) -> None:
        archives = self._archives
        if self._platform not in PINNED or archives is None:
            raise GrafanaInstallError(
                "The performance dashboard runs on 64-bit Windows and Apple silicon Macs only, "
                f"not {self._platform[0]} {self._platform[1]}. "
                "docs/guides/performance-timings.md has queries to run instead."
            )
        try:
            install_release(
                self.folder,
                lambda staging: self._fill(archives, staging),
                done=self.installed,
                label="Grafana",
            )
        except (InstallationError, OSError) as exc:
            raise GrafanaInstallError(
                f"Could not install Grafana {GRAFANA_VERSION}: {exc}. Run the command again to "
                "retry."
            ) from exc
        self._remove_other_releases()

    def _fill(self, archives: Archives, staging: Path) -> None:
        self._unpack(archives.grafana, staging, _kept)
        connector = archives.connector
        # Every file stays: Grafana refuses a signed plugin that has one missing.
        self._unpack(connector, staging / "plugins" / connector.folder)

    def _unpack(
        self, archive: Archive, target: Path, keep: Callable[[str], bool] = lambda _: True
    ) -> None:
        name = archive.url.rsplit("/", 1)[-1]
        file = self.root / f".{uuid.uuid4().hex}-{name}"
        try:
            fetch_verified(self._fetch, archive.url, file, archive.sha256)
            unpack_folder(file, archive.folder, target, keep=keep)
        finally:
            file.unlink(missing_ok=True)

    def _remove_other_releases(self) -> None:
        for old in self.root.iterdir():
            if old not in (self.folder, self.data) and not old.name.startswith("."):
                # Another checkout may be running it.
                with contextlib.suppress(OSError):
                    remove_tree(old)
