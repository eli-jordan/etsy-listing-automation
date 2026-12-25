"""How long the built app takes, in a real browser on a local and on a slow link.

Opt-in (``speed``), for one machine with nothing else running: build the SPA, then
``env -u ETSY_LISTINGS_ROOT uv run pytest -m speed``. It prints a table and fails when a row is
over its limit; ``SPEED_REPORT=<file>`` also writes every run as JSON. Compare times only with
those of the same machine.
"""

from __future__ import annotations

import json
import os
import re
import shutil
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
from typing import Any

import httpx
import pytest

from etsy_listings.core.orders import OrderStore
from etsy_listings.core.orders.runs import save_run
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.conftest import FIXTURE_WORKSPACE
from tests.support import orders
from tests.support.batch_review import PHOTOS, seed_full_batch, seed_review_batch
from tests.support.builders import FIXTURE_LISTING, copy_listing, sell_many_colours
from tests.support.clients import FakeClients
from tests.support.marigold import wait_until
from tests.support.mobile import PHONE_CONTEXT
from tests.support.page_timer import (
    FRAMES_AT_ONCE,
    LOCAL,
    SLOW,
    SMALL_FILE,
    Link,
    TimedPage,
    timed_page,
    timed_runs,
)
from tests.support.server import serve
from tests.support.speed import Limit, Row, SpeedReport
from tests.support.t3 import key_design

pytestmark = pytest.mark.speed

RUNS = 10
FRESH_PAGES = {LOCAL.name: 8, SLOW.name: 3}
RELOADS = 4
OPEN_FOR_MS = 3_000
LISTINGS = 500

DESIGNED = (orders.PRINTIFY, orders.REVISION, orders.PICK)
"""Orders that show a design and its mockup."""
PHOTO_ONLY = (orders.NEEDS_PHOTO, orders.BLOCKED)
"""Orders with the buyer's photo and no design yet."""
NEXT_ORDERS = (*DESIGNED, *PHOTO_ONLY)
"""Orders that need the seller and have a picture, in the strip's order; a delivered regular
order is the sixth."""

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
    return (
        "document.querySelector('[aria-label=Versions] [role=radio][aria-checked=true]')"
        f"?.getAttribute('aria-label') === '{name}'"
        " && [...document.querySelectorAll('[aria-label=\"Next step\"] button')]"
        f".some(button => button.innerText.includes('Review {name}'))"
    )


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


SMOOTH = Limit(slowest=50)
"""The longest a page may be busy while it scrolls or opens something, in every run, in ms."""

CODE_KB = 1279.1
"""The JavaScript every page loaded in the feature's speed record."""

CODE_BEFORE_REVIEW_KB = 1078.5
"""The same before a batch had a review, whose own code only its page loads."""

HIGHLIGHTED_FOR_MS = 300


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


Step = tuple[int, dict[str, float]]
"""The order stepped to, and what the step took."""


def _step(timed: TimedPage, act: Callable[[], object], receipt: int) -> Step:
    times = timed.press(act, readable=order_shown(receipt), pictures=pictures_shown(receipt))
    timed.quiet()
    return receipt, times | {"shift": timed.layout_shift()}


def _step_rows(
    came: str, steps: list[Step], link: Link, readable: Limit = Limit(), pictures: Limit = Limit()
) -> list[Row]:
    def took(mark: str, of: tuple[int, ...] = NEXT_ORDERS) -> list[float]:
        return [times[mark] for receipt, times in steps if receipt in of]

    shown = took("pictures", DESIGNED), took("pictures", PHOTO_ONLY)
    return [
        Row("S1", f"{came}: page readable", took("readable"), link.name, limit=readable),
        Row("S2", f"{came}: its design and mockup showing", shown[0], link.name, limit=pictures),
        Row("S2", f"{came}: its photo showing", shown[1], link.name, limit=pictures),
        Row("S10", f"{came}: layout shift", took("shift"), link.name, unit="shift", limit=STEADY),
    ]


