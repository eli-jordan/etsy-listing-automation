"""Tells who draws an order's mockups that they changed: a version was stored, or the order got
another mockup or position."""

from __future__ import annotations

import threading
from collections.abc import Callable

from etsy_listings.core.orders.model import CustomPart
from etsy_listings.core.workspace.workspace import Workspace

_GUARD = threading.Lock()
_WATCHERS: dict[str, list[Callable[[int], object]]] = {}


def watch_mockups(workspace: Workspace, told: Callable[[int], object]) -> Callable[[], None]:
    """``told`` gets each receipt on the thread that saved it, often under the order's lock, so
    it may only note it. Returns what stops the watch."""
    key = _key(workspace)
    with _GUARD:
        _WATCHERS.setdefault(key, []).append(told)

    def stop() -> None:
        with _GUARD:
            _WATCHERS[key] = [other for other in _WATCHERS[key] if other != told]

    return stop


def tell_if_changed(workspace: Workspace, before: CustomPart, after: CustomPart) -> None:
    added = {v.id for v in after.versions} - {v.id for v in before.versions}
    if not added and after.mockup == before.mockup:
        return
    with _GUARD:
        watchers = list(_WATCHERS.get(_key(workspace), ()))
    for told in watchers:
        told(after.receipt)


def _key(workspace: Workspace) -> str:
    return str(workspace.root.absolute()).casefold()
