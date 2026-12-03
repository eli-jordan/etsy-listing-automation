"""Installing a pinned release into the user directory: download, digest check, and a staging
directory beside the release renamed into place only once complete, removed on any failure.
restic (``core/backup/installation.py``) and realesrgan-ncnn-vulkan (ADR-0068,
``core/imaging/realesrgan.py``) are installed this way."""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Callable
from pathlib import Path

from etsy_listings.core.workspace.trees import remove_tree

DOWNLOAD_TIMEOUT_SECONDS = 120.0

Fetch = Callable[[str, Path], None]
"""Download the URL into the file at the path."""


class InstallationError(Exception):
    pass


def download(url: str, target: Path) -> None:
    import httpx  # noqa: PLC0415 -- httpx loads only for an explicit install

    try:
        with (
            # GitHub redirects release files to its object store.
            httpx.stream(
                "GET", url, follow_redirects=True, timeout=DOWNLOAD_TIMEOUT_SECONDS
            ) as reply,
            target.open("wb") as stream,
        ):
            reply.raise_for_status()
            for chunk in reply.iter_bytes():
                stream.write(chunk)
    except httpx.HTTPError as exc:
        raise InstallationError(f"downloading {url} failed: {exc}") from exc


def fetch_verified(fetch: Fetch, url: str, archive: Path, sha256: str) -> None:
    try:
        fetch(url, archive)
    except OSError as exc:
        raise InstallationError(f"downloading {url} failed: {exc}") from exc
    check_digest(archive, sha256)


def check_digest(path: Path, expected: str) -> None:
    with path.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != expected:
        raise InstallationError(
            f"{path.name} has SHA-256 {actual}, not the pinned {expected}. Nothing was installed."
        )


def install_release(
    release: Path, fill: Callable[[Path], None], *, done: Callable[[], bool], label: str
) -> None:
    """``fill`` writes the release into a staging directory, which then becomes ``release``.
    An install that loses a race to another keeps the winner's when ``done`` says it is
    complete."""
    staging = release.parent / f".staging-{uuid.uuid4().hex}"
    staging.mkdir(parents=True)
    try:
        fill(staging)
        try:
            staging.rename(release)
        except OSError:
            if not done():
                raise
            remove_tree(staging)
    except BaseException as exc:
        _discard(staging, exc, label)
        raise


def _discard(staging: Path, failure: BaseException, label: str) -> None:
    if not staging.exists():
        return
    try:
        remove_tree(staging)
    except OSError as cleanup:
        failure.add_note(f"Unfinished {label} install remains for cleanup: {staging}: {cleanup}")
