"""Content-change tokens for in-process caches, never deployment input hashes.

Windows may give consecutive same-size writes identical timestamps and NTFS USNs
identify writes only after the last writable handle closes, so an open writer or
an unsupported filesystem falls back to a content hash."""

from __future__ import annotations

import ctypes
import hashlib
import os
import sys
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from PIL import Image

from etsy_listings.core.bounded_cache import BoundedCache

_SHA256_CACHE: BoundedCache[tuple[str, tuple[int | str, ...]], str] = BoundedCache(2048)
_IMAGE_SIZE_CACHE: BoundedCache[tuple[str, tuple[int | str, ...]], tuple[int, int]] = BoundedCache(
    4096
)

# USN_RECORD_V2 (winioctl.h): the version this reads, and the header bytes
# up to and including its Usn field.
_USN_RECORD_V2 = 2
_USN_HEADER_BYTES = 32

# winioctl.h and winnt.h
_FSCTL_READ_FILE_USN_DATA = 0x900EB
_FILE_READ_DATA = 0x1
_FILE_READ_ATTRIBUTES = 0x80
_FILE_SHARE_READ = 0x1
_FILE_SHARE_DELETE = 0x4
_OPEN_EXISTING = 3


if sys.platform == "win32":

    @lru_cache(maxsize=1)
    def _kernel_api() -> ctypes.WinDLL:
        api = ctypes.WinDLL("kernel32", use_last_error=True)
        api.CreateFileW.argtypes = [
            ctypes.c_wchar_p,
            ctypes.c_uint32,
            ctypes.c_uint32,
            ctypes.c_void_p,
            ctypes.c_uint32,
            ctypes.c_uint32,
            ctypes.c_void_p,
        ]
        api.CreateFileW.restype = ctypes.c_void_p
        api.DeviceIoControl.argtypes = [
            ctypes.c_void_p,
            ctypes.c_uint32,
            ctypes.c_void_p,
            ctypes.c_uint32,
            ctypes.c_void_p,
            ctypes.c_uint32,
            ctypes.c_void_p,
            ctypes.c_void_p,
        ]
        api.CloseHandle.argtypes = [ctypes.c_void_p]
        return api

    def _windows_usn(path: Path) -> int | None:
        # USN reasons coalesce while another writable handle is open, so a USN
        # alone misses an overwrite then. Denying write sharing (an
        # attribute-only handle would skip the check) proves no writer is open;
        # when one is, this fails and the caller hashes the content. Delete
        # sharing still lets an atomic replace through.
        api = _kernel_api()
        handle = api.CreateFileW(
            str(path),
            _FILE_READ_DATA | _FILE_READ_ATTRIBUTES,
            _FILE_SHARE_READ | _FILE_SHARE_DELETE,
            None,
            _OPEN_EXISTING,
            0,
            None,
        )
        if handle in (None, ctypes.c_void_p(-1).value):
            return None
        try:
            buffer = ctypes.create_string_buffer(4096)
            returned = ctypes.c_uint32()
            # With no input buffer the ioctl answers a USN_RECORD_V2.
            # https://learn.microsoft.com/windows/win32/api/winioctl/ni-winioctl-fsctl_read_file_usn_data
            if not api.DeviceIoControl(
                handle,
                _FSCTL_READ_FILE_USN_DATA,
                None,
                0,
                buffer,
                len(buffer),
                ctypes.byref(returned),
                None,
            ):
                return None
            if (
                returned.value < _USN_HEADER_BYTES
                or int.from_bytes(buffer.raw[4:6], "little") != _USN_RECORD_V2
            ):
                return None
            usn = int.from_bytes(buffer.raw[24:32], "little", signed=True)
            return usn if usn > 0 else None
        finally:
            api.CloseHandle(handle)

    def _windows_version(path: Path, stamp: tuple[int | str, ...]) -> tuple[int | str, ...]:
        usn = _windows_usn(path)
        if usn is not None:
            return (*stamp, usn)
        with path.open("rb") as stream:
            return (*stamp, hashlib.file_digest(stream, "sha256").hexdigest())


