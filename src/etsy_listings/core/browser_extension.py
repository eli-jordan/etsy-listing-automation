"""The built Chrome extension the seller loaded unpacked (ADR-0066, extension-updates.md).

``scripts/build_extension.py`` builds it into one fixed folder in the app's user directory
and stamps the same ``<commit>[-dirty]-<UTC stamp>`` into the manifest's ``version_name``
and into ``build.json``. The app reports that stamp, not its own commit: a failed build
leaves the old folder, so the app and the extension still agree and nothing reloads in a
loop.
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Final, Literal

from pydantic import BaseModel, ConfigDict, Field

from etsy_listings.core.user_directory import user_directory
from etsy_listings.core.workspace.sqlite import KV_EXTENSION_HEALTH
from etsy_listings.core.workspace.state_kv import KvStore
from etsy_listings.core.workspace.workspace import Workspace

EXTENSION_ID: Final = "gldimlijihppolajjcnaokplbapnimfj"
"""Pinned by the manifest's ``key``, so the app can allow its origin whatever the folder."""
EXTENSION_ORIGIN: Final = f"chrome-extension://{EXTENSION_ID}"


def install_dir(home: Path | None = None) -> Path:
    """Where the seller pointed *Load unpacked*: survives checkouts and worktrees."""
    return user_directory(home) / "browser-extension" / "chrome"


def built_version(folder: Path) -> str | None:
    """The stamp in the folder's manifest, else its ``build.json``; ``None`` before any build
    (or mid-swap, when neither reads)."""
    for name, key in (("manifest.json", "version_name"), ("build.json", "version")):
        try:
            value = json.loads((folder / name).read_bytes()).get(key)
        except (OSError, ValueError, AttributeError):
            continue
        if isinstance(value, str) and value:
            return value
    return None


class CaptureReport(BaseModel):
    """What one capture saw: the conversation page's messages, or the inbox's rows."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    page: Literal["conversation", "inbox"]
    messages: int = Field(ge=0)
    """Messages the capture read from the page."""
    conversations: int | None = Field(None, ge=0)
    """Inbox only: the conversations the inbox listed."""


class Health(BaseModel):
    """``state.db``'s ``extension_health``: the last report and the alert it raised."""

    report: CaptureReport
    version: str | None
    at: datetime
    alert: str | None


_HEALTH_STORE = KvStore(KV_EXTENSION_HEALTH, Health)


def report_health(
    workspace: Workspace, report: CaptureReport, *, version: str | None, at: datetime
) -> Health:
    """Keep the extension's latest capture report. Capture relies on English screen-reader
    labels and a CSS class, so reading nothing from a page Etsy filled means its markup
    changed (design.md, *Proofs and the Chrome extension*)."""
    health = Health(report=report, version=version, at=at, alert=_alert(report))
    _HEALTH_STORE.write(workspace, health, updated_at=at)
    return health


def capture_alert(workspace: Workspace) -> str | None:
    """The alert the last capture report raised; a later capture that read again clears it."""
    health = _HEALTH_STORE.read_or_none(workspace)
    return None if health is None else health.alert


def _alert(report: CaptureReport) -> str | None:
    if report.page == "inbox" and report.conversations == 0:
        return (
            "The Etsy inbox showed no conversations to the extension. Etsy may have changed "
            "its page; captures stop until the extension is fixed."
        )
    if report.page == "conversation" and report.messages == 0:
        return (
            "The extension found no messages on an Etsy conversation. Etsy may have changed "
            "its page; buyer replies aren't reaching the app."
        )
    return None
