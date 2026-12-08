"""Custom designs on a phone through the built SPA, upright (390x844) and on its side (844x390
with touch, so the coarse-pointer landscape query holds): an Orders row opens its order,
the Design editor sheet runs an edit against the scripted T3 host, and the Customisation tab's
Add sample sheet saves a sample. The `capture` journey only writes the phone review
screenshots (`CUSTOM_ORDERS_SCREENSHOT_DIR`), so it is opt-in: `uv run pytest -m capture`."""

from __future__ import annotations

import itertools
import os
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
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.workspace.workspace import Workspace

from tests.browser.conftest import DEFAULT_TIMEOUT_MS
from tests.browser.test_samples_browser import _board_samples
from tests.support import orders
from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.clients import FakeClients
from tests.support.mobile import PHONE_CONTEXT, PHONE_LANDSCAPE_CONTEXT, assert_mobile_page_fits
from tests.support.orders import (
    BOARD,
    DESIGN_ASSETS,
    TEMPLATE,
    seed_custom_orders,
    use_folded_shirt_photos,
)
from tests.support.t3 import DesignAgent, key_design, turn_finished

pytestmark = pytest.mark.browser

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
DEVICES = {"upright": PHONE_CONTEXT, "sideways": PHONE_LANDSCAPE_CONTEXT}


@pytest.fixture
def workspace_root(workspace_root: Path, request: pytest.FixtureRequest) -> Path:
    """The seeded orders, and the fixture listing as a custom listing with a style reference,
    two questions and a proof mockup, with a T3 project for design runs. It sells black first,
    as in the samples tests, so its proofs are mocked up on ivory."""
    if request.node.get_closest_marker("capture"):
        use_folded_shirt_photos(workspace_root)
        seed_custom_orders(workspace_root, BOARD)
    else:
        seed_custom_orders(workspace_root)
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
def app_options() -> dict[str, Any]:
    """The design-run queue on a short interval, over a ``t3`` whose edit run saves one
    version through the agent API, as the skill would."""

    def timed_jobs(workspace: Workspace, _clients: ClientFactories) -> tuple[TimedJob, ...]:
        def edit(run: str) -> Any:
            add_version(workspace, run, key_design(), AgentVersion("nano-banana-2.1", "Greener"))
            return turn_finished({"summary": "Eyes greener; the rest kept.", "spend": 0.03})

        def untouched(_run: str) -> Any:
            return turn_finished({"summary": "Nothing saved."})

        agent = DesignAgent(
            workspace, {"edit": edit, "generate": untouched, "photo-check": untouched}
        )
        runs = DesignRuns(
            workspace,
            T3Client(agent.host()),
            delays=lambda: itertools.repeat(0.05),
            idle_grace=0,
        )
        return (TimedJob("design_runs", timedelta(seconds=0.5), runs.tick, label="Design runs"),)

    return {"clients": FakeClients().factories(), "timed_jobs": timed_jobs}


@pytest.fixture(params=sorted(DEVICES))
def phone(request: pytest.FixtureRequest, browser_type, calibrator_server: str):
    """A phone held upright, then on its side, at the app's origin."""
    context = browser_type.new_context(**DEVICES[request.param])
    context.set_default_timeout(DEFAULT_TIMEOUT_MS)
    page = context.new_page()
    page.goto(calibrator_server)
    yield page
    context.close()


def test_a_row_opens_its_order_and_the_design_editor_sheet_runs_an_edit(
    phone, calibrator_server: str, workspace_root: Path
) -> None:
    page = phone
    page.goto(f"{calibrator_server}/orders")
    page.get_by_role("list", name="Needs you orders").wait_for()
    assert_mobile_page_fits(page)
    page.get_by_role("button").filter(has_text="Review revision").tap()

    page.get_by_role("heading", name=f"#{orders.REVISION}").wait_for()
    assert page.get_by_role("group", name="Step 2 of 5: Proof").is_visible()
    assert_mobile_page_fits(page)
    page.get_by_role("button", name="Edit design").tap()
    sheet = page.get_by_role("dialog", name="Design editor")
    box = sheet.bounding_box()
    viewport = page.viewport_size
    assert (box["width"], box["height"]) == (viewport["width"], viewport["height"])
    sheet.get_by_role("button", name="Run design agent").tap()

    sheet.get_by_role("img", name="Revision 2", exact=True).wait_for()
    order = OrderStore(Workspace.discover(root_override=workspace_root)).require_custom(
        orders.REVISION
    )
    assert (order.status, order.current_version) == ("awaiting_review", "v4")
    sheet.get_by_role("button", name="Done").tap()
    # Upright, the timeline is a drawer from the right; on its side it is beside the design.
    timeline = page
    if viewport["width"] < viewport["height"]:
        page.get_by_role("button", name="Timeline").tap()
        timeline = page.get_by_role("dialog", name="Timeline")
    timeline.get_by_text("Eyes greener; the rest kept.", exact=False).wait_for()


