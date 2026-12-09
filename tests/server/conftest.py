"""The workspace and the app over it that most server tests share.

A test file that needs a different workspace overrides ``workspace`` (which
``client`` then serves); one that needs a different app overrides ``client``.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.clients import FakeClients


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    """The writable fixture workspace."""
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def client(workspace: Workspace, fake_clients: FakeClients) -> TestClient:
    """The app over ``workspace``, without its lifespan, on the in-memory Etsy
    and Printify clients (``fake_clients``)."""
    return TestClient(create_app(workspace, clients=fake_clients.factories()))
