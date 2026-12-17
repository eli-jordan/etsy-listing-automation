"""The server's VAPID key: made on first use, kept in ``state.db``, and the same key after
that, since a new one would orphan every phone's subscription (technical design, *Keys*)."""

from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from etsy_listings.core.push.keys import vapid_keys
from etsy_listings.core.workspace.workspace import Workspace


def _point(public_key: str) -> bytes:
    return base64.urlsafe_b64decode(public_key + "=" * (-len(public_key) % 4))


def test_the_key_is_made_once_and_reused(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)

    first = vapid_keys(workspace)
    again = vapid_keys(Workspace.discover(root_override=workspace_root))

    assert workspace.state_db_file().is_file()
    assert not (workspace_root / ".state" / "push" / "vapid.json").exists()
    assert again.public_key == first.public_key
    # What PushManager.subscribe's applicationServerKey takes: the uncompressed P-256 point.
    point = _point(first.public_key)
    assert (len(point), point[0]) == (65, 0x04)
    assert "=" not in first.public_key


def test_concurrent_first_calls_share_one_generated_vapid_key(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(lambda _: vapid_keys(workspace), range(6)))

    assert len({item.public_key for item in results}) == 1
    assert len({item.private.private_pem() for item in results}) == 1
    assert not (workspace_root / ".state" / "push" / "vapid.json").exists()