def _open_from_list(timed: TimedPage, receipt: int) -> Step:
    row = timed.page.locator(".co-row", has_text=f"#{receipt}")
    return _step(timed, row.click, receipt)


def _back_to_list(timed: TimedPage) -> None:
    timed.page.locator("a[href='/orders']").first.click()
    timed.wait(ORDER_LIST)


def test_opening_the_next_order_from_the_list(
    browser_type, warm_server: str, link: Link, report: SpeedReport
) -> None:
    """No order has been opened in its browser before, though the one opened before it may have
    read it ahead."""

    def measure(timed: TimedPage) -> Iterator[Step]:
        timed.open("/orders", ORDER_LIST)
        _open_from_list(timed, orders.PROOF_SENT)
        for receipt in NEXT_ORDERS:
            _back_to_list(timed)
            yield _open_from_list(timed, receipt)

    steps: list[Step] = []
    while len(steps) < RUNS:
        steps += timed_runs(browser_type, warm_server, link, measure)
    report.record(*_step_rows("Next order, pressed in the list", steps, link))


def test_stepping_from_the_strip(
    browser_type, warm_server: str, link: Link, report: SpeedReport
) -> None:
    """Each order is new to its browser, and each step waits until the page has been open for the
    three seconds that the order after it is given to load."""

    def measure(timed: TimedPage) -> Iterator[Step]:
        timed.open(f"/orders/{orders.PROOF_SENT}", pictures_shown(orders.PROOF_SENT))
        following = timed.page.get_by_role("link", name="Next: ")
        following.hover()
        for receipt in NEXT_ORDERS:
            timed.page.wait_for_timeout(OPEN_FOR_MS)
            yield _step(timed, following.click, receipt)

    steps: list[Step] = []
    while len(steps) < 2 * RUNS:
        steps += timed_runs(browser_type, warm_server, link, measure)
    report.record(
        *_step_rows(
            "Next order, pressed in the strip",
            steps,
            link,
            readable=Limit(median=50, slowest=100),
            pictures=Limit(slowest=100),
        )
    )


def test_opening_the_strips_panel(browser_type, warm_server: str, report: SpeedReport) -> None:
    tasks: list[float] = []
    with timed_page(browser_type, warm_server) as timed:
        timed.open(f"/orders/{orders.PICK}", pictures_shown(orders.PICK))
        strip = timed.page.get_by_role("navigation", name="Orders that need you")
        while len(tasks) < RUNS:
            timed.page.mouse.move(0, 0)
            timed.quiet()
            tasks.append(timed.longest_task(strip.get_by_role("link", name="Next: ").hover))
            strip.get_by_role("list").wait_for()
    what = "The strip's panel opens: longest task, 0 when under 50 ms"
    report.record(Row("S11", what, tasks, limit=SMOOTH))


