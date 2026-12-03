"""AI Mode on a custom listing ("Designed per order"; customizable designs, PR 32).

A custom listing has no ``design:`` file, so its run looks at the newest sample proof,
otherwise the style reference, and readiness asks for *A sample or style reference*. Every
task is told the listing is designed per order from the buyer's photo, so the copy sells the
personalised product rather than the one pet in the example image. Stock listings' prompts
carry no such note.
"""

from __future__ import annotations

import io
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.ai.brief import BriefRequest, build_brief_task
from etsy_listings.core.ai.market_queries import MarketQueriesRequest, build_market_queries_task
from etsy_listings.core.ai.models import (
    CustomListingNote,
    GarmentContext,
    ProviderReadiness,
    SeoRequest,
)
from etsy_listings.core.ai.prompt import CONTEXT_BEGIN, CUSTOM_LISTING_NOTE, build_seo_task
from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.ai.providers import AiProvider, FakeAiProvider
from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.ai.design_image import (
    NO_SAMPLE_OR_REFERENCE,
    listing_design,
)
from etsy_listings.core.application.ai.readiness import unready_reason
from etsy_listings.core.application.ai.registry import AiRun
from etsy_listings.core.application.orders.samples import PROOFS_DIR, Sample
from etsy_listings.core.application.refusals import AiNotReadyError
from etsy_listings.core.batches import BatchStore
from etsy_listings.core.orders.model import Version
from etsy_listings.core.workspace import layout
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.ai_runs import (
    ChainProvider,
    seed_prompts,
    seeded_market,
    wait_until_finished,
)
from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing

STYLE_BRIEF = "A vintage woodcut badge of the {subject}, with {name} on a ribbon below."
QUESTIONS = [
    {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"},
    {"id": "name", "type": "text", "label": "Your pet's name", "fills": "name"},
]
REFERENCE = "./style-reference.png"
T0 = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
READY: list[AiProvider] = [FakeAiProvider(name="codex", ready=ProviderReadiness(ready=True))]
NOTE = CustomListingNote(
    style_brief=STYLE_BRIEF, buyer_questions=("Your pet's photo", "Your pet's name")
)


def _png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (40, 48), (0, 200, 80)).save(buffer, "PNG")
    return buffer.getvalue()


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    seed_prompts(workspace_root)
    edit_listing(
        workspace_root,
        kind="custom",
        design={},
        custom={"brief": STYLE_BRIEF, "questions": QUESTIONS},
    )
    return Workspace.discover(root_override=workspace_root)


def _add_reference(workspace: Workspace) -> Path:
    path = workspace.listing_dir(LISTING) / "style-reference.png"
    path.write_bytes(_png())
    edit_listing(
        workspace.root,
        custom={"brief": STYLE_BRIEF, "questions": QUESTIONS, "style_reference": REFERENCE},
    )
    return path


def _add_sample(workspace: Workspace, number: int, *made: datetime) -> list[Path]:
    """A sample with one proof per ``made`` time, written as a samples run leaves it."""
    folder = workspace.listing_samples_dir(LISTING) / f"s{number}"
    (folder / PROOFS_DIR).mkdir(parents=True)
    proofs = [Version(id=f"v{i}", model="nano-banana-2.1", made_at=at) for i, at in enumerate(made)]
    for proof in proofs:
        (folder / PROOFS_DIR / f"{proof.id}.png").write_bytes(_png())
    sample = Sample(
        id=f"s{number}",
        label=f"Sample {number}",
        proofs=proofs,
        run="samples-1" if proofs else None,
        saved_at=T0,
    )
    (folder / layout.SAMPLE_FILE).write_bytes(sample.model_dump_json().encode())
    return [folder / PROOFS_DIR / f"{proof.id}.png" for proof in proofs]


def _image(workspace: Workspace) -> Path | None:
    design = listing_design(workspace, LISTING, workspace.load_listing(LISTING))
    return None if design is None else design.image


# ------------------------------------------------------------- the design image


def test_with_nothing_to_look_at_there_is_no_design_image(workspace: Workspace) -> None:
    _add_sample(workspace, 1)

    assert _image(workspace) is None


def test_the_style_reference_is_the_image_before_any_sample_proof(workspace: Workspace) -> None:
    reference = _add_reference(workspace)
    _add_sample(workspace, 1)  # Not run yet: no proofs.

    assert _image(workspace) == reference


def test_a_sample_proof_is_the_image_over_the_style_reference(workspace: Workspace) -> None:
    _add_reference(workspace)
    (proof,) = _add_sample(workspace, 1, T0)

    assert _image(workspace) == proof


def test_the_newest_proof_across_samples_is_the_image(workspace: Workspace) -> None:
    _add_sample(workspace, 1, T0, T0 + timedelta(hours=1))
    _, newest = _add_sample(workspace, 2, T0 + timedelta(minutes=5), T0 + timedelta(hours=2))
    _add_sample(workspace, 3)

    assert _image(workspace) == newest


def test_on_a_tie_the_first_proof_is_the_image(workspace: Workspace) -> None:
    (first,) = _add_sample(workspace, 1, T0)
    _add_sample(workspace, 2, T0)

    assert _image(workspace) == first


def test_a_proof_whose_file_is_gone_is_passed_over(workspace: Workspace) -> None:
    (older,) = _add_sample(workspace, 1, T0)
    (newer,) = _add_sample(workspace, 2, T0 + timedelta(hours=1))
    newer.unlink()

    assert _image(workspace) == older


