"""The order page's strip, from one order that needs the seller to the next: a bar that never
moves under the pointer, everyone in a panel above it, and the orders either side ready before
they are asked for."""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import pytest
from playwright.sync_api import expect

from etsy_listings.core.orders import OrderStore

from tests.support import orders
from tests.support.mobile import PHONE_CONTEXT
from tests.support.orders import delivered_regular_order, seed_custom_orders

pytestmark = pytest.mark.browser

IN_TURN = [
    orders.PRINTIFY,
    orders.REVISION,
    orders.PICK,
    orders.NEEDS_PHOTO,
    orders.BLOCKED,
    orders.REGULAR_ORDER,
]
"""Soonest ship-by date first; the regular order has none."""

LARGE = re.compile(r"[?&](editor=1|scale=editor)")


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    workspace = seed_custom_orders(workspace_root)
    now = datetime.now(UTC)
    delivered_regular_order(OrderStore(workspace), orders.REGULAR_ORDER, at=now)
    return workspace_root


def _strip(page):
    return page.get_by_role("navigation", name="Orders that need you")


def _people(page):
    return page.get_by_role("list", name="Everyone who needs you")


def _shown(page, receipt: int) -> None:
    page.get_by_role("heading", name=f"#{receipt}").wait_for()


def _open(page, server: str, receipt: int, width: int = 1440, height: int = 900) -> None:
    page.set_viewport_size({"width": width, "height": height})
    page.goto(f"{server}/orders/{receipt}")
    _shown(page, receipt)
    _strip(page).wait_for()


def _middle(locator) -> tuple[float, float]:
    box = locator.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def _bar_box(page) -> dict[str, float]:
    """The bar's, by the count in its middle: the panel is a box of its own."""
    box = _strip(page).locator("button[aria-expanded]").locator("..").bounding_box()
    assert box is not None
    return box


@pytest.mark.parametrize("panel", ["open", "closed"])
def test_next_stays_under_the_pointer_from_order_to_order(
    page, calibrator_server: str, panel: str
) -> None:
    _open(page, calibrator_server, IN_TURN[0])
    before = _bar_box(page)
    # The first move a page sees comes from nowhere, so it says it moved by nothing.
    page.mouse.move(*_middle(page.get_by_role("link", name="Next: ")), steps=2)
    expect(_people(page)).to_be_visible()
    assert _bar_box(page) == before
    if panel == "closed":
        page.keyboard.press("Escape")
        expect(_people(page)).to_be_hidden()

    for receipt in IN_TURN[1:]:
        page.mouse.down()
        page.mouse.up()
        _shown(page, receipt)
        assert _bar_box(page) == before
        expect(_people(page)).to_be_visible(visible=panel == "open")


def test_the_panel_opens_for_a_pointer_that_moves_not_for_one_the_page_came_to(
    page, calibrator_server: str
) -> None:
    _open(page, calibrator_server, orders.PICK)
    spot = _middle(page.get_by_role("link", name="Next: "))
    page.goto(f"{calibrator_server}/orders")
    row = page.get_by_role("link", name=f"#{orders.PICK}", exact=True)
    row.wait_for()
    page.mouse.move(*spot)

    row.focus()
    page.keyboard.press("Enter")
    _strip(page).wait_for()
    page.wait_for_timeout(500)
    expect(_people(page)).to_be_hidden()

    page.mouse.move(spot[0] + 3, spot[1])
    expect(_people(page)).to_be_visible()
    page.mouse.move(200, 200)
    expect(_people(page)).to_be_hidden()


def test_the_panel_opens_for_the_keyboard_and_reaches_everyone(
    page, calibrator_server: str
) -> None:
    _open(page, calibrator_server, IN_TURN[0])
    page.get_by_role("link", name="Next: ").focus()
    page.keyboard.press("Tab")

    jo = _people(page).get_by_role("link").first
    expect(jo).to_be_focused()
    expect(jo).to_have_attribute("aria-current", "page")
    page.keyboard.press("Tab")
    page.keyboard.press("Enter")

    _shown(page, IN_TURN[1])
    expect(_people(page)).to_be_hidden()


