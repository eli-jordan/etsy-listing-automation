"""The speed check's timer: from a real press to the frame after its result is painted."""

from __future__ import annotations

import math
import time
from collections.abc import Iterator

import pytest

from tests.support.page_timer import SLOW, TimedPage, timed_page

pytestmark = pytest.mark.browser

LATE = 120
TOO_LONG = 5_000
STUTTER_MS = 150
ANY = math.inf
"""A busy machine's frames will do where no time is judged."""

BUTTON = f"""<button onclick="setTimeout(() => {{
  const said = document.createElement('p');
  said.textContent = 'Done';
  document.body.prepend(said);
}}, {LATE})">Press</button><p>Below</p>"""
DONE = "document.querySelector('p').textContent === 'Done'"


@pytest.fixture
def timed(browser_type, calibrator_server: str) -> Iterator[TimedPage]:
    with timed_page(browser_type, calibrator_server, slowest_frame_ms=ANY) as timed:
        timed.page.route(
            "**/button", lambda route: route.fulfill(body=BUTTON, content_type="text/html")
        )
        timed.open("/button", "document.querySelector('button')")
        yield timed


def test_a_press_is_timed_until_what_it_brings_is_painted(timed: TimedPage) -> None:
    button = timed.page.get_by_role("button")
    times = timed.press(button.click, done=DONE, pressed="document.activeElement !== document.body")
    assert times["done"] > LATE
    assert 0 < times["pressed"] < times["done"]


def test_a_shift_counts_from_the_press_that_moved_the_page(timed: TimedPage) -> None:
    timed.press(timed.page.get_by_role("button").click, done=DONE)
    timed.quiet()
    assert timed.layout_shift() > 0


def test_the_longest_task_is_the_one_that_held_the_page_up(timed: TimedPage) -> None:
    def hold_up(ms: int) -> None:
        busy = "const from = performance.now(); while (performance.now() - from < %d);"
        timed.page.evaluate("code => new Promise(d => setTimeout(() => d(eval(code))))", busy % ms)

    assert timed.longest_task(lambda: [hold_up(LATE), hold_up(2 * LATE)]) >= 2 * LATE
    assert LATE <= timed.longest_task(lambda: hold_up(LATE)) < 2 * LATE


class _StutteringBrowser:
    """A browser whose first pages draw a frame every ``STUTTER_MS``, as some of Chromium's do."""

    def __init__(self, browser, slow_pages: int) -> None:
        self._browser = browser
        self.left = slow_pages

    def new_context(self, **options):
        context = self._browser.new_context(**options)
        if self.left > 0:
            self.left -= 1
            context.add_init_script(
                "window.requestAnimationFrame = f =>"
                f" setTimeout(() => f(performance.now()), {STUTTER_MS})"
            )
        return context


def test_a_page_that_draws_too_few_frames_is_replaced(browser_type, calibrator_server: str) -> None:
    browser = _StutteringBrowser(browser_type, slow_pages=1)
    with timed_page(browser, calibrator_server, slowest_frame_ms=STUTTER_MS / 2) as timed:
        assert timed.frame_ms() < STUTTER_MS / 2
    assert browser.left == 0


def test_a_reload_is_timed_until_its_first_paint(timed: TimedPage) -> None:
    def answer_late(route) -> None:
        time.sleep(LATE / 1000)
        route.fulfill(body=BUTTON, content_type="text/html")

    timed.page.route("**/button", answer_late)
    took = timed.reload("document.querySelector('button')")
    assert LATE < took < TOO_LONG


def test_a_result_already_there_cannot_be_timed(timed: TimedPage) -> None:
    with pytest.raises(Exception, match="there before the press: shown"):
        timed.press(timed.page.get_by_role("button").click, shown="document.body")


def test_the_slow_link_delays_every_answer(browser_type, calibrator_server: str) -> None:
    with timed_page(browser_type, calibrator_server, SLOW, slowest_frame_ms=ANY) as timed:
        timed.open("/orders", "document.querySelector('h1')")
        assert timed.request("/api/orders") > 200
