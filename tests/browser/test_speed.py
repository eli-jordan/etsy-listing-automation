"""How long the built app takes, in a real browser on a local and on a slow link.

Opt-in (``speed``), for one machine with nothing else running: build the SPA, then
``env -u ETSY_LISTINGS_ROOT uv run pytest -m speed``. It prints a table and fails when a row is
over its limit; ``SPEED_REPORT=<file>`` also writes every run as JSON. Compare times only with
those of the same machine.
"""

from __future__ import annotations

import os
import re
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
from PIL import Image

from etsy_listings.core.orders import OrderStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support import orders
from tests.support.builders import copy_listing
from tests.support.clients import FakeClients
from tests.support.page_timer import FRAMES_AT_ONCE, LOCAL, SLOW, Link, TimedPage, timed_page
from tests.support.speed import Limit, Row, SpeedReport

pytestmark = pytest.mark.speed

RUNS = 10
FRESH_PAGES = {LOCAL.name: 8, SLOW.name: 3}
RELOADS = 4
LISTINGS = 500

NEXT_ORDERS = (
    orders.NEEDS_PHOTO,
    orders.PICK,
    orders.REVISION,
    orders.PRINTIFY,
    orders.BLOCKED,
)
"""Orders that need the seller and have a picture; a delivered regular order is the sixth."""

ORDER_LIST = "document.querySelector('.co-row')"
A_LISTING = "document.querySelector('.listing-row__link')"
A_COUNT = "document.querySelector('.stat-card')"


def order_shown(receipt: int) -> str:
    return (
        f"document.querySelector('h1')?.textContent.trim() === '#{receipt}'"
        " && document.querySelector('[aria-label=\"Next step\"]')"
        " && document.querySelector('[data-testid=timeline-scroll]')"
    )


def pictures_shown(receipt: int) -> str:
    return f"{order_shown(receipt)} && timer.picturesShown()"


def version_picked(name: str) -> str:
    picked = "document.querySelector('[role=radio][aria-checked=true]')"
    return f"{picked}?.textContent.includes('{name}')"


PAGES = {
    "Dashboard": ("/", A_COUNT),
    "Orders": ("/orders", ORDER_LIST),
    "an order": (f"/orders/{orders.PICK}", pictures_shown(orders.PICK)),
    "Listings": ("/listings", A_LISTING),
}

FIRST_PAINT = {
    "Dashboard": {LOCAL.name: 28.3, SLOW.name: 250.0},
    "Orders": {LOCAL.name: 30.1, SLOW.name: 245.1},
    "an order": {LOCAL.name: 28.1, SLOW.name: 243.9},
    "Listings": {LOCAL.name: 37.2, SLOW.name: 257.8},
}
"""Each page's median first paint in the feature's speed record (speed-baseline.md)."""

STEADY = Limit(slowest=0.02)
"""How far a page may move while it loads, in every run."""


def _first_paint_limit(page: str, link: Link) -> Limit:
    return Limit(median=FIRST_PAINT[page][link.name] * 1.1)


@pytest.fixture(scope="module")
def report(request: pytest.FixtureRequest, browser_type) -> Iterator[SpeedReport]:
    report = SpeedReport()
    yield report
    with request.config.pluginmanager.getplugin("capturemanager").global_and_fixture_disabled():
        print(f"\n\n{report.table()}\n")
    if named := os.environ.get("SPEED_REPORT"):
        browser = f"Chromium {browser_type.version}"
        Path(named).write_text(report.as_json(browser=browser), encoding="utf-8", newline="\n")


@pytest.fixture(scope="module")
def prompt_browser(_playwright, browser_type) -> Iterator[Any]:
    """Doesn't wait for the display, so a page's own time shows in less than whole frames."""
    browser = _playwright.chromium.launch(args=FRAMES_AT_ONCE)
    yield browser
    browser.close()


@pytest.fixture(params=[LOCAL, SLOW], ids=lambda link: link.name)
def link(request: pytest.FixtureRequest) -> Link:
    chosen: Link = request.param
    return chosen


@pytest.fixture
def app_options() -> dict[str, object]:
    return {"clients": FakeClients().factories()}


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    for n in range(LISTINGS):
        copy_listing(workspace_root, f"trail-tee-{n:03}")
    orders.use_folded_shirt_photos(workspace_root, scale=5)
    workspace = orders.seed_custom_orders(workspace_root, orders.print_sized(orders.BOARD))
    now = datetime.now(UTC)
    orders.delivered_regular_order(OrderStore(workspace), orders.REGULAR_ORDER, at=now)
    return workspace_root


@pytest.fixture
def warm_server(browser_type, calibrator_server: str) -> str:
    """The app once every page and order has been opened in another browser, so its reads are
    cached and its pictures drawn."""
    with timed_page(browser_type, calibrator_server) as visitor:
        for path, shown in PAGES.values():
            visitor.open(path, shown)
        for receipt in (*NEXT_ORDERS, orders.PROOF_SENT):
            visitor.open(f"/orders/{receipt}", pictures_shown(receipt))
    return calibrator_server


def _open_from_list(timed: TimedPage, receipt: int) -> dict[str, float]:
    row = timed.page.locator(".co-row", has_text=f"#{receipt}")
    times = timed.press(row.click, readable=order_shown(receipt), pictures=pictures_shown(receipt))
    timed.quiet()
    return times


