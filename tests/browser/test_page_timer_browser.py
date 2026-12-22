"""The speed check's timer: from a real press to the frame after its result is painted."""

from __future__ import annotations

import math
import time
from collections.abc import Iterator

import pytest

from tests.support.page_timer import LOCAL, SLOW, TimedPage, timed_page, timed_runs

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
SLOW_TO_DRAW = f"""<p>Text</p><script>
  new ResizeObserver(() => {{
    const until = performance.now() + {LATE};
    while (performance.now() < until);
  }}).observe(document.body);
</script>"""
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


def test_what_the_page_does_with_the_key_is_timed(timed: TimedPage) -> None:
    timed.page.evaluate(
        f"""() => window.addEventListener('keydown', () => {{
          const until = performance.now() + {LATE};
          while (performance.now() < until);
          document.querySelector('p').textContent = 'Done';
        }}, true)"""
    )
    assert timed.press(lambda: timed.page.keyboard.press("a"), done=DONE)["done"] > LATE


def test_a_shift_counts_from_the_press_that_moved_the_page(timed: TimedPage) -> None:
    timed.press(timed.page.get_by_role("button").click, done=DONE)
    timed.quiet()
    assert timed.layout_shift() > 0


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


TURNS_SLOW = f"""() => {{
  const frame = requestAnimationFrame;
  window.requestAnimationFrame = (f) => setTimeout(() => frame(f), {STUTTER_MS});
}}"""


def test_a_page_that_turns_slow_to_draw_is_thrown_away(
    browser_type, calibrator_server: str
) -> None:
    pages: list[TimedPage] = []

    def measure(timed: TimedPage) -> Iterator[str]:
        pages.append(timed)
        for run in range(2):
            if len(pages) == 1 and run == 1:
                timed.page.evaluate(TURNS_SLOW)
            yield f"page {len(pages)}, run {run}"

    runs = timed_runs(
        browser_type, calibrator_server, LOCAL, measure, slowest_frame_ms=STUTTER_MS / 2
    )
    assert runs == ["page 2, run 0", "page 2, run 1"]


def test_a_slow_result_is_kept(browser_type, calibrator_server: str) -> None:
    def measure(timed: TimedPage) -> Iterator[float]:
        timed.page.route(
            "**/button", lambda route: route.fulfill(body=BUTTON, content_type="text/html")
        )
        timed.open("/button", "document.querySelector('button')")
        yield timed.press(timed.page.get_by_role("button").click, done=DONE)["done"]

    limit = STUTTER_MS / 2
    (took,) = timed_runs(browser_type, calibrator_server, LOCAL, measure, slowest_frame_ms=limit)
    assert took > LATE


def test_an_app_that_slows_every_page_down_fails(browser_type, calibrator_server: str) -> None:
    def measure(timed: TimedPage) -> Iterator[None]:
        timed.page.evaluate(TURNS_SLOW)
        yield

    with pytest.raises(AssertionError, match="every page turned slow"):
        timed_runs(browser_type, calibrator_server, LOCAL, measure, slowest_frame_ms=STUTTER_MS / 2)


def test_a_reload_is_timed_until_its_first_paint(timed: TimedPage) -> None:
    def answer_late(route) -> None:
        time.sleep(LATE / 1000)
        route.fulfill(body=BUTTON, content_type="text/html")

    timed.page.route("**/button", answer_late)
    took = timed.reload("document.querySelector('button')")
    assert LATE < took < TOO_LONG


def test_drawing_the_first_frame_is_part_of_its_paint(timed: TimedPage) -> None:
    timed.page.route(
        "**/drawing", lambda route: route.fulfill(body=SLOW_TO_DRAW, content_type="text/html")
    )
    timed.open("/drawing", "document.querySelector('p')")
    assert timed.reload("document.querySelector('p')") > LATE


def test_the_page_being_left_is_not_drawn_again(browser_type, timed: TimedPage) -> None:
    """The next page would wait for that, on a long page for several frames."""
    browser_type.start_tracing(
        page=timed.page, categories=["disabled-by-default-devtools.timeline.invalidationTracking"]
    )
    timed.reload("document.querySelector('button')")
    trace = browser_type.stop_tracing()
    assert b"StyleRecalcInvalidationTracking" in trace
    assert b"PlatformColorChange" not in trace


def test_the_longest_task_is_the_one_the_act_brought(timed: TimedPage) -> None:
    def busy(ms: int) -> None:
        timed.page.evaluate(
            "ms => { setTimeout(() => {"
            " const from = performance.now(); while (performance.now() - from < ms); }) }",
            ms,
        )

    assert timed.longest_task(lambda: busy(TOO_LONG // 10)) >= TOO_LONG // 10
    assert LATE <= timed.longest_task(lambda: busy(LATE)) < TOO_LONG // 10


def test_a_result_already_there_cannot_be_timed(timed: TimedPage) -> None:
    with pytest.raises(Exception, match="there before the press: shown"):
        timed.press(timed.page.get_by_role("button").click, shown="document.body")


def test_the_slow_link_delays_every_answer(browser_type, calibrator_server: str) -> None:
    with timed_page(browser_type, calibrator_server, SLOW, slowest_frame_ms=ANY) as timed:
        timed.open("/orders", "document.querySelector('h1')")
        assert timed.request("/api/orders") > 200