def test_the_add_sample_sheet_saves_a_sample(
    phone, calibrator_server: str, workspace_root: Path
) -> None:
    page = phone
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.locator(".tabs .seg-opt", has_text="Customisation").tap()
    dock = page.get_by_role("complementary", name="Samples")
    dock.get_by_role("button", name="Add sample").tap()

    sheet = page.get_by_role("dialog", name="Add sample")
    save = sheet.get_by_role("button", name="Save sample")
    assert save.is_disabled()
    sheet.get_by_label("Sample name").fill("Golden, BISCUIT")
    sheet.get_by_label("Photo for Upload a clear photo of your pet's face").set_input_files(
        str(PETS / "pet-golden-retriever.jpg")
    )
    sheet.get_by_label("2. Name on the shirt").fill("BISCUIT")
    save.tap()

    sheet.wait_for(state="detached")
    strip = dock.get_by_role("listbox", name="Samples")
    strip.get_by_role("option", name="Golden, BISCUIT").get_by_text("Not run").wait_for()
    [sample] = list_samples(Workspace.discover(root_override=workspace_root), FIXTURE_LISTING)
    assert sample.answers == {"photo": "photo.jpg", "name": "BISCUIT"}


def _shot(page, path: Path) -> None:
    # The order page holds its event stream open, so the network never goes idle.
    page.wait_for_function("[...document.images].every((image) => image.complete)")
    page.screenshot(path=str(path))


@pytest.mark.capture
def test_capture_phone_custom_designs(
    browser_type, calibrator_server: str, workspace_root: Path, tmp_path: Path
) -> None:
    _board_samples(workspace_root)
    out = Path(os.environ.get("CUSTOM_ORDERS_SCREENSHOT_DIR", str(tmp_path / "shots")))
    out.mkdir(parents=True, exist_ok=True)
    tab = f"{calibrator_server}/listings/{FIXTURE_LISTING}"
    to_tabs = "document.querySelector('.tabs').scrollIntoView({ block: 'start' })"
    for device, context_options in DEVICES.items():
        # Reduced motion skips the sheets' slide-up, which would show the page through them.
        context = browser_type.new_context(**context_options, reduced_motion="reduce")
        page = context.new_page()
        prefix = "phone" if device == "upright" else "phone-landscape"

        # As the targets: Hannah's Pick a proof upright, Marco's revision on its side.
        receipt = orders.PICK if device == "upright" else orders.REVISION
        page.goto(f"{calibrator_server}/orders/{receipt}")
        page.get_by_role("heading", level=1).wait_for()
        _shot(page, out / f"{prefix}-order.png")
        page.goto(tab)
        page.locator(".tabs .seg-opt", has_text="Customisation").tap()
        page.get_by_role("complementary", name="Samples").get_by_role("option").first.wait_for()
        page.evaluate("document.querySelector('.page-head').scrollIntoView({ block: 'start' })")
        _shot(page, out / f"{prefix}-customisation.png")
        if device == "sideways":
            context.close()
            continue

        page.goto(f"{calibrator_server}/orders")
        page.get_by_role("list", name="Needs you orders").wait_for()
        _shot(page, out / "phone-custom-orders.png")
        page.goto(f"{calibrator_server}/orders/{orders.REVISION}")
        page.get_by_role("button", name="Edit design").tap()
        page.get_by_role("dialog", name="Design editor").wait_for()
        _shot(page, out / "phone-order-design-editor.png")

        page.goto(tab)
        page.locator(".tabs .seg-opt", has_text="Customisation").tap()
        dock = page.get_by_role("complementary", name="Samples")
        dock.get_by_role("option", name="Golden, BISCUIT").tap()
        dock.get_by_role("button", name="Open GPT Image 2 mockup").wait_for()
        page.evaluate(to_tabs)
        page.evaluate("document.querySelector('.lse-dock').scrollIntoView({ block: 'start' })")
        page.evaluate("window.scrollBy(0, -120)")
        _shot(page, out / "phone-customisation-samples.png")
        dock.get_by_role("button", name="Add sample").tap()
        page.get_by_role("dialog", name="Add sample").wait_for()
        _shot(page, out / "phone-customisation-add-sample.png")
        context.close()