TreeVersion = tuple[tuple[str, int, int], ...]


def tree_version(directory: Path, *, skip_dirs: frozenset[str] = frozenset()) -> TreeVersion:
    """Stat-only: use it only where the reader that acts on the answer re-reads the files.

    ``skip_dirs`` holds folder names skipped wherever they are, and paths with a ``/``, relative
    to ``directory``, skipped there only."""
    walk = _Walk(str(directory), skip_dirs)
    while walk.pending:
        for entry in _entries(walk.pending.pop()):
            _version_entry(entry, walk)
    walk.found.sort()
    return tuple(walk.found)


@dataclass
class _Walk:
    root: str
    skip_dirs: frozenset[str]
    found: list[tuple[str, int, int]] = field(default_factory=list)
    linked: set[tuple[int, int]] = field(default_factory=set)
    pending: list[str] = field(init=False)

    def __post_init__(self) -> None:
        self.pending = [self.root]

    def skips(self, entry: os.DirEntry[str]) -> bool:
        if entry.name in self.skip_dirs:
            return True
        relative = entry.path[len(self.root) :].lstrip("\\/").replace(os.sep, "/")
        return relative in self.skip_dirs


def _entries(directory: str) -> list[os.DirEntry[str]]:
    try:
        with os.scandir(directory) as entries:
            return list(entries)
    except OSError:
        return []


def _version_entry(entry: os.DirEntry[str], walk: _Walk) -> None:
    # DirEntry answers is_dir and stat for a plain entry from the directory listing itself,
    # with no further syscall on Windows; only a link costs a stat of its target.
    try:
        if entry.is_dir():
            if not walk.skips(entry) and _first_visit(entry, walk.linked):
                walk.pending.append(entry.path)
            return
        stat = entry.stat()
    except OSError:
        return
    walk.found.append((entry.path, stat.st_size, stat.st_mtime_ns))


def _first_visit(entry: os.DirEntry[str], linked: set[tuple[int, int]]) -> bool:
    """Only a symlink or junction can lead back to a folder already walked: one walked through
    another link, or the link's own folder or one above it."""
    if not (entry.is_symlink() or entry.is_junction()):
        return True
    target = Path(entry.path).stat()
    identity = (target.st_dev, target.st_ino)
    if identity in linked or _leads_above(entry.path):
        return False
    linked.add(identity)
    return True


def _leads_above(link: str) -> bool:
    path = Path(link)
    target, here = path.resolve(), path.parent.resolve()
    return here == target or target in here.parents


def file_version(path: Path) -> tuple[int | str, ...]:
    stat = path.stat()
    stamp: tuple[int | str, ...] = (
        stat.st_dev,
        stat.st_ino,
        stat.st_size,
        stat.st_mtime_ns,
        stat.st_ctime_ns,
    )
    if sys.platform == "win32":
        return _windows_version(path, stamp)
    return stamp


def file_sha256(path: Path) -> str:
    """SHA-256 hex digest of ``path``, memoised by its :func:`file_version`."""
    resolved = path.resolve()
    key = (str(resolved).casefold(), file_version(resolved))

    def compute() -> str:
        with resolved.open("rb") as stream:
            return hashlib.file_digest(stream, "sha256").hexdigest()

    return _SHA256_CACHE.get_or_compute(key, compute)


def image_size(path: Path) -> tuple[int, int]:
    """``(width, height)`` of an image file, memoised by its :func:`file_version`."""
    resolved = path.resolve()
    key = (str(resolved).casefold(), file_version(resolved))

    def read_size() -> tuple[int, int]:
        with Image.open(resolved) as image:
            width, height = image.size
            return int(width), int(height)

    return _IMAGE_SIZE_CACHE.get_or_compute(key, read_size)