def test_picking_a_version(browser_type, warm_server: str, link: Link, report: SpeedReport) -> None:
    def measure(timed: TimedPage) -> Iterator[float]:
        timed.open(f"/orders/{orders.PICK}", pictures_shown(orders.PICK))

        def pick(name: str) -> float:
            version = timed.page.get_by_role("radio", name=name)
            took = timed.press(version.click, picked=version_picked(name))["picked"]
            timed.quiet()
            return took

        # The first pick moves the order on; the later ones only change the version.
        for name in ("Candidate B", "Candidate A"):
            pick(name)
        for _ in range(RUNS // 2):
            yield pick("Candidate B")
            yield pick("Candidate A")

    picks = timed_runs(browser_type, warm_server, link, measure)
    limit = Limit(median=50, slowest=100)
    report.record(
        Row("S3", "Pick a version, ring and button changed", picks, link.name, limit=limit)
    )


def _drawn_mockups(workspace: Workspace) -> int:
    previews = workspace.cache("scene-previews").glob("*.webp")
    return sum(not path.name.endswith(".tile.webp") for path in previews)


def _save_drawn_version(server: str, workspace: Workspace, run: str, n: int) -> str:
    """Saves a design no run has made, as the design agent does, and waits for its mockup."""
    drawn = _drawn_mockups(workspace)
    saved = httpx.post(
        f"{server}/api/design-runs/{run}/versions",
        files={"image": ("design.png", key_design(art=f"#{40 + n:02x}5aa0"), "image/png")},
        data={"model": "nano-banana-2.1", "verdict": "Likeness ok"},
        timeout=60,
    )
    assert saved.status_code == 201, saved.text
    wait_until(lambda: _drawn_mockups(workspace) > drawn, "the version's mockup", timeout=30)
    version: str = saved.json()["id"]
    return version


def test_a_new_versions_mockup(
    browser_type, warm_server: str, workspace_root: Path, report: SpeedReport
) -> None:
    """Each run is a new version, opened for the first time once the app has drawn it."""
    workspace = Workspace.discover(root_override=workspace_root)
    now = datetime.now(UTC)
    run = orders.order_run(workspace, orders.PICK, job="edit", at=now, state="running")
    caps = run.caps.model_copy(update={"max_versions": None})
    save_run(workspace, run.model_copy(update={"caps": caps}))
    first: list[float] = []
    second: list[float] = []
    with timed_page(browser_type, warm_server) as timed:
        timed.open(f"/orders/{orders.PICK}", pictures_shown(orders.PICK))
        mockup = timed.page.locator("img[src*='mockup-preview']").first.get_attribute("src")
        assert "v1.png" in mockup
        # Left open, the order would ask for each version as it is saved and draw it too.
        timed.page.goto(f"{warm_server}{SMALL_FILE}")
        for n in range(RUNS):
            version = _save_drawn_version(warm_server, workspace, run.id, n)
            address = mockup.replace("v1.png", f"{version}.png")
            first.append(timed.request(address))
            second.append(timed.request(address))
    report.record(
        Row("S4", "A new version's mockup, first request", first, limit=Limit(median=100)),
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


JUMP_READY = "document.activeElement?.getAttribute('role') === 'combobox'"
JUMP_RESULTS = "document.querySelector('[role=listbox]')?.textContent"
JUMP_LOADED = "performance.getEntriesByType('resource').some((e) => e.name.includes('/JumpBox-'))"


def listing_shown(name: str) -> str:
    return (
        f"document.querySelector('.page-head--editor')?.textContent.includes('{name}')"
        " && document.querySelector('.tabs .line-tab')"
    )


def _open_jump(timed: TimedPage) -> float:
    shortcut = partial(timed.page.keyboard.press, "ControlOrMeta+k")
    took = timed.press(shortcut, ready=JUMP_READY)["ready"]
    timed.quiet()
    return took


def test_opening_the_search_box(
    browser_type, warm_server: str, link: Link, report: SpeedReport
) -> None:
    def measure(timed: TimedPage) -> Iterator[float]:
        timed.open(*PAGES["Dashboard"])
        timed.wait(JUMP_LOADED)
        for _ in range(2):
            took = _open_jump(timed)
            timed.page.keyboard.press("Escape")
            timed.quiet()
            yield took

    pages = [timed_runs(browser_type, warm_server, link, measure) for _ in range(RUNS)]
    first, again = ([page[n] for page in pages] for n in range(2))
    pressed = "Ctrl K, the box ready for typing"
    report.record(
        Row("S5", f"{pressed}: first", first, link.name, limit=Limit(median=150, slowest=300)),
        Row("S5", f"{pressed}: again", again, link.name, limit=Limit(median=50, slowest=100)),
    )


def test_typing_in_the_search_box(
    browser_type, warm_server: str, link: Link, report: SpeedReport
) -> None:
    def measure(timed: TimedPage) -> Iterator[float]:
        timed.open(*PAGES["Dashboard"])
        _open_jump(timed)
        # Every number is in other listings' names, and some in orders'.
        for key in ("1", "2", "Backspace", "3"):
            before = json.dumps(timed.page.evaluate(JUMP_RESULTS))
            press = partial(timed.page.keyboard.press, key)
            took = timed.press(press, changed=f"{JUMP_RESULTS} !== {before}")
            timed.quiet()
            yield took["changed"]

    letters: list[float] = []
    while len(letters) < 2 * RUNS:
        letters += timed_runs(browser_type, warm_server, link, measure)
    what = f"A letter typed, the results changed, {LISTINGS} listings"
    report.record(Row("S6", what, letters, link.name, limit=Limit(median=32)))


def test_opening_a_result(browser_type, warm_server: str, report: SpeedReport) -> None:
    """Each page is new to its browser, and each listing to the server."""
    names = (f"trail-tee-{n:03}" for n in range(LISTINGS))

    def opened(timed: TimedPage, query: str, readable: str) -> float:
        _open_jump(timed)
        timed.page.keyboard.type(query)
        timed.page.wait_for_timeout(HIGHLIGHTED_FOR_MS)
        enter = partial(timed.page.keyboard.press, "Enter")
        took = timed.press(enter, readable=readable)["readable"]
        timed.quiet()
        return took

    def measure(timed: TimedPage) -> Iterator[float]:
        timed.open(*PAGES["Dashboard"])
        for receipt in NEXT_ORDERS:
            yield opened(timed, str(receipt), order_shown(receipt))
            name = next(names)
            yield opened(timed, name, listing_shown(name))

    runs: list[float] = []
    while len(runs) < 2 * RUNS:
        runs += timed_runs(browser_type, warm_server, LOCAL, measure)
    enter = "Enter on a result highlighted for 300 ms, the page readable"
    limit = Limit(median=100)
    report.record(
        Row("S7", f"{enter}: an order", runs[::2], limit=limit),
        Row("S7", f"{enter}: a listing", runs[1::2], limit=limit),
    )


COLOUR_LIST_ENDED = """() => {
  const rows = document.querySelectorAll(".color-row");
  return rows[rows.length - 1].getBoundingClientRect().bottom <= innerHeight;
}"""


def test_scrolling_the_colour_list(
    browser_type, calibrator_server: str, workspace_root: Path, report: SpeedReport
) -> None:
    """With the wheel over the list, a notch at a time, from the top of the page."""
    sell_many_colours(workspace_root)
    tasks: list[float] = []
    with timed_page(browser_type, calibrator_server) as timed:
        page = timed.page

        def to_the_end() -> None:
            page.locator(".color-row").first.hover()
            for _ in range(60):
                page.mouse.wheel(0, 120)
                if page.evaluate(COLOUR_LIST_ENDED):
                    return
            raise AssertionError("the colour list never ended")

        timed.open(f"/listings/{FIXTURE_LISTING}", "timer.picturesShown()")
        for _ in range(RUNS):
            page.evaluate("scrollTo(0, 0)")
            timed.quiet()
            assert not page.evaluate(COLOUR_LIST_ENDED)
            tasks.append(timed.longest_task(to_the_end))
    report.record(
        Row("S11", "Scroll the colour list to its end: longest task", tasks, limit=SMOOTH)
    )


def test_reading_a_full_batch_to_review(browser_type, tmp_path: Path, report: SpeedReport) -> None:
    """25 listings of 20 images and a video, while the app draws their pictures: each read asks
    for them ahead."""
    root = tmp_path / "full-batch"
    shutil.copytree(FIXTURE_WORKSPACE, root)
    address = f"/api/batches/{seed_full_batch(root).id}/review"
    app = create_app(Workspace.discover(root_override=root), clients=FakeClients().factories())
    with (
        serve(app, name="full batch server") as url,
        timed_page(browser_type, url) as timed,
    ):
        timed.page.goto(f"{url}{SMALL_FILE}")
        first, *again = [timed.request(address) for _ in range(RUNS + 1)]
    what = "A batch of 25 listings with 20 images each"
    report.record(
        Row("R5", f"{what}: the first read after a start", [first]),
        Row("R5", f"{what}: later reads", again, limit=Limit(median=200)),
    )


@pytest.fixture
def photo_review(browser_type, tmp_path: Path) -> Iterator[tuple[str, list[str]]]:
    """The review's address and its rows, for ten listings of photos that the app has drawn."""
    root = tmp_path / "photo-batch"
    shutil.copytree(FIXTURE_WORKSPACE, root)
    batch = seed_review_batch(root, pictures=PHOTOS)
    rows = [row.id for row in batch.rows]
    app = create_app(Workspace.discover(root_override=root), clients=FakeClients().factories())
    with serve(app, name="photo batch server") as url:
        review = f"{url}/batches/{batch.id}/review"
        with timed_page(browser_type, url) as visitor:
            for at, row in enumerate(rows):
                visitor.open(f"/batches/{batch.id}/review/{row}", f"{review_words(at)}")
        yield review, rows


def review_words(at: int) -> str:
    """The listing in that place of the batch, with its first image, title and lead."""
    left = "document.querySelector('[role=group][aria-label=\"The image\"] img')"
    return (
        f"document.querySelector('main [role=status]')?.textContent.endsWith(', {at + 1} of 10')"
        f" && {left}?.complete && {left}.naturalWidth > 0"
        " && document.querySelector('main section h2').textContent"
        f" && {left}.decode().then(() => true)"
    )


def review_wall(at: int) -> str:
    """The same, with every image of its wall."""
    return (
        f"{review_words(at)} && [...document.querySelectorAll('main img')]"
        ".every((image) => image.complete && image.naturalWidth > 0)"
        " && [...document.querySelectorAll('main button[aria-label^=\"Look at\"]')]"
        ".every((tile) => tile.querySelector('img, canvas'))"
        " && Promise.all([...document.querySelectorAll('main img')].map((i) => i.decode()))"
    )


FIRST_WAITING, ASKS = 3, 9
"""The first three listings are approved, and the last one asks about its price."""


def undecided(review: str, rows: list[str]) -> None:
    """Takes back what the run before approved."""
    row = review.replace("/batches/", "/api/batches/").removesuffix("/review") + "/rows"
    for each in rows[FIRST_WAITING:ASKS]:
        httpx.put(f"{row}/{each}/reviewed", json={"reviewed": False}).raise_for_status()


@pytest.mark.parametrize("key", ["J", "Enter"])
def test_going_to_the_next_listing_of_a_review(
    browser_type, photo_review: tuple[str, list[str]], link: Link, key: str, report: SpeedReport
) -> None:
    """Each listing is new to its browser, and is gone to once the one before has been open for
    three seconds. Enter approves the one it leaves."""
    review, rows = photo_review
    server, _, path = review.partition("/batches/")
    start = 0 if key == "J" else FIRST_WAITING

    def measure(timed: TimedPage) -> Iterator[dict[str, float]]:
        undecided(review, rows)
        timed.open(f"/batches/{path}/{rows[start]}", review_words(start))
        for at in range(start + 1, len(rows)):
            timed.page.wait_for_timeout(OPEN_FOR_MS)
            before = timed.page.evaluate("timer.now()")
            press = partial(timed.page.keyboard.press, key)
            times = timed.press(press, words=review_words(at), wall=review_wall(at))
            timed.quiet()
            busy = timed.page.evaluate("from => timer.longestTask(from)", before)
            yield times | {"shift": timed.layout_shift(), "busy": busy}

    steps: list[dict[str, float]] = []
    while len(steps) < RUNS:
        steps += timed_runs(browser_type, server, link, measure)

    def took(mark: str) -> list[float]:
        return [step[mark] for step in steps]

    words = Limit(median=50, slowest=100) if link is LOCAL else Limit(median=100, slowest=200)
    came = f"Next listing, by {key}"
    first, task = "first image, title and lead", "longest task, 0 when under 50 ms"
    report.record(
        Row("R1", f"{came}: {first}", took("words"), link.name, limit=words),
        Row("R2", f"{came}: its wall", took("wall"), link.name, limit=Limit(150, 300)),
        Row("R6", f"{came}: layout shift", took("shift"), link.name, unit="shift", limit=STEADY),
        Row("R7", f"{came}: {task}", took("busy"), link.name, limit=SMOOTH),
    )


def decided(at: int, sign: str, count: str, button: str) -> str:
    """The listing in that place has the sign on the strip, and the count and the main button say
    so."""
    strip = "document.querySelectorAll('nav[aria-label=\"Listings in this batch\"] button')"
    return (
        f"{strip}[{at}].getAttribute('aria-label').endsWith(', {sign}')"
        f" && document.querySelector('main button[aria-expanded]').textContent.includes('{count}')"
        f" && document.querySelector('main footer .btn').textContent.startsWith('{button}')"
    )


def test_deciding_on_a_listing_of_a_review(
    browser_type, photo_review: tuple[str, list[str]], link: Link, report: SpeedReport
) -> None:
    """The flag comes off again before the listing is approved."""
    review, rows = photo_review
    server, _, path = review.partition("/batches/")

    def measure(timed: TimedPage) -> Iterator[dict[str, float]]:
        undecided(review, rows)
        timed.open(f"/batches/{path}/{rows[FIRST_WAITING]}", review_words(FIRST_WAITING))
        keys = timed.page.keyboard
        # The one that asks has no main button to go by.
        for at in range(FIRST_WAITING, ASKS - 1):
            timed.page.wait_for_timeout(OPEN_FOR_MS)
            flag = timed.press(
                partial(keys.press, "f"), flag=decided(at, "flagged", "1 flagged", "Next")
            )
            keys.press("f")
            timed.page.wait_for_timeout(OPEN_FOR_MS)
            ticked = decided(at, "approved", f"{at + 1} of 10", "Approve")
            yield flag | timed.press(partial(keys.press, "Enter"), approve=ticked)

    steps: list[dict[str, float]] = []
    while len(steps) < RUNS:
        steps += timed_runs(browser_type, server, link, measure)

    shown = "the button, the mark and the count"
    report.record(
        *(
            Row(
                "R3",
                f"{name}: {shown}",
                [step[mark] for step in steps],
                link.name,
                limit=Limit(median=50, slowest=100),
            )
            for name, mark in (("Approve", "approve"), ("Flag", "flag"))
        )
    )


def phone_words(at: int) -> str:
    """:func:`review_words` on a phone, where the title is over the images."""
    return review_words(at).replace("main section h2", "main [data-words] h2")


def phone_says(count: str, button: str) -> str:
    """The header's count, and the button at the foot."""
    return (
        f"document.querySelector('main header button').textContent.includes('{count}')"
        f" && /^({button})/.test(document.querySelector('main [data-main]').textContent)"
    )


def see_every_image(timed: TimedPage) -> None:
    """By the button at a phone's foot, and then back up to the first one."""
    button = timed.page.locator("main [data-main]")
    while not button.inner_text().startswith("Approve"):
        timed.page.wait_for_timeout(600)
        button.tap()
        timed.page.wait_for_timeout(600)
    timed.page.evaluate("document.querySelector('main [data-page]').scrollTo({ top: 0 })")
    timed.page.wait_for_timeout(600)


def test_deciding_and_going_on_with_a_thumb(
    browser_type, photo_review: tuple[str, list[str]], link: Link, report: SpeedReport
) -> None:
    """On a phone. Each listing is new to its browser, and its images are looked at while it is
    open. The flag comes off again before the listing is approved."""
    review, rows = photo_review
    server, _, path = review.partition("/batches/")

    def measure(timed: TimedPage) -> Iterator[dict[str, float]]:
        undecided(review, rows)
        timed.open(f"/batches/{path}/{rows[FIRST_WAITING]}", phone_words(FIRST_WAITING))
        flag = timed.page.get_by_role("group", name="The image").get_by_role("button", name="Flag")
        for at in range(FIRST_WAITING, ASKS):
            see_every_image(timed)
            flagged = timed.press(flag.tap, flag=phone_says("1 flagged", "Next"))
            # Sooner it is the second half of a double tap, which flags once.
            timed.page.wait_for_timeout(600)
            flag.tap()
            timed.page.wait_for_timeout(OPEN_FOR_MS)
            went = timed.press(
                timed.page.locator("main [data-main]").tap,
                words=phone_words(at + 1),
                approve=phone_says(f"{at + 1} of 10", "See all|Read the"),
            )
            timed.quiet()
            yield flagged | went

    steps: list[dict[str, float]] = []
    while len(steps) < RUNS:
        steps += timed_runs(browser_type, server, link, measure, device=PHONE_CONTEXT)

    def took(mark: str) -> list[float]:
        return [step[mark] for step in steps]

    prompt = Limit(median=50, slowest=100)
    words = prompt if link is LOCAL else Limit(median=100, slowest=200)
    first = "Next listing on a phone, by Approve: first image, title and lead"
    shown = "the button and the count"
    report.record(
        Row("R1", first, took("words"), link.name, limit=words),
        Row("R3", f"Approve on a phone: {shown}", took("approve"), link.name, limit=prompt),
        Row("R3", f"Flag on a phone: {shown}", took("flag"), link.name, limit=prompt),
    )


TILES = "main button[aria-label^='Look at']:not(:has(canvas)):not([aria-current])"
"""The wall's pictures, but for its clip and the one at the left."""


def at_the_left(name: str, *, large: bool) -> str:
    """The image of that name at the left, in any size or in the one that place asks for."""
    left = "document.querySelector('[role=group][aria-label=\"The image\"]')"
    picture = "img" if large else "img:last-of-type"
    return (
        f"{left}.querySelector('img').alt === {name!r}"
        f" && {left}.querySelector('{picture}').complete"
        f" && {left}.querySelector('{picture}').decode().then(() => true)"
    )


def test_pressing_an_image_on_the_wall(
    browser_type, photo_review: tuple[str, list[str]], link: Link, report: SpeedReport
) -> None:
    """One on each listing, a different one each time, once the listing has been open for three
    seconds. Until its large picture has come the one on the wall stands in for it."""
    review, rows = photo_review
    server, _, path = review.partition("/batches/")

    def measure(timed: TimedPage) -> Iterator[dict[str, float]]:
        timed.open(f"/batches/{path}/{rows[0]}", review_words(0))
        for at in range(len(rows)):
            timed.page.wait_for_function(review_wall(at))
            timed.page.wait_for_timeout(OPEN_FOR_MS)
            tile = timed.page.locator(TILES).nth(at)
            name = (tile.get_attribute("aria-label") or "").removeprefix("Look at ")
            yield timed.press(
                tile.click, any=at_the_left(name, large=False), large=at_the_left(name, large=True)
            )
            timed.page.keyboard.press("j")

    presses = timed_runs(browser_type, server, link, measure)
    shows = Limit(median=50) if link is LOCAL else Limit(median=100)
    pressed = "An image on the wall pressed"
    report.record(
        Row("R4", f"{pressed}: it shows", [p["any"] for p in presses], link.name, limit=shows),
        Row(
            "R4",
            f"{pressed}: its large picture",
            [p["large"] for p in presses],
            link.name,
            limit=shows,
        ),
    )


def test_the_code_every_page_loads(calibrator_server: str, report: SpeedReport) -> None:
    page = httpx.get(calibrator_server).text
    for kind, suffix in (("JavaScript", "js"), ("CSS", "css")):
        files = re.findall(rf'(?:src|href)="(/assets/[^"]+\.{suffix})"', page)
        decoded = sum(len(httpx.get(f"{calibrator_server}{file}").content) for file in files)
        limit = Limit(median=CODE_KB + 12) if suffix == "js" else Limit()
        report.record(
            Row("S9", f"{kind} every page loads", [decoded / 1000], unit="KB", limit=limit)
        )
        if suffix == "js":
            review = Limit(median=CODE_BEFORE_REVIEW_KB + 3)
            report.record(
                Row("R8", f"{kind} every page loads", [decoded / 1000], unit="KB", limit=review)
            )
