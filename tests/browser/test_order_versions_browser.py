"""Picking a version on the order page: each one is on the shirt at one size, a press shows at
once, and the server has the last word."""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import pytest
from playwright.sync_api import expect

from etsy_listings.core.orders import OrderStore, Version, new_event
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import orders
from tests.support.mobile import PHONE_CONTEXT, assert_mobile_page_fits
from tests.support.orders import SYNTHETIC, seed_custom_orders

pytestmark = pytest.mark.browser

A, B, C, D = (f"Candidate {letter}" for letter in "ABCD")
PICK_URL = f"**/api/orders/{orders.PICK}/current-version"
LONG_NAME = "Bartholomew-Alexander"
PHONES = [(390, 844), (360, 740)]
BOXES = """() => Object.fromEntries(
    ['main', '[aria-label="Next step"]', '[aria-label="Next step"] button',
        '[aria-label=Versions] > *', '[aria-label=Versions] [role=radio]',
        '[aria-label=Versions] img', '[data-testid=timeline-scroll]',
        '[aria-label="From the buyer"]']
    .flatMap(css => [...document.querySelectorAll(css)].map((e, at) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return [`${css} ${at}`, [x, y + window.scrollY, width, height].map(n => Math.round(n))];
    })))"""
"""Where everything a pick could move is, to the pixel."""
WINDOWS = [(1440, 900), (1280, 800), (1100, 800), (1000, 800), *PHONES]


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    seed_custom_orders(workspace_root)
    return workspace_root


def _store(root: Path) -> OrderStore:
    return OrderStore(Workspace.discover(root_override=root))


def _four_versions(root: Path) -> None:
    store = _store(root)
    folder = store.workspace.order_dir(orders.PICK) / "versions"
    more = [Version(id=i, model="gpt-image-2", made_at=datetime.now(UTC)) for i in ("v3", "v4")]
    for n, version in enumerate(more, start=3):
        (folder / f"{version.id}.png").write_bytes(SYNTHETIC.design(orders.PICK, n))
    store.update_custom(
        orders.PICK, lambda o: o.model_copy(update={"versions": [*o.versions, *more]})
    )


def _open(page, server: str, receipt: int = orders.PICK) -> None:
    page.goto(f"{server}/orders/{receipt}")
    page.get_by_role("heading", name=f"#{receipt}").wait_for()
    _versions(page).wait_for()


def _versions(page):
    return page.get_by_role("radiogroup", name="Versions")


def _tile(page, label: str):
    return _versions(page).get_by_role("group", name=label, exact=True)


def _radio(page, label: str):
    return _versions(page).get_by_role("radio", name=label, exact=True)


def _review(page, label: str):
    return page.get_by_role("button", name=f"Review {label}")


def _send(page):
    message = page.get_by_role("listitem", name="Message to send")
    return message.get_by_role("button", name="Send", exact=True)


class _Held:
    """What the page has sent to ``url``, held back until the test lets the server have it."""

    def __init__(self, page, url: str | re.Pattern[str]) -> None:
        self.routes: list = []
        page.route(url, self._hold)
        self._page = page

    def _hold(self, route) -> None:
        self.routes.append(route)

    def versions(self) -> list[str]:
        return [route.request.post_data_json["version"] for route in self.routes]

    def until_sent(self, count: int) -> None:
        for _ in range(100):
            if len(self.routes) >= count:
                return
            self._page.wait_for_timeout(20)
        raise AssertionError([route.request.url for route in self.routes])


def _watch_picked(page) -> Callable[[], list[str]]:
    """Every version the page shows as picked from here on, in turn."""
    page.evaluate(
        """() => {
            const grid = document.querySelector('[role=radiogroup][aria-label=Versions]');
            const now = () => [...grid.querySelectorAll('[role=radio][aria-checked=true]')]
                .map(radio => radio.getAttribute('aria-label')).join();
            window.picked = [now()];
            new MutationObserver(() => {
                if (window.picked.at(-1) !== now()) window.picked.push(now());
            }).observe(grid, { subtree: true, attributes: true, childList: true });
        }"""
    )
    return lambda: page.evaluate("() => window.picked")


