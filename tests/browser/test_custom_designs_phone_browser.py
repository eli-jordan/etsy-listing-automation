"""Custom designs on a phone through the built SPA, upright (390x844) and on its side (844x390
with touch, so the coarse-pointer landscape query holds): an Orders card opens its order,
the find sheet searches every order, the Design editor sheet runs an edit against the scripted
T3 host, and the Customisation tab's Add sample sheet saves a sample."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from etsy_listings.core.application.orders.agent_api import AgentVersion, add_version
from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.samples import list_samples
from etsy_listings.core.workspace.workspace import Workspace

from tests.browser.conftest import DEFAULT_TIMEOUT_MS
from tests.support import orders
from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.clients import FakeClients
from tests.support.mobile import (
    PHONE_CONTEXT,
    PHONE_LANDSCAPE_CONTEXT,
    assert_mobile_page_fits,
    swipe,
)
from tests.support.orders import (
    DESIGN_ASSETS,
    TEMPLATE,
    seed_custom_orders,
)
from tests.support.print_files import FakeUpscaler
from tests.support.t3 import (
    JobAnswer,
    Turn,
    design_run_queue,
    key_design,
    name_t3_project,
    nothing_saved,
    turn_finished,
)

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
def workspace_root(workspace_root: Path) -> Path:
    """The seeded orders, and the fixture listing as a custom listing with a style reference,
    two questions and a proof mockup, with a T3 project for design runs. It sells black first,
    as in the samples tests, so its proofs are mocked up on ivory."""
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
    name_t3_project(workspace_root)
    return workspace_root


@pytest.fixture
def app_options() -> dict[str, Any]:
    """The design-run queue on a short interval, over a ``t3`` whose edit run saves one
    version through the agent API, as the skill would."""

    def jobs(workspace: Workspace) -> dict[str, JobAnswer]:
        def edit(run: str) -> Turn:
            add_version(
                workspace,
                run,
                key_design(),
                AgentVersion("nano-banana-2.1", "Greener"),
                FakeUpscaler(),
            )
            return turn_finished({"summary": "Eyes greener; the rest kept.", "spend": 0.03})

        return {"edit": edit, "generate": nothing_saved, "photo-check": nothing_saved}

    return {"clients": FakeClients().factories(), "timed_jobs": design_run_queue(jobs)}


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
    page.get_by_role("listitem").filter(has_text="Review revision").get_by_role("link").first.tap()

    page.get_by_role("heading", name=f"#{orders.REVISION}").wait_for()
    assert page.get_by_text("Step 2 of 5", exact=True).is_visible()
    assert_mobile_page_fits(page)
    page.get_by_role("button", name="Refine Revision 1").tap()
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
    # The timeline is in the page, after the design.
    page.get_by_text("Eyes greener; the rest kept.", exact=False).wait_for()


def test_the_find_sheet_searches_every_status_and_a_swipe_shows_the_next_step(
    phone, calibrator_server: str
) -> None:
    page = phone
    page.goto(f"{calibrator_server}/orders")
    page.get_by_role("list", name="Needs you orders").wait_for()
    waiting = page.get_by_role("list", name="Waiting orders")
    assert waiting.count() == 0

    page.get_by_role("button", name="Search and filter orders (on)").tap()
    sheet = page.get_by_role("dialog", name="Find orders")
    sheet.get_by_role("searchbox", name="Search orders").fill(str(orders.PROOF_SENT))
    sheet.get_by_text(re.compile("^Showing 1 of ")).wait_for()
    sheet.get_by_role("button", name="Done", exact=True).tap()
    sheet.wait_for(state="detached")
    waiting.get_by_role("listitem").wait_for()
    assert_mobile_page_fits(page)

    page.get_by_role("button", name="Clear the search").tap()
    card = page.get_by_role("listitem").filter(has_text="Review revision")
    card.scroll_into_view_if_needed()
    box = card.bounding_box()
    y = box["y"] + 40
    swipe(page, (box["x"] + box["width"] - 20, y), (box["x"] + 60, y))
    assert page.url.endswith("/orders")
    card.get_by_role("button", name="Review & send").click()
    page.get_by_role("heading", name=f"#{orders.REVISION}").wait_for()


def test_the_add_sample_sheet_saves_a_sample(
    phone, calibrator_server: str, workspace_root: Path
) -> None:
    page = phone
    page.goto(f"{calibrator_server}/listings/{FIXTURE_LISTING}")
    page.get_by_role("link", name=re.compile("^Customisation")).tap()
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
