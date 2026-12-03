"""``GET /api/listings/{name}/ai-seo/readiness``: whether the **AI Mode**
button may start a run (features/market-seo-20260924/spec.md, *AI runs*; implementation plan, PR 6).

The button drafts a brief when the saved one is empty, so readiness answers
with the rules ``POST /api/ai/runs`` applies to ``draft_brief=true``. The
rules themselves are core's and tested directly
(``tests/core/behaviour/test_ai_readiness.py``); this pins how the endpoint
carries their answer: a 404 for an unsaved listing, and the response shape
either way.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.ai.models import ProviderReadiness
from etsy_listings.core.ai.providers import AiProvider, FakeAiProvider
from etsy_listings.core.workspace.layout import BRIEF_PROMPT_FILE, PROMPTS_DIR
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.ai_runs import seed_prompts
from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing

READINESS = f"/api/listings/{LISTING}/ai-seo/readiness"


def _ready_provider(name: str = "codex") -> FakeAiProvider:
    return FakeAiProvider(name=name, ready=ProviderReadiness(ready=True))


def _unready_provider(name: str, reason: str) -> FakeAiProvider:
    return FakeAiProvider(name=name, ready=ProviderReadiness(ready=False, reason=reason))


@contextmanager
def _client(workspace_root: Path, providers: list[AiProvider]) -> Iterator[TestClient]:
    workspace = Workspace.discover(root_override=workspace_root)
    app = create_app(workspace, seo_provider_factory=lambda _workspace, _ai: providers)
    with TestClient(app) as test_client:
        yield test_client


def _readiness(
    workspace_root: Path, providers: list[AiProvider] | None = None
) -> dict[str, object]:
    with _client(workspace_root, providers or [_ready_provider()]) as c:
        response = c.get(READINESS)
    assert response.status_code == 200
    body: dict[str, object] = response.json()
    return body


@pytest.fixture(autouse=True)
def _prompts(workspace_root: Path) -> None:
    seed_prompts(workspace_root)


def test_readiness_404s_for_a_listing_that_was_never_saved(workspace_root: Path) -> None:
    with _client(workspace_root, [_ready_provider()]) as c:
        response = c.get("/api/listings/never-saved/ai-seo/readiness")

    assert response.status_code == 404


def test_readiness_is_ready_when_one_provider_is_ready(workspace_root: Path) -> None:
    providers: list[AiProvider] = [
        _unready_provider("codex", "not signed in"),
        _ready_provider("claude"),
    ]

    assert _readiness(workspace_root, providers) == {
        "ready": True,
        "reason": None,
        "has_design": True,
        "batch_pending": False,
        "deploying": False,
    }


def test_an_empty_brief_is_ready_because_the_button_drafts_it(workspace_root: Path) -> None:
    edit_listing(workspace_root, brief="   ")

    assert _readiness(workspace_root)["ready"] is True

    (workspace_root / PROMPTS_DIR / BRIEF_PROMPT_FILE).unlink()
    body = _readiness(workspace_root)
    assert body["ready"] is False
    assert BRIEF_PROMPT_FILE in str(body["reason"])


def test_an_unready_listing_carries_the_rule_that_failed(workspace_root: Path) -> None:
    edit_listing(workspace_root, garment_profile="no-such-profile")

    assert _readiness(workspace_root) == {
        "ready": False,
        "reason": "the listing has no usable garment profile",
        "has_design": True,
        "batch_pending": False,
        "deploying": False,
    }


def test_a_custom_listing_needs_a_sample_or_style_reference(workspace_root: Path) -> None:
    """A custom listing has no design file, so ``has_design`` is the server's to say, and an
    unready answer names what to add (``test_custom_listing_ai.py`` has the rule itself)."""
    edit_listing(workspace_root, kind="custom", design={}, custom={"brief": "A woodcut."})

    body = _readiness(workspace_root)
    assert body["ready"] is False
    assert body["has_design"] is False
    assert "no sample proof or style reference" in str(body["reason"])

    folder = workspace_root / "listings" / LISTING
    Image.new("RGB", (32, 32), (200, 40, 40)).save(folder / "style-reference.png")
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"brief": "A woodcut.", "style_reference": "./style-reference.png"},
    )

    body = _readiness(workspace_root)
    assert body["ready"] is True
    assert body["has_design"] is True
