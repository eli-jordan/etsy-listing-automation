"""The Customisation tab's samples through the built SPA: **Add sample** saves a pretend
order and **Generate** runs the design agent over it against the scripted T3 host, whose
proofs land on the sample. The `capture` journey only writes the Add sample and lightbox
review screenshots at 1280x800 (`CUSTOM_ORDERS_SCREENSHOT_DIR`), so it is opt-in:
`uv run pytest -m capture` runs it."""

from __future__ import annotations

import io
import os
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
import yaml
from PIL import Image

from etsy_listings.core.application.dependencies import ClientFactories
from etsy_listings.core.application.orders import samples
from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version
from etsy_listings.core.application.orders.design_runs import DesignRuns
from etsy_listings.core.application.scheduler import TimedJob
from etsy_listings.core.clients.t3 import T3Client
from etsy_listings.core.orders.runs import listing_runs, load_run
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.orders import (
    BOARD,
    DESIGN_ASSETS,
    TEMPLATE,
    seed_custom_orders,
    use_folded_shirt_photos,
)
from tests.support.t3 import LINK, T3_PATH, DesignAgent, key_design, t3_completed, t3_shown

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
            return t3_completed({"summary": "Proofs for the sample.", "spend": 0.08})

        def untouched(_run: str) -> Any:
            """The seeded orders' runs, which this test leaves alone."""
            return t3_completed({"summary": "Nothing saved."})

        jobs = {"samples": make_samples, "generate": untouched, "photo-check": untouched}
        agent = DesignAgent(jobs)
        host = ScriptedCliHost(
            installed={"t3": T3_PATH},
            managed={("thread", "start"): agent},
            runs={("thread", "list"): agent.listed, ("thread", "show"): t3_shown()},
        )
        runs = DesignRuns(workspace, T3Client(host))
        return (TimedJob("design_runs", timedelta(seconds=0.5), runs.tick, label="Design runs"),)

    return {"clients": FakeClients().factories(), "timed_jobs": timed_jobs}


def test_a_sample_added_then_generated_shows_its_proofs(
    page, calibrator_server: str, workspace_root: Path, agent_may_finish: threading.Event
) -> None:
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.locator(".tabs .seg-opt", has_text="Customisation").click()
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
    # Once the app finds the run's T3 thread, its session opens while the run works.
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


_BOARD_SAMPLES = [
    ("Frenchie, no name", "", "pet-french-bulldog.jpg", "french-bulldog", None),
    ("Golden, BISCUIT", "BISCUIT", "pet-golden-retriever.jpg", "golden-retriever", None),
    (
        "Calico, SIR WAFFLES",
        "SIR WAFFLES",
        "pet-calico-cat.jpg",
        "calico-cat-waffles",
        "Stray letters in the corner after 2 tries",
    ),
]


def _png(name: str) -> bytes:
    buffer = io.BytesIO()
    Image.open(PETS / name).save(buffer, "PNG")
    return buffer.getvalue()


def _board_samples(workspace_root: Path) -> None:
    """The board's three samples, each with a Nano Banana and a GPT Image proof."""
    workspace = Workspace.discover(root_override=workspace_root)
    at = datetime.now(UTC)
    for label, name, photo, _pet, _warning in _BOARD_SAMPLES:
        samples.save_sample(
            workspace,
            FIXTURE_LISTING,
            sample=None,
            label=label,
            answers={"name": name} if name else {},
            photo=(PETS / photo).read_bytes(),
            at=at,
        )
    run = samples.request_run(workspace, FIXTURE_LISTING, max_spend=None, at=at)
    for (_label, _name, _photo, pet, warning), sample in zip(
        _BOARD_SAMPLES, list_samples(workspace, FIXTURE_LISTING), strict=True
    ):
        nb = f"design-western-nb-{pet}-v2.webp"
        designs = {
            "nano-banana-2.1": nb if (PETS / nb).exists() else f"design-western-gpt-{pet}.webp",
            "gpt-image-2": f"design-western-gpt-{pet}.webp",
        }
        for model, design in designs.items():
            record = load_run(workspace, run.id)
            samples.add_proof(
                workspace,
                record,
                sample.id,
                _png(design),
                model=model,
                verdict="Likeness kept",
                warning=warning if model == "nano-banana-2.1" else None,
                at=at,
            )
    samples.end_run(
        workspace,
        run.id,
        state="finished",
        at=at,
        thread_id="mcp:board",
        link="https://app.t3.codes/threads/board",
        summary=None,
        spend=0.24,
        error=None,
    )


@pytest.mark.capture
def test_capture_samples_add_sample_and_lightbox(
    browser_type, calibrator_server: str, workspace_root: Path, tmp_path: Path
) -> None:
    _board_samples(workspace_root)
    destination = Path(os.environ.get("CUSTOM_ORDERS_SCREENSHOT_DIR", str(tmp_path / "shots")))
    destination.mkdir(parents=True, exist_ok=True)
    context = browser_type.new_context(viewport={"width": 1280, "height": 800})
    page = context.new_page()
    loaded = "[...document.images].every((image) => image.complete)"
    # The fixture listing's issues banner sits above the tabs; start the shot at the tabs.
    to_top = "document.querySelector('.tabs').scrollIntoView({ block: 'start' })"

    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.locator(".tabs .seg-opt", has_text="Customisation").click()
    dock = page.get_by_role("complementary", name="Samples")
    dock.get_by_role("option", name="Golden, BISCUIT").click()
    dock.get_by_role("button", name="Open GPT Image 2 mockup").wait_for()
    page.wait_for_function(loaded)
    page.evaluate(to_top)
    page.screenshot(path=str(destination / "customisation-samples.png"))

    dock.get_by_role("button", name="Add sample").click()
    dock.get_by_role("dialog", name="Add sample").wait_for()
    page.evaluate(to_top)
    page.screenshot(path=str(destination / "customisation-add-sample.png"))

    dock.get_by_role("button", name="Cancel").click()
    dock.get_by_role("option", name="Frenchie, no name").click()
    dock.get_by_role("button", name="Open GPT Image 2 mockup").click()
    page.get_by_text("Frenchie, no name · GPT Image 2 · mockup on Ivory").wait_for()
    page.wait_for_function(loaded)
    page.screenshot(path=str(destination / "sample-lightbox.png"))
    context.close()
