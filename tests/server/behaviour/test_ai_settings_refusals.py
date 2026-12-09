"""Invalid saved settings refuse public AI workflows before generation."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.ai_runs import ChainProvider, seed_prompts
from tests.support.batches import LISTING_TEMPLATE, a_listing_template, png


@pytest.fixture
def configured(workspace_root: Path):
    seed_prompts(workspace_root)
    workspace = Workspace.discover(root_override=workspace_root)
    provider = ChainProvider()
    app = create_app(workspace, seo_provider_factory=lambda _workspace, _ai: [provider])
    return workspace, provider, TestClient(app)


def test_a_provider_factory_defect_is_not_disguised_as_invalid_settings(
    workspace_root: Path,
) -> None:
    seed_prompts(workspace_root)
    workspace = Workspace.discover(root_override=workspace_root)

    def broken_factory(_workspace, _ai):
        raise RuntimeError("provider factory defect")

    client = TestClient(create_app(workspace, seo_provider_factory=broken_factory))
    with pytest.raises(RuntimeError, match="provider factory defect"):
        client.get("/api/listings/take-a-hike/ai-seo/readiness")


def test_invalid_settings_explain_existing_batch_reads_and_controls(configured) -> None:
    workspace, provider, client = configured
    a_listing_template(workspace)
    staged = client.post(
        "/api/staging",
        data={"listing_template": LISTING_TEMPLATE},
        files=[("files", ("audit-design.png", png(1), "image/png"))],
    ).json()
    created = client.post(f"/api/staging/{staged['id']}/confirm")
    assert created.status_code == 200
    batch_id = created.json()["id"]
    workspace.settings_file().write_bytes(b"ai:\n  step_limit_minutes: 99\n")

    responses = [
        client.get(f"/api/batches/{batch_id}"),
        client.post(f"/api/batches/{batch_id}/cancel"),
        client.post(f"/api/batches/{batch_id}/resume"),
        client.patch(f"/api/batches/{batch_id}", json={"label": "Still kept"}),
    ]
    for response in responses:
        assert response.status_code == 422
        assert "settings.yaml" in response.json()["detail"]
        assert "ai.step_limit_minutes" in response.json()["detail"]
    assert provider.calls == []