def test_the_panel_opens_at_the_order_on_screen_and_the_page_stays_put(
    page, calibrator_server: str
) -> None:
    """More people than its two rows show, with the order on screen the last of them."""

    def crowd(route) -> None:
        answer = route.fetch()
        listed = answer.json()
        jo = next(row for row in listed["orders"] if row["receipt"] == IN_TURN[0])
        listed["orders"] += [jo | {"receipt": n, "photo": None} for n in range(1, 25)]
        route.fulfill(response=answer, json=listed)

    page.route("**/api/orders", crowd)
    _open(page, calibrator_server, orders.REGULAR_ORDER, 1000, 600)
    page.mouse.move(0, 0)
    page.get_by_role("button", name="30 of 30").hover()

    def in_view(receipt: int) -> bool:
        panel = _people(page).bounding_box()
        person = _people(page).locator(f"a[href='/orders/{receipt}']").bounding_box()
        below = person["y"] - panel["y"]
        return 0 <= below <= panel["height"] - person["height"]

    expect(_people(page)).to_be_visible()
    assert in_view(orders.REGULAR_ORDER)
    assert not in_view(1)
    assert page.evaluate("() => window.scrollY") == 0


class _Asked:
    """What the page asked the server for."""

    def __init__(self, page) -> None:
        self.urls: list[str] = []
        self.streams: set[object] = set()
        page.on("request", self._sent)
        page.on("requestfailed", self._over)
        page.on("requestfinished", self._over)

    def _sent(self, request) -> None:
        self.urls.append(request.url)
        if "/events" in request.url:
            self.streams.add(request)

    def _over(self, request) -> None:
        self.streams.discard(request)

    def order(self, receipt: int) -> list[str]:
        return [url for url in self.urls if url.endswith(f"/api/orders/{receipt}")]

    def pictures(self, receipt: int) -> list[str]:
        """Those of ``receipt`` that an order page shows large."""
        return [url for url in self.urls if str(receipt) in url and LARGE.search(url)]

    def until(self, page, holds: Callable[[], object]) -> None:
        for _ in range(200):
            if holds():
                return
            page.wait_for_timeout(50)
        raise AssertionError("\n".join(self.urls))


def test_a_step_to_an_order_read_ahead_asks_for_nothing_it_shows(
    page, calibrator_server: str
) -> None:
    page.goto("about:blank")
    asked = _Asked(page)
    _open(page, calibrator_server, orders.NEEDS_PHOTO)
    # The one before, Hannah's, has a design and its mockup; it is asked for last.
    asked.until(page, lambda: len(asked.pictures(orders.PICK)) == 2)
    page.wait_for_timeout(1000)
    lists = [url for url in asked.urls if url.endswith("/api/orders")]
    assert len(lists) == 1
    asked.urls.clear()

    page.keyboard.press("k")
    _shown(page, orders.PICK)
    page.wait_for_function(
        """() => new Set([...document.images]
            .filter(i => /[?&](editor=1|scale=editor)/.test(i.src))
            .filter(i => i.complete && i.naturalWidth > 0).map(i => i.src)).size === 2"""
    )
    page.wait_for_timeout(1000)

    assert asked.order(orders.PICK) == []
    assert asked.pictures(orders.PICK) == []
    assert not [url for url in asked.urls if url.endswith("/api/orders")]
    # And the one after next is on its way.
    assert len(asked.order(orders.REVISION)) == 1


@pytest.mark.parametrize(
    "press",
    [
        "document.querySelector('a[aria-label^=\"Next: \"]').click()",
        f"document.querySelector('ol a[href=\"/orders/{orders.NEEDS_PHOTO}\"]').click()",
        "document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'j', bubbles: true}))",
    ],
    ids=["Next", "a person", "J"],
)
def test_an_order_read_ahead_is_on_the_page_before_its_press_is_over(
    page, calibrator_server: str, press: str
) -> None:
    """A browser puts work that is left for later off until after its next frame, or several."""
    asked = _Asked(page)
    _open(page, calibrator_server, orders.PICK)
    asked.until(page, lambda: asked.pictures(orders.NEEDS_PHOTO))

    shown = page.evaluate(f"() => {{ {press}; return document.querySelector('h1').textContent }}")

    assert shown == f"#{orders.NEEDS_PHOTO}"


