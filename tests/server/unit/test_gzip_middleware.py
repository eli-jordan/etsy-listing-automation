"""HTTP compression on the FastAPI app: compresses JSON, leaves images alone.

Subject: ``server.api.app.create_app`` gzip middleware.
"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app


def test_gzip_compresses_large_json_and_leaves_png_uncompressed(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    client = TestClient(create_app(workspace))

    json_response = client.get("/api/templates", headers={"Accept-Encoding": "gzip"})
    assert json_response.status_code == 200
    if len(json_response.content) >= 1024:
        assert json_response.headers.get("content-encoding") == "gzip"

    # Detail JSON for a listing always exceeds the 1 KiB threshold.
    detail = client.get("/api/listings/take-a-hike", headers={"Accept-Encoding": "gzip"})
    assert detail.status_code == 200
    assert detail.headers.get("content-encoding") == "gzip"

    image = client.get(
        "/api/files/designs/shop/take-a-hike?thumbnail=1",
        headers={"Accept-Encoding": "gzip"},
    )
    assert image.status_code == 200
    assert image.headers.get("content-type") == "image/png"
    assert "content-encoding" not in image.headers