def _back_to_list(timed: TimedPage) -> None:
    timed.page.locator("a[href='/orders']").first.click()
    timed.wait(ORDER_LIST)


def test_opening_the_next_order_from_the_list(
    browser_type, warm_server: str, link: Link, report: SpeedReport
) -> None:
    """Each order is new to its browser, which has opened another one before."""
    steps: list[dict[str, float]] = []
    shifts: list[float] = []
    while len(steps) < RUNS:
        with timed_page(browser_type, warm_server, link) as timed:
            timed.open("/orders", ORDER_LIST)
            _open_from_list(timed, orders.PROOF_SENT)
            for receipt in NEXT_ORDERS:
                _back_to_list(timed)
                steps.append(_open_from_list(timed, receipt))
                shifts.append(timed.layout_shift())
    readable, pictures = ([step[mark] for step in steps] for mark in ("readable", "pictures"))
    came = "Next order, pressed in the list"
    report.record(
        Row("S1", f"{came}: page readable", readable, link.name),
        Row("S2", f"{came}: its main pictures showing", pictures, link.name),
        Row("S10", f"{came}: layout shift", shifts, link.name, unit="shift", limit=STEADY),
    )


def test_picking_a_version(browser_type, warm_server: str, link: Link, report: SpeedReport) -> None:
    picks: list[float] = []
    with timed_page(browser_type, warm_server, link) as timed:
        timed.open(f"/orders/{orders.PICK}", pictures_shown(orders.PICK))

        def pick(name: str) -> float:
            version = timed.page.get_by_role("radio", name=name)
            took = timed.press(version.click, picked=version_picked(name))["picked"]
            timed.quiet()
            return took

        # The first pick moves the order on; the later ones only change the version.
        for name in ("Candidate B", "Candidate A"):
            pick(name)
        while len(picks) < RUNS:
            picks += [pick("Candidate B"), pick("Candidate A")]
    report.record(Row("S3", "Pick a version, ring changed", picks, link.name))


def test_a_new_versions_mockup(
    browser_type, warm_server: str, workspace_root: Path, report: SpeedReport
) -> None:
    """Each run is a design the server has never seen, on a template it has drawn before."""
    workspace = Workspace.discover(root_override=workspace_root)
    versions = workspace.order_dir(orders.PICK) / "versions"
    first: list[float] = []
    second: list[float] = []
    with timed_page(browser_type, warm_server) as timed:
        timed.open(f"/orders/{orders.PICK}", pictures_shown(orders.PICK))
        mockup = timed.page.locator("img[src*='mockup-preview']").get_attribute("src")
        assert "v1.png" in mockup
        for n in range(RUNS):
            with Image.open(versions / "v1.png") as design:
                design.paste((40 + n, 90, 160, 255), (0, 0, 80, 80))
                design.save(versions / f"new{n}.png")
            address = mockup.replace("v1.png", f"new{n}.png")
            first.append(timed.request(address))
            second.append(timed.request(address))
    report.record(
        Row("S4", "A new version's mockup, first request", first),
        Row("S4", "The same mockup, second request", second),
    )


def _reload_fresh(browser: Any, server: str, link: Link, page: str) -> tuple[float, float]:
    """A new page's quickest first paint and its largest layout shift, over ``RELOADS`` reloads."""
    path, shown = PAGES[page]
    with timed_page(browser, server, link) as timed:
        timed.open(path, shown)
        # Chromium keeps the compiled code of a script only once it has run it twice.
        for _ in range(2):
            timed.reload(shown)
        reloads = [(timed.reload(shown), timed.layout_shift()) for _ in range(RELOADS)]
    return min(paint for paint, _ in reloads), max(shift for _, shift in reloads)


def test_reloading_a_page(
    prompt_browser, warm_server: str, link: Link, report: SpeedReport
) -> None:
    """Each run is a fresh page's quickest reload: what else the computer does only adds time. The
    pages take turns, so a slow minute falls on a few runs of each."""
    rounds = [
        {page: _reload_fresh(prompt_browser, warm_server, link, page) for page in PAGES}
        for _ in range(FRESH_PAGES[link.name])
    ]
    paints = {page: [turn[page][0] for turn in rounds] for page in PAGES}
    shifts = [turn["an order"][1] for turn in rounds]
    rows = [
        Row(
            "S8",
            f"Reload {page}: first paint",
            runs,
            link.name,
            limit=_first_paint_limit(page, link),
        )
        for page, runs in paints.items()
    ]
    moved = "Reload an order: layout shift"
    # Together at the end, so one page over its limit doesn't leave the others unmeasured.
    report.record(*rows, Row("S10", moved, shifts, link.name, unit="shift", limit=STEADY))


def test_the_code_every_page_loads(calibrator_server: str, report: SpeedReport) -> None:
    page = httpx.get(calibrator_server).text
    for kind, suffix in (("JavaScript", "js"), ("CSS", "css")):
        files = re.findall(rf'(?:src|href)="(/assets/[^"]+\.{suffix})"', page)
        decoded = sum(len(httpx.get(f"{calibrator_server}{file}").content) for file in files)
        report.record(Row("S9", f"{kind} every page loads", [decoded / 1000], unit="KB"))