def test_a_pick_shows_before_the_server_answers_and_sending_waits_for_it(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    held = _Held(page, PICK_URL)
    _open(page, calibrator_server)
    expect(_review(page, A)).to_be_visible()
    expect(_send(page)).to_be_enabled()

    _radio(page, B).click()

    expect(_radio(page, B)).to_be_checked()
    expect(_radio(page, A)).not_to_be_checked()
    expect(_tile(page, B).locator("svg").first).to_be_visible()
    expect(_review(page, B)).to_be_visible()
    expect(_send(page)).to_be_disabled()
    held.until_sent(1)
    assert _store(workspace_root).require_custom(orders.PICK).current_version == "v1"

    held.routes[0].continue_()
    expect(_review(page, B)).to_be_visible()
    expect(_send(page)).to_be_enabled()
    expect(_radio(page, B)).to_be_checked()
    assert _store(workspace_root).require_custom(orders.PICK).current_version == "v2"


def test_a_refused_pick_is_taken_back_and_says_why(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    held = _Held(page, PICK_URL)
    _open(page, calibrator_server)
    _radio(page, B).click()
    expect(_review(page, B)).to_be_visible()
    expect(_send(page)).to_be_disabled()
    held.until_sent(1)

    held.routes[0].fulfill(status=409, json={"detail": "This order was just cancelled."})

    expect(page.get_by_text("This order was just cancelled.")).to_be_visible()
    expect(_radio(page, A)).to_be_checked()
    expect(_radio(page, B)).not_to_be_checked()
    expect(_tile(page, A).get_by_role("button", name=f"Refine {A}")).to_be_visible()
    expect(_tile(page, B).get_by_role("button", name=f"Refine {B}")).to_be_hidden()
    expect(_review(page, A)).to_be_visible()
    expect(_send(page)).to_be_enabled()


def test_the_last_of_quick_picks_wins_and_no_older_one_comes_back(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    _four_versions(workspace_root)
    held = _Held(page, PICK_URL)
    _open(page, calibrator_server)
    # The page follows the order's events only once it has been open a moment.
    page.wait_for_timeout(1000)
    picked = _watch_picked(page)

    for label in (B, C, D):
        _radio(page, label).click()
    held.until_sent(1)
    # Something else happens to the order meanwhile, which loads the page with the old version.
    with page.expect_response(re.compile(rf"/api/orders/{orders.PICK}$")):
        _store(workspace_root).append(
            orders.PICK, new_event("app", datetime.now(UTC), title="Tracking number checked")
        )
    page.get_by_text("Tracking number checked").wait_for()
    expect(_radio(page, D)).to_be_checked()
    held.routes[0].continue_()
    held.until_sent(2)
    held.routes[1].continue_()

    expect(_review(page, D)).to_be_visible()
    expect(_send(page)).to_be_enabled()
    assert held.versions() == ["v2", "v4"]
    assert _store(workspace_root).require_custom(orders.PICK).current_version == "v4"
    page.wait_for_timeout(500)
    assert picked() == [A, B, C, D]


@pytest.mark.parametrize("size", WINDOWS, ids=lambda size: str(size[0]))
def test_a_pick_moves_nothing(
    browser_type, calibrator_server: str, workspace_root: Path, size: tuple[int, int]
) -> None:
    """With a warning on one version, and a name that leaves the buttons no room to spare."""
    _four_versions(workspace_root)
    _store(workspace_root).update(
        orders.PICK, lambda order: order.model_copy(update={"buyer_first_name": LONG_NAME})
    )
    viewport = {"width": size[0], "height": size[1]}
    options = {**PHONE_CONTEXT, "viewport": viewport} if size in PHONES else {"viewport": viewport}
    context = browser_type.new_context(**options)
    page = context.new_page()
    _open(page, calibrator_server)
    _settled(page)
    before = page.evaluate(BOXES)

    for label in (B, C, D, A):
        # A press by script: a real one may scroll the tile into view first.
        _radio(page, label).evaluate("e => e.click()")
        expect(_radio(page, label)).to_be_checked()
        assert page.evaluate(BOXES) == before
    if size in PHONES:
        assert_mobile_page_fits(page)
        tiles = [_tile(page, label).bounding_box() for label in (A, B, C)]
        assert tiles[0]["y"] == tiles[1]["y"] < tiles[2]["y"]
    context.close()


def _settled(page) -> None:
    page.wait_for_function(
        "() => [...document.images].every(image => image.complete) && document.fonts.status"
        " === 'loaded'"
    )


def test_an_undrawn_mockup_shows_its_design_and_moves_nothing_when_it_comes(
    page, calibrator_server: str
) -> None:
    held = _Held(page, re.compile(r"/api/mockup-preview\?.*v2\.png"))
    _open(page, calibrator_server)
    tile = _tile(page, B)
    design = tile.get_by_role("radio").locator("img").first
    page.wait_for_function("e => e.complete && e.naturalWidth > 0", arg=design.element_handle())
    before = tile.bounding_box()
    # Nothing covers the design yet.
    mockup = tile.get_by_role("img", name=f"{B} on the Ivory mockup", include_hidden=True)
    assert mockup.evaluate("e => e.naturalWidth") == 0

    for route in held.routes:
        route.continue_()

    page.wait_for_function("e => e.naturalWidth > 0", arg=mockup.element_handle())
    assert tile.bounding_box() == before


def test_a_phone_s_large_picture_is_never_of_a_version_not_picked(
    phone_page, calibrator_server: str
) -> None:
    page = phone_page
    held = _Held(page, re.compile(r"/api/mockup-preview\?.*v2\.png"))
    _open(page, calibrator_server)
    _large_picture(page, "/api/mockup-preview", "v1.png")

    _radio(page, B).tap()

    page.evaluate("() => window.scrollTo(0, 0)")
    _large_picture(page, "/api/files/", "v2.png")
    for route in held.routes:
        route.continue_()
    _large_picture(page, "/api/mockup-preview", "v2.png")


def _large_picture(page, address: str, version: str) -> None:
    """Waits until the topmost loaded picture across the top of a phone's page is this one."""
    page.wait_for_function(
        """([address, version]) => {
            const { src } = document.elementsFromPoint(window.innerWidth / 2, 200)
                .find(e => e.tagName === 'IMG' && e.complete && e.naturalWidth > 0) ?? {};
            return src?.includes(address) && decodeURIComponent(src).includes(version);
        }""",
        arg=[address, version],
        timeout=10_000,
    )


def test_arrow_keys_pick_and_keep_the_version_clear_of_the_strip(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    _four_versions(workspace_root)
    page.set_viewport_size({"width": 1440, "height": 900})
    _open(page, calibrator_server)
    _settled(page)
    _radio(page, A).focus()

    for label in (B, C, D):
        page.keyboard.press("ArrowRight")
        expect(_radio(page, label)).to_be_focused()
        expect(_radio(page, label)).to_be_checked()
        expect(_review(page, label)).to_be_visible()
        strip = page.get_by_role("navigation", name="Orders that need you").bounding_box()
        tile = _tile(page, label).bounding_box()
        assert tile["y"] >= 0
        assert tile["y"] + tile["height"] <= strip["y"]

    page.keyboard.press("ArrowRight")
    expect(_radio(page, A)).to_be_checked()
    expect(_review(page, A)).to_be_visible()
    expect(_send(page)).to_be_enabled()
    assert _store(workspace_root).require_custom(orders.PICK).current_version == "v1"


def test_the_picked_version_opens_full_size(page, calibrator_server: str) -> None:
    _open(page, calibrator_server)

    _radio(page, A).click()

    shown = page.get_by_role("dialog")
    expect(shown.get_by_text(f"{A} · Ivory mockup")).to_be_visible()
    page.keyboard.press("Escape")
    expect(shown).to_be_hidden()

    _tile(page, B).get_by_role("button", name=f"View {B}'s design full size").click()
    expect(shown.get_by_text(f"{B} · design")).to_be_visible()
    page.keyboard.press("Escape")
    expect(_radio(page, A)).to_be_checked()


def test_every_version_of_the_next_order_is_there_before_it_is_opened(
    page, calibrator_server: str, workspace_root: Path
) -> None:
    _four_versions(workspace_root)
    asked: list[str] = []
    page.on("request", lambda request: asked.append(request.url))
    _open(page, calibrator_server, orders.REVISION)
    mockups = [f"v{n}.png" for n in range(1, 5)]
    pictures = re.compile(rf"/api/mockup-preview\?.*{orders.PICK}.*(v\d\.png)")

    def read() -> list[str]:
        return sorted(found[1] for url in asked if (found := pictures.search(url)))

    for _ in range(200):
        if read() == mockups:
            break
        page.wait_for_timeout(50)
    assert read() == mockups
    page.wait_for_timeout(1000)
    asked.clear()

    page.keyboard.press("j")
    page.get_by_role("heading", name=f"#{orders.PICK}").wait_for()
    _settled(page)
    page.wait_for_timeout(500)

    assert read() == []