def test_the_custom_image_comes_with_the_listing_note(workspace: Workspace) -> None:
    _add_sample(workspace, 1, T0)

    design = listing_design(workspace, LISTING, workspace.load_listing(LISTING))

    assert design is not None
    assert design.custom == NOTE


def test_a_stock_listing_looks_at_its_design_with_no_note(workspace_root: Path) -> None:
    workspace = Workspace.discover(root_override=workspace_root)
    listing = workspace.load_listing(LISTING)

    design = listing_design(workspace, LISTING, listing)

    assert design is not None
    assert design.custom is None
    assert design.image.name == Path(listing.design["default"] or "").name


# ------------------------------------------------------------------ readiness


def _reason(workspace: Workspace) -> str | None:
    return unready_reason(
        workspace, workspace.load_listing(LISTING), READY, name=LISTING, draft_brief=True
    )


def test_a_custom_listing_without_a_sample_or_reference_is_not_ready(
    workspace: Workspace,
) -> None:
    assert _reason(workspace) == NO_SAMPLE_OR_REFERENCE


@pytest.mark.parametrize("source", ["reference", "sample"])
def test_a_sample_or_a_style_reference_makes_it_ready(workspace: Workspace, source: str) -> None:
    if source == "reference":
        _add_reference(workspace)
    else:
        _add_sample(workspace, 1, T0)

    assert _reason(workspace) is None


def test_a_style_reference_whose_file_is_gone_is_not_ready(workspace: Workspace) -> None:
    _add_reference(workspace).unlink()

    assert _reason(workspace) == NO_SAMPLE_OR_REFERENCE


# -------------------------------------------------------------------- prompts


Build = Callable[[CustomListingNote | None, Path], str]


def _seo_task(custom: CustomListingNote | None, image: Path) -> str:
    request = SeoRequest(
        brief="Pet portrait tees.",
        product_type="Tee",
        etsy_category="",
        materials=(),
        colors=("Ivory",),
        garment=GarmentContext(brand="Comfort Colors", model="1717"),
        design_image=image,
        custom=custom,
    )
    return build_seo_task("The seller's seo prompt.", request).prompt_text


def _brief_task(custom: CustomListingNote | None, image: Path) -> str:
    request = BriefRequest(design_image=image, custom=custom)
    return build_brief_task("The seller's brief prompt.", request).prompt_text


def _queries_task(custom: CustomListingNote | None, image: Path) -> str:
    request = MarketQueriesRequest(
        brief="Pet portrait tees.", garment_title="Tee", design_image=image, custom=custom
    )
    return build_market_queries_task("The seller's queries prompt.", request).prompt_text


@pytest.mark.parametrize("build", [_seo_task, _brief_task, _queries_task])
def test_every_task_tells_the_ai_a_custom_listing_is_designed_per_order(
    tmp_path: Path, build: Build
) -> None:
    prompt = build(NOTE, tmp_path / "proof.png")

    note_at = prompt.index(CUSTOM_LISTING_NOTE)
    assert note_at < prompt.index(CONTEXT_BEGIN), "the app's note sits outside the seller data"
    assert "buyer's own photo" in CUSTOM_LISTING_NOTE
    assert "only an example of the style" in CUSTOM_LISTING_NOTE
    assert '"style_brief": "A vintage woodcut badge of the {subject}' in prompt
    assert '"Your pet\'s name"' in prompt


@pytest.mark.parametrize("build", [_seo_task, _brief_task, _queries_task])
def test_a_stock_listing_task_has_no_custom_note(tmp_path: Path, build: Build) -> None:
    prompt = build(None, tmp_path / "design.png")

    assert CUSTOM_LISTING_NOTE not in prompt
    assert "custom_listing" not in prompt


# ---------------------------------------------------------- end to end, faked


@pytest.fixture
def ai(workspace: Workspace) -> Iterator[tuple[AiCoordinator, ChainProvider]]:
    provider = ChainProvider()
    market = seeded_market()
    coordinator = AiCoordinator(
        workspace,
        proposals=ProposalStore(workspace),
        batches=BatchStore(workspace),
        providers=lambda _workspace, _ai: [provider],
        market_client=lambda _workspace: market,
    )
    yield coordinator, provider
    coordinator.stop()


def test_a_custom_listing_run_drafts_and_proposes_from_the_newest_proof(
    workspace: Workspace, ai: tuple[AiCoordinator, ChainProvider]
) -> None:
    coordinator, provider = ai
    edit_listing(workspace.root, brief="")
    _add_reference(workspace)
    _add_sample(workspace, 1, T0)
    (newest,) = _add_sample(workspace, 2, T0 + timedelta(hours=1))

    started = coordinator.start_run(LISTING, draft_brief=True)
    assert isinstance(started, AiRun), started
    run = wait_until_finished(started)

    assert run.phase == "done", run.events
    assert provider.calls == ["brief", "queries", "seo"]
    for task in provider.tasks:
        assert task.design_image == newest
        assert CUSTOM_LISTING_NOTE in task.prompt_text
        assert "Your pet's name" in task.prompt_text
    assert ProposalStore(workspace).load(LISTING) is not None


def test_a_custom_listing_with_nothing_to_look_at_is_refused_with_the_rule(
    ai: tuple[AiCoordinator, ChainProvider],
) -> None:
    coordinator, provider = ai

    with pytest.raises(AiNotReadyError) as refused:
        coordinator.start_run(LISTING, draft_brief=True)

    assert refused.value.reason == NO_SAMPLE_OR_REFERENCE
    assert provider.calls == []