def test_five_quick_steps_leave_one_event_stream_open(page, calibrator_server: str) -> None:
    asked = _Asked(page)
    _open(page, calibrator_server, IN_TURN[0])
    asked.until(page, lambda: len(asked.streams) == 1)

    for _ in IN_TURN[1:]:
        page.keyboard.press("j")
        page.wait_for_timeout(50)
    _shown(page, IN_TURN[-1])
    page.wait_for_timeout(1000)

    assert [stream.url.split("?")[0] for stream in asked.streams] == [
        f"{calibrator_server}/api/orders/{IN_TURN[-1]}/events"
    ]


@pytest.mark.parametrize("size", [(1440, 900), (1280, 800), (1100, 800), (1000, 800)])
def test_the_last_line_scrolls_clear_of_the_strip(
    page, calibrator_server: str, size: tuple[int, int]
) -> None:
    _open(page, calibrator_server, orders.PICK, *size)
    before = _bar_box(page)
    assert before["y"] + before["height"] == pytest.approx(size[1] - 26.4, abs=1)
    column = page.locator(".ox-left" if size[0] >= 1100 else ".ox-page").bounding_box()
    assert column is not None
    assert before["x"] + before["width"] / 2 == pytest.approx(
        column["x"] + column["width"] / 2, abs=1
    )

    page.get_by_role("link", name="Orders", exact=True).last.hover()
    page.mouse.wheel(0, 5000)
    page.wait_for_timeout(300)

    last = (
        page.get_by_role("region", name="From the buyer").get_by_role("link")
        if size[0] >= 1100
        else page.get_by_test_id("timeline-scroll")
    ).bounding_box()
    assert last["y"] + last["height"] <= before["y"]
    assert _bar_box(page) == pytest.approx(before, abs=1)


def test_the_next_order_starts_at_its_top(page, calibrator_server: str) -> None:
    _open(page, calibrator_server, orders.PICK, 1000, 600)
    # The wheel's glide has to end, or it carries on over the next order.
    page.evaluate(
        "() => { window.rested = new Promise(done => addEventListener('scrollend', done)); }"
    )
    page.mouse.wheel(0, 5000)
    page.evaluate("() => window.rested")
    assert page.evaluate("() => window.scrollY") > 200

    page.keyboard.press("j")
    _shown(page, orders.NEEDS_PHOTO)

    assert page.evaluate("() => window.scrollY") == 0


@pytest.mark.parametrize("engine", ["browser_type", "webkit_browser"])
def test_the_phone_s_arrows_sit_beside_more_and_stay_put(
    request: pytest.FixtureRequest, calibrator_server: str, engine: str
) -> None:
    device = {**PHONE_CONTEXT, "viewport": {"width": 360, "height": 740}}
    context = request.getfixturevalue(engine).new_context(**device)
    page = context.new_page()
    page.goto(f"{calibrator_server}/orders/{orders.PICK}")
    _shown(page, orders.PICK)
    pill = _strip(page)
    box = pill.bounding_box()
    more = page.get_by_role("button", name="More actions")
    beside = more.bounding_box()

    assert (box["y"], box["height"]) == (beside["y"], beside["height"])
    assert box["x"] + box["width"] + 8 == pytest.approx(beside["x"], abs=0.5)
    for link in pill.get_by_role("link").all():
        at = link.bounding_box()
        assert at["width"] >= 44
        # A finger just outside the glass still finds the arrow.
        for y in (at["y"] - 1, at["y"] + at["height"] + 1):
            assert link.evaluate(
                "(a, [x, y]) => document.elementFromPoint(x, y) === a",
                [at["x"] + at["width"] / 2, y],
            )

    more.click()
    expect(pill).to_be_hidden()
    page.keyboard.press("Escape")
    pill.get_by_role("link", name="Next: ").click()
    _shown(page, orders.NEEDS_PHOTO)
    assert pill.bounding_box() == box
    context.close()
