"""Times a press in a real page: from the event to the second animation frame after its result is
in the document, so painting counts. A reload is timed to the end of the first frame itself."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

SCRIPT = Path(__file__).with_suffix(".js").read_text(encoding="utf-8")
WINDOW = {"width": 1440, "height": 900}
WAIT_MS = 60_000
SMALL_FILE = "/favicon.png"
"""Opens the app's origin without loading any of the app."""
TRIES = 10
PAGES_TRIED = 40
"""Half of them may turn slow once they show the app."""
FRAMES_AT_ONCE = ("--disable-gpu-vsync", "--disable-frame-rate-limit")
"""Chromium's arguments for drawing a frame as soon as it is asked for. A page ready about when a
frame is due otherwise waits for that one or the next, 16.7 ms apart, by chance."""
THE_BROWSERS_OWN = {
    "color_scheme": "null",
    "reduced_motion": "null",
    "forced_colors": "null",
    "contrast": "null",
}
"""Turns off the media Playwright emulates unless told not to. Chromium drops that from the page
being left as a reload begins and styles all of it again; with 500 listings on it, that held the
next page up for 58 ms in some reloads and not in others."""


@dataclass(frozen=True)
class Link:
    """The network between the browser and the server."""

    name: str
    latency_ms: int = 0
    megabits: float = 0

    def apply(self, devtools: Any) -> None:
        if self.latency_ms == 0:
            return
        bytes_a_second = self.megabits * 1_000_000 / 8
        devtools.send(
            "Network.emulateNetworkConditions",
            {
                "offline": False,
                "latency": self.latency_ms,
                "downloadThroughput": bytes_a_second,
                "uploadThroughput": bytes_a_second,
            },
        )


LOCAL = Link("local")
SLOW = Link("slow", latency_ms=200, megabits=5)
"""About what a phone away from home sees. Chromium's latency is the least time from a request to
its answer, so the server's own time below 200 ms shows only on the local link."""


@dataclass(frozen=True)
class TimedPage:
    page: Any
    base_url: str
    devtools: Any

    def open(self, path: str, shown: str) -> None:
        """Opens ``path`` and waits until the expression ``shown`` holds and the page is still."""
        self.page.goto(f"{self.base_url}{path}")
        self.wait(shown)

    def reload(self, shown: str) -> float:
        """Reloads the page and waits as :meth:`open` does. Milliseconds until its first text or
        picture was painted.

        Both ends are read on the page's own clock: Chromium's entry for the first paint counts
        from a time the browser process stamps to one the display process stamps, and each of
        those clocks can be tens of milliseconds off.
        """
        before = self._clock_zero()
        with self.page.expect_navigation():
            asked = self.page.evaluate("timer.reload()")
        self.wait(shown)
        painted = self.page.evaluate("timer.firstPaint")
        return float(self._clock_zero() + painted - before - asked)

    def _clock_zero(self) -> float:
        """Where this document's ``performance.now()`` starts, on the renderer's clock, in ms."""
        metrics = self.devtools.send("Performance.getMetrics")["metrics"]
        return next(each["value"] for each in metrics if each["name"] == "NavigationStart") * 1000

    def wait(self, shown: str) -> None:
        self.page.wait_for_function(shown)
        self.quiet()

    def quiet(self) -> None:
        self.page.evaluate("timer.quiet()")

    def press(self, act: Callable[[], object], **marks: str) -> dict[str, float]:
        """Milliseconds from the click or key ``act`` makes until each mark's result is painted.
        A mark is an expression that turns true, or gives a promise, when it is there."""
        self.page.evaluate("marks => timer.arm(marks)", marks)
        act()
        times: dict[str, float] = self.page.evaluate("timer.pressed()")
        return times

    def frame_ms(self) -> float:
        return float(self.page.evaluate("timer.frame()"))

    def layout_shift(self) -> float:
        """How far the page has moved under the reader since the last press, or since it loaded."""
        return float(self.page.evaluate("timer.layoutShift()"))

    def longest_task(self, act: Callable[[], object]) -> float:
        """The longest the page is busy at one stretch from ``act`` until it is still again. 0
        when that is under 50 ms, which the browser doesn't report."""
        before = self.page.evaluate("timer.now()")
        act()
        self.quiet()
        return float(self.page.evaluate("from => timer.longestTask(from)", before))

    def request(self, path: str) -> float:
        """How long the server takes to answer ``path`` in full, past the browser's cache."""
        return float(self.page.evaluate("path => timer.request(path)", path))


@contextmanager
def _page(browser: Any, base_url: str, device: dict[str, Any]) -> Iterator[TimedPage]:
    context = browser.new_context(**{"viewport": WINDOW, **device}, **THE_BROWSERS_OWN)
    context.set_default_timeout(WAIT_MS)
    context.add_init_script(SCRIPT)
    try:
        page = context.new_page()
        devtools = context.new_cdp_session(page)
        devtools.send("Performance.enable")
        yield TimedPage(page, base_url, devtools)
    finally:
        context.close()


@contextmanager
def timed_page(
    browser: Any,
    base_url: str,
    link: Link = LOCAL,
    *,
    slowest_frame_ms: float = 20,
    device: dict[str, Any] | None = None,
) -> Iterator[TimedPage]:
    """A page in a browser profile of its own, so nothing is cached from another. ``device``: what
    Playwright emulates in place of a laptop's window.

    On Windows some of Chromium's headless pages draw only every 50 ms or so, which would add 70 ms
    to every press. Such a page is replaced before it times anything; :func:`timed_runs` watches
    for one that turns slow later.
    """
    for _ in range(TRIES):
        with _page(browser, base_url, device or {}) as timed:
            timed.page.goto(f"{base_url}{SMALL_FILE}")
            if (frame := timed.frame_ms()) > slowest_frame_ms:
                continue
            link.apply(timed.devtools)
            yield timed
            return
    raise AssertionError(f"the browser draws a frame every {frame:.0f} ms, not {slowest_frame_ms}")


def timed_runs[Run](
    browser: Any,
    base_url: str,
    link: Link,
    measure: Callable[[TimedPage], Iterable[Run]],
    *,
    slowest_frame_ms: float = 20,
    device: dict[str, Any] | None = None,
) -> list[Run]:
    """What ``measure`` gives for one page, each run given once the page is still again.

    A page can turn slow to draw once it has loaded the app, or between two runs. It is then thrown
    away with all its runs, whatever they took: only its frames while nothing happens are judged.
    An app that slows every page down fails here.
    """
    for _ in range(PAGES_TRIED):
        runs: list[Run] = []
        page = timed_page(browser, base_url, link, slowest_frame_ms=slowest_frame_ms, device=device)
        with page as timed:
            for run in measure(timed):
                if (frame := timed.frame_ms()) > slowest_frame_ms:
                    break
                runs.append(run)
            else:
                return runs
    raise AssertionError(f"every page turned slow: a frame every {frame:.0f} ms while still")
