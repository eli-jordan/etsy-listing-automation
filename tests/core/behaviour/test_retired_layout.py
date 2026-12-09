"""The start-up refusal of a workspace kept before 2026-12-08, whose migrations were retired
(ADR-0073)."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.application.retired_layout import (
    FINAL_RELEASE,
    OLD_ENTRIES,
    OldLayoutError,
    refuse_old_layout,
)
from etsy_listings.core.workspace.workspace import Workspace


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


def test_a_current_workspace_starts(workspace: Workspace) -> None:
    refuse_old_layout(workspace)


@pytest.mark.parametrize("old", OLD_ENTRIES)
def test_an_old_layout_is_refused_with_the_final_releases_migrations(
    workspace: Workspace, old: str
) -> None:
    (workspace.root / old).mkdir(parents=True)

    with pytest.raises(OldLayoutError) as refused:
        refuse_old_layout(workspace)

    message = str(refused.value)
    assert f"keeps {old}/ " in message
    for name in ("conversations", "orders", "cache-records"):
        assert f"{FINAL_RELEASE} etsy-listings migrate {name} --root {workspace.root}" in message
    assert message.index("conversations --root") < message.index("orders --root")
