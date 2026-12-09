"""Fixtures the core tests share."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.workspace.workspace import Workspace


@pytest.fixture
def ws(workspace_root: Path) -> Workspace:
    """The fixture workspace's copy, discovered."""
    return Workspace.discover(root_override=workspace_root)
