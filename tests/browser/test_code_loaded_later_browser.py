"""An image's editor comes in files of its own, which no other page loads: once the listing's
page is quiet, with the page when the address opens on the image, else with the press."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest

from tests.support.browser import origin
from tests.support.builders import FIXTURE_LISTING, offline_context
from tests.support.layer_editor import ENTRY, LABEL, add_layers, image_tile, open_images

pytestmark = [pytest.mark.browser, pytest.mark.usefixtures("editor_fonts")]

BADGE = {
    "name": "Round badge",
    "size": [300, 300],
    "variables": {"top": {"label": "Top line", "kind": "text", "default": "Made for"}},
    "elements": [{"id": "top", "type": "text", "text": "{var.top}", "x": 150, "y": 90,
                  "width": 260, "fontSize": 40, "fill": "#1d1a16"}],
}  # fmt: skip
COPY = {"id": "inst_1", "type": "component", "component": "round-badge", "x": 240, "y": 380}

IMAGE = f"/listings/{FIXTURE_LISTING}/images/{ENTRY}"
CANVAS = re.compile(r"/assets/ImageEditorDialog-[^/]+\.js$")
VALUES = re.compile(r"/assets/layerEditing-[^/]+\.js$")
APP = re.compile(r"/assets/main-[^/]+\.js$")
COMPONENTS_PAGE = re.compile(r"/assets/GraphicComponentsPage-[^/]+\.js$")
COMPONENTS = re.compile(r"/api/graphic-components$")
ANY_CODE = re.compile(r"/assets/[^/]+\.js$")
LISTING = re.compile(rf"/api/listings/{FIXTURE_LISTING}$")
PHONE_LABEL = "Flat Lay 01 · Ivory"


@pytest.fixture
def app_options() -> dict[str, Any]:
    return {"context_factory": offline_context}


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """The fixture listing whose ivory mockup holds a Round badge copy."""
    add_layers(workspace_root, BADGE, [COPY])
    return workspace_root


def _asked_for(page: Any) -> list[str]:
    asked: list[str] = []
    page.on("request", lambda request: asked.append(request.url))
    return asked


def _any(urls: list[str], pattern: re.Pattern[str]) -> bool:
    return any(pattern.search(url) for url in urls)


def _hold(page: Any, pattern: re.Pattern[str]) -> list[Any]:
    """Keeps the first request ``pattern`` matches waiting, in the list it answers."""
    held: list[Any] = []

    def hold(route: Any) -> None:
        held.append(route)

    page.route(pattern, hold, times=1)
    return held


def _open_image(page: Any) -> None:
    page.get_by_role("button", name=f"Open {PHONE_LABEL}", exact=True).click()


def _layers(page: Any) -> Any:
    return page.get_by_role("dialog", name=re.compile(r"^Image \d+ of \d+$")).get_by_role(
        "region", name="Layers"
    )


def _badge_row(page: Any) -> Any:
    return _layers(page).get_by_role("button", name="Round badge", exact=True)


def test_a_phones_layer_values_are_there_before_the_image_is_opened(phone_page) -> None:
    page = phone_page
    asked = _asked_for(page)
    with page.expect_response(VALUES):
        open_images(page)
    page.wait_for_load_state("networkidle")
    assert not _any(asked, CANVAS), "a phone has no canvas"
    page.route(ANY_CODE, lambda route: route.abort())
    _open_image(page)
    _badge_row(page).wait_for()


def test_an_image_opened_first_waits_in_its_layers_card(phone_page) -> None:
    page = phone_page
    held = _hold(page, VALUES)
    open_images(page)
    _open_image(page)
    _layers(page).get_by_text("Loading").wait_for()
    assert len(held) == 1
    held[0].continue_()
    _badge_row(page).click()
    _layers(page).get_by_role("textbox", name="Top line").wait_for()


def test_the_images_own_address_waits_for_no_second_round_trip(page) -> None:
    listing = _hold(page, LISTING)
    with page.expect_response(CANVAS):
        page.goto(f"{origin(page)}{IMAGE}")
    assert len(listing) == 1, "the code came while the listing was still on its way"
    listing[0].continue_()
    page.get_by_role("dialog", name="Image editor").wait_for()


def test_a_phone_asks_for_it_beside_the_app_at_an_images_address(phone_page) -> None:
    page = phone_page
    app = _hold(page, APP)
    with page.expect_response(VALUES):
        page.goto(f"{origin(page)}{IMAGE}", wait_until="commit")
    assert len(app) == 1, "it came while the app's own code was still on its way"
    app[0].continue_()
    _badge_row(page).wait_for()


@pytest.mark.parametrize(
    ("device", "address"),
    [("phone_page", f"/listings/{FIXTURE_LISTING}/images"), ("page", IMAGE)],
    ids=["a phone's list of images", "a desktop"],
)
def test_nothing_else_asks_for_it_beside_the_app(
    request: pytest.FixtureRequest, device: str, address: str
) -> None:
    page = request.getfixturevalue(device)
    _hold(page, APP)
    page.goto(f"{origin(page)}{address}", wait_until="commit")
    page.locator("#root").wait_for(state="attached")
    assert page.locator("link[rel=modulepreload][href*=layerEditing]").count() == 0


def test_the_components_list_is_asked_for_with_the_pages_code(page) -> None:
    code = _hold(page, COMPONENTS_PAGE)
    page.goto(f"{origin(page)}/")
    with page.expect_response(COMPONENTS) as answered:
        page.get_by_role("link", name="Graphic components").click()
    assert answered.value.ok
    assert len(code) == 1, "the list came while the page's code was still on its way"
    code[0].continue_()
    page.get_by_role("article", name="Round badge").wait_for()


def test_the_desktops_canvas_is_there_before_an_image_is_opened(page) -> None:
    with page.expect_response(CANVAS):
        open_images(page)
    page.wait_for_load_state("networkidle")
    page.route(ANY_CODE, lambda route: route.abort())
    image_tile(page).get_by_role("button", name=f"Edit {LABEL}").click()
    page.get_by_role("dialog", name="Image editor").wait_for()


@pytest.mark.parametrize("path", ["/", "/listings", "/orders"])
def test_no_other_page_loads_it(page, path: str) -> None:
    asked = _asked_for(page)
    page.goto(f"{origin(page)}{path}")
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(1000)
    assert not _any(asked, CANVAS)
    assert not _any(asked, VALUES)


def test_code_that_is_gone_fails_as_a_page_whose_code_is_gone(phone_page) -> None:
    """The app was built again since this tab opened, so the files it names aren't there."""
    page = phone_page
    page.route(
        re.compile(r"/assets/(layerEditing|AdminPage)-"), lambda route: route.fulfill(status=404)
    )
    failed = page.get_by_role("heading", name="Unexpected Application Error!")
    page.goto(f"{origin(page)}/admin")
    failed.wait_for()
    page.goto(f"{origin(page)}/listings/{FIXTURE_LISTING}/images")
    page.wait_for_timeout(1500)
    assert not failed.is_visible(), "loading it ahead fails without a word"
    _open_image(page)
    failed.wait_for()
