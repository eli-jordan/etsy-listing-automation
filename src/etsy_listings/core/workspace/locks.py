"""The process's keyed locks: ``hold`` takes those of listings, mockup templates, listing
templates and conversations, and every other per-record lock (an order's, which its follow-up
shares per ADR-0070, a batch's, a file revision's) is a ``keyed_lock`` too.

``hold`` keys by the resolved, casefolded directory (Windows makes case variants one directory);
no lock covers a second process such as the CLI beside the UI server."""

from __future__ import annotations

import threading
from collections.abc import Callable, Iterator
from contextlib import ExitStack, contextmanager
from pathlib import Path
from typing import TYPE_CHECKING, Literal

if TYPE_CHECKING:
    from etsy_listings.core.workspace.workspace import Workspace

LockDomain = Literal["listing", "mockup-template", "listing-template", "conversation"]

_DIRECTORIES: dict[LockDomain, Callable[[Workspace, str], Path]] = {
    "listing": lambda workspace, name: workspace.listing_dir(name),
    "mockup-template": lambda workspace, name: workspace.template_dir(name),
    "listing-template": lambda workspace, name: workspace.listing_template_dir(name),
    "conversation": lambda workspace, receipt: workspace.conversation_file(receipt),
}

_GUARD = threading.Lock()
_LOCKS: dict[str, threading.RLock] = {}


def keyed_lock(key: str) -> threading.RLock:
    """The process's one re-entrant lock for ``key``: a normalised path, followed by a ``|`` and
    a name when it guards something other than that path."""
    with _GUARD:
        return _LOCKS.setdefault(key, threading.RLock())


@contextmanager
def hold(workspace: Workspace, domain: LockDomain, name: str, *more: str) -> Iterator[None]:
    keys = sorted({_key(workspace, domain, each) for each in (name, *more)})
    with ExitStack() as stack:
        for key in keys:
            stack.enter_context(keyed_lock(key))
        yield


def _key(workspace: Workspace, domain: LockDomain, name: str) -> str:
    directory = _DIRECTORIES[domain](workspace, name)
    resolved = workspace.resolve(directory.relative_to(workspace.root).as_posix(), workspace.root)
    return str(resolved).casefold()
