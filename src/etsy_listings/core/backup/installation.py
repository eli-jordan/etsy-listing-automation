"""Installing the pinned restic: download, digest check, unpack, rename.

Everything happens in a staging directory beside the target, renamed into place
only once the binary is complete and removed on any failure (``pinned_release``)."""

from __future__ import annotations

import bz2
import shutil
import sys
import zipfile
from pathlib import Path
from typing import TYPE_CHECKING

from etsy_listings.core.pinned_release import (
    Fetch,
    InstallationError,
    fetch_verified,
    install_release,
)

if TYPE_CHECKING:
    from etsy_listings.core.backup.binary import ReleaseAsset


def install(asset: ReleaseAsset, *, url: str, target: Path, fetch: Fetch) -> Path:
    def fill(staging: Path) -> None:
        archive = staging / asset.name
        fetch_verified(fetch, url, archive, asset.sha256)
        _unpack(archive, asset, staging / target.name)
        archive.unlink()

    install_release(target.parent, fill, done=target.is_file, label="restic")
    return target


def _unpack(archive: Path, asset: ReleaseAsset, binary: Path) -> None:
    with binary.open("wb") as out:
        if asset.unpack == "bz2":
            with bz2.open(archive, "rb") as source:
                shutil.copyfileobj(source, out)
        else:
            with zipfile.ZipFile(archive) as bundle:
                if asset.member not in bundle.namelist():
                    raise InstallationError(f"{archive.name} does not contain {asset.member}")
                with bundle.open(asset.member) as source:
                    shutil.copyfileobj(source, out)
    if sys.platform != "win32":
        binary.chmod(0o755)
