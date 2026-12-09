"""What the Codex, Claude and Grok adapter tests share: an ordinary SEO task, a repair, and
the process endings every adapter classifies the same way."""

from __future__ import annotations

from pathlib import Path

import pytest

from etsy_listings.core.ai.errors import ProviderCancelledError, ProviderTimeoutError
from etsy_listings.core.ai.models import (
    Deadline,
    GarmentContext,
    ProviderTask,
    RawProviderResult,
    RepairContext,
    SeoRequest,
)
from etsy_listings.core.ai.process import ProcessResult
from etsy_listings.core.ai.prompt import build_seo_task
from etsy_listings.core.ai.providers import AiProvider

SELLER_PROMPT = "Write great SEO copy."

REPAIR = RepairContext(prior_raw_output='{"titles": []}', reasons=("titles: expected exactly 3",))

INTERRUPTED = [
    pytest.param(
        ProcessResult(None, "", "", timed_out=False, cancelled=True),
        ProviderCancelledError,
        id="cancelled",
    ),
    pytest.param(
        ProcessResult(None, "", "", timed_out=True, cancelled=False),
        ProviderTimeoutError,
        id="timed-out",
    ),
]
"""A cancelled or timed-out process, which every adapter reports the same way."""


def seo_request(tmp_path: Path) -> SeoRequest:
    design = tmp_path / "designs" / "front.png"
    design.parent.mkdir(parents=True, exist_ok=True)
    design.write_bytes(b"\x89PNG")
    return SeoRequest(
        brief="A retro sunset tee.",
        product_type="t-shirt",
        etsy_category="Clothing",
        materials=("Comfort Colors 1717",),
        colors=("navy",),
        garment=GarmentContext(brand="Comfort Colors", model="1717"),
        design_image=design,
    )


def seo_task(tmp_path: Path) -> ProviderTask:
    """An ordinary SEO task, assembled the way `server/api/seo.py` assembles one: the seller
    prose is a plain string, so an adapter test needs no prompt file on disk."""
    return build_seo_task(SELLER_PROMPT, seo_request(tmp_path))


def generate(
    provider: AiProvider, tmp_path: Path, *, repair: RepairContext | None = None
) -> RawProviderResult:
    return provider.generate(seo_task(tmp_path), Deadline.starting_now(seconds=60), repair=repair)


def assert_carries_the_request(text: str, tmp_path: Path) -> None:
    assert SELLER_PROMPT in text
    assert seo_request(tmp_path).brief in text


def assert_carries_the_repair(text: str) -> None:
    assert REPAIR.prior_raw_output in text
    assert REPAIR.reasons[0] in text
