"""The Customisation tab's samples through the built SPA: **Add sample** saves a pretend
order and **Generate** runs the design agent over it against the scripted T3 host, whose
proofs land on the sample."""

from __future__ import annotations

import itertools
import threading
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from PIL import Image

from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.orders.runs import listing_runs
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.clients import FakeClients
from tests.support.orders import (
    BOARD,
    DESIGN_ASSETS,
    TEMPLATE,
    seed_custom_orders,
    use_folded_shirt_photos,
)
from tests.support.t3 import LINK, DesignAgent, key_design, turn_finished

pytestmark = pytest.mark.browser

AGENT_WAIT_SECONDS = 60
PETS = DESIGN_ASSETS / "custom-orders"
QUESTIONS = [
    {
        "id": "photo",
        "type": "photo",
        "label": "Upload a clear photo of your pet's face",
        "required": True,
        "fills": "subject",
    },
    {
        "id": "name",
        "type": "text",
        "label": "Name on the shirt (optional, up to 12 letters)",
        "max_length": 12,
        "fills": "name",
    },
]


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """The fixture listing as a custom listing on the folded shirts, with a T3 project for
    design runs. It sells black first, which the folded template has no photo for, so its
    proofs are mocked up on ivory, the first colour it has."""
    use_folded_shirt_photos(workspace_root)
    seed_custom_orders(workspace_root, BOARD)
    folder = workspace_root / "listings" / FIXTURE_LISTING
    Image.open(PETS / "ref-western-notext.webp").save(folder / "style-reference.png")
    edit_listing(
        workspace_root,
        custom={
            "brief": "A vintage western woodcut badge of the {subject}.",
            "style_reference": "./style-reference.png",
            "questions": QUESTIONS,
            "proofs": [{"model": "nano-banana-2.1"}, {"model": "gpt-image-2"}],
            "proof_mockup": {"template": TEMPLATE},
        },
    )
    settings = workspace_root / "settings.yaml"
    document = (
        (yaml.safe_load(settings.read_text(encoding="utf-8")) or {}) if settings.exists() else {}
    )
    document.setdefault("custom_designs", {})["design_runs"] = {"t3_project": "shop-workspace"}
    settings.write_bytes(yaml.safe_dump(document).encode())
    return workspace_root


@pytest.fixture
def agent_may_finish() -> threading.Event:
    """Holds the scripted agent mid-run until the test has seen the panel working."""
    return threading.Event()


@pytest.fixture
def app_options(agent_may_finish: threading.Event) -> dict[str, Any]:
    """The design-run queue on a short interval, over a ``t3`` whose samples run saves one
    proof per model for each sample through the agent API, as the skill would."""

    def timed_jobs(workspace: Workspace, _clients: ClientFactories) -> tuple[TimedJob, ...]:
        def make_samples(run: str) -> Any:
            agent_may_finish.wait(AGENT_WAIT_SECONDS)
            for sample in list_samples(workspace, FIXTURE_LISTING):
                for model in ("nano-banana-2.1", "gpt-image-2"):
                    said = AgentVersion(model, "Likeness kept")
                    add_version(workspace, run, key_design(), said, sample=sample.id)
            return turn_finished({"summary": "Proofs for the sample.", "spend": 0.08})

        def untouched(_run: str) -> Any:
            """The seeded orders' runs, which this test leaves alone."""
            return turn_finished({"summary": "Nothing saved."})

        jobs = {"samples": make_samples, "generate": untouched, "photo-check": untouched}
        agent = DesignAgent(workspace, jobs)
        runs = DesignRuns(
            workspace,
            T3Client(agent.host()),
            delays=lambda: itertools.repeat(0.05),
            idle_grace=0,
        )
        return (TimedJob("design_runs", timedelta(seconds=0.5), runs.tick, label="Design runs"),)

    return {"clients": FakeClients().factories(), "timed_jobs": timed_jobs}


def test_a_sample_added_then_generated_shows_its_proofs(
    page, calibrator_server: str, workspace_root: Path, agent_may_finish: threading.Event
) -> None:
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.locator(".tabs .line-tab", has_text="Customisation").click()
    dock = page.get_by_role("complementary", name="Samples")
    dock.get_by_role("button", name="Add sample").click()

    form = dock.get_by_role("dialog", name="Add sample")
    save = form.get_by_role("button", name="Save sample")
    assert save.is_disabled()
    form.get_by_label("Sample name").fill("Golden, BISCUIT")
    form.get_by_label("Photo for Upload a clear photo of your pet's face").set_input_files(
        str(PETS / "pet-golden-retriever.jpg")
    )
    form.get_by_label("2. Name on the shirt").fill("BISCUIT")
    save.click()

    strip = dock.get_by_role("listbox", name="Samples")
    strip.get_by_role("option", name="Golden, BISCUIT").get_by_text("Not run").wait_for()
    dock.get_by_role("button", name="Generate").click()
    dock.get_by_role("status").filter(has_text="1 × 2 proofs").wait_for()
    # Once the run's turn has started the listing's T3 thread, Agent session links it.
    session = dock.get_by_role("link", name="Agent session")
    session.wait_for(timeout=20_000)
    assert session.get_attribute("href") == LINK
    agent_may_finish.set()

    dock.get_by_role("button", name="Open GPT Image 2 design").wait_for(timeout=30_000)
    dock.get_by_role("button", name="Generate").wait_for()
    workspace = Workspace.discover(root_override=workspace_root)
    [sample] = list_samples(workspace, FIXTURE_LISTING)
    assert sample.answers == {"photo": "photo.jpg", "name": "BISCUIT"}
    assert [proof.model for proof in sample.proofs] == ["nano-banana-2.1", "gpt-image-2"]
    [run] = listing_runs(workspace, FIXTURE_LISTING)
    assert (run.state, run.summary) == ("finished", "Proofs for the sample.")
