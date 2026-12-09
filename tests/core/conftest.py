"""Fixtures the core tests share."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.workspace.workspace import Workspace

from tests.support.batches import Staging


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    """The fixture workspace's copy, discovered. A test module that needs more
    in it overrides this fixture."""
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def ws(workspace_root: Path) -> Workspace:
    """The fixture workspace's copy, discovered."""
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def staging(workspace_root: Path) -> Staging:
    """The fixture workspace with a listing template saved, ready to stage into."""
    return Staging.ready(workspace_root)
