"""Serves the calibrator the way `etsy-listings ui` does -- FastAPI hosting the
built SPA plus /api -- so the browser tests exercise the production shape, not
a Vite dev server that only exists on a developer's machine.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.layers.fonts import using_font_client
from etsy_listings.core.layers.renderer import using_renderer
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import FRONTEND_DIST, create_app

from tests.support.google_fonts import PACIFICO, FakeGoogleFonts, metadata_family
from tests.support.mobile import PHONE_CONTEXT, PHONE_LANDSCAPE_CONTEXT
from tests.support.server import serve


class _SingleProcessChromium:
    """Chromium in one process, for a sandbox that forbids its helpers.

    A sandbox that forbids Chromium's zygote and GPU helper processes (the
    macOS seatbelt agents run under) kills the normal launch with "Target
    page, context or browser has been closed". ``--single-process`` survives
    it, but in that mode a browser does not survive its contexts closing, so
    every ``new_context`` gets a browser of its own. Chromium does not support the
    mode, which is why it is only the fallback: CI, where the plain launch
    works, never builds one of these.
    """

    def __init__(self, chromium) -> None:
        self._chromium = chromium
        self._browser = chromium.launch(args=["--single-process"])

    def new_context(self, **kwargs):
        # A fresh browser per context: one that has closed a context before is
        # not reliably able to open another in this mode.
        self.close()
        self._browser = self._chromium.launch(args=["--single-process"])
        return self._browser.new_context(**kwargs)

    def close(self) -> None:
        if self._browser.is_connected():
            self._browser.close()


def _launch(chromium):
    try:
        return chromium.launch()
    except Exception:  # noqa: BLE001 -- launch failure falls back to single-process chromium  # pragma: no cover
        return _SingleProcessChromium(chromium)


@pytest.fixture(scope="session")
def _playwright(prerequisite_missing):
    """The one Playwright every browser of the session launches from."""
    try:
        from playwright import sync_api as playwright
    except ImportError:
        prerequisite_missing("playwright not installed; run `uv sync`")
    with playwright.sync_playwright() as p:
        yield p


@pytest.fixture(scope="session")
def browser_type(_playwright, prerequisite_missing):
    try:
        browser = _launch(_playwright.chromium)
    except Exception as exc:  # noqa: BLE001 -- missing chromium skips the browser layer  # pragma: no cover
        prerequisite_missing(f"no chromium available (`uv run playwright install chromium`): {exc}")
    yield browser
    browser.close()


@pytest.fixture(scope="session")
def webkit_browser(_playwright, prerequisite_missing):
    """WebKit, Safari's engine, for what an iPhone draws differently from Chromium."""
    try:
        browser = _playwright.webkit.launch()
    except Exception as exc:  # noqa: BLE001 -- missing webkit skips its tests  # pragma: no cover
        prerequisite_missing(f"no webkit available (`uv run playwright install webkit`): {exc}")
    yield browser
    browser.close()


@pytest.fixture
def expect(browser_type):
    """Playwright's ``expect``, imported only once ``browser_type`` has found playwright."""
    from playwright.sync_api import expect as playwright_expect

    return playwright_expect


@pytest.fixture
def app_options() -> dict[str, Any]:
    """``create_app``'s keyword arguments. A module overrides this fixture to
    serve the app with doubles -- fake AI providers, the in-memory market."""
    return {}


@pytest.fixture
def calibrator_server(
    workspace_root: Path, prerequisite_missing, app_options: dict[str, Any]
) -> Iterator[str]:
    """Runs the real app against a throwaway copy of the fixture workspace and
    yields its base URL. Any template.yaml the browser saves lands in that copy,
    so a test can assert on the file the UI actually wrote."""
    if not FRONTEND_DIST.is_dir():
        prerequisite_missing(
            "src/ui/dist is absent -- run `npm run build` in src/ui to exercise the browser tests"
        )

    workspace = Workspace.discover(root_override=workspace_root)
    with serve(create_app(workspace, **app_options), name="calibrator server") as url:
        yield url


EDITOR_FONTS = ["Montserrat", "Caveat", "Pacifico", "Anton", "Permanent Marker", "Playfair Display"]


@pytest.fixture
def editor_fonts(no_font_downloads) -> Iterator[None]:
    """The layer editor's starting fonts, each drawn with Pacifico."""
    weights = ["400", "700"]
    fake = FakeGoogleFonts(
        files={(f, int(w)): PACIFICO.read_bytes() for f in EDITOR_FONTS for w in weights},
        metadata=[metadata_family(f, i, weights) for i, f in enumerate(EDITOR_FONTS)],
    )
    with fake.client() as client, using_font_client(client):
        yield


@pytest.fixture
def real_layers(layer_renderer) -> Iterator[None]:
    """The server draws layers with the Node renderer, not the fake."""
    with using_renderer(layer_renderer):
        yield


DEFAULT_TIMEOUT_MS = 60_000
"""Headroom over Playwright's 30s default, because every wait in this layer
sits behind the *real* render pipeline running in-process -- and under
`pytest --cov`, which is how `poe check` runs it, that is meaningfully
slower than a normal browser interaction.

It buys margin; it is not a fix for anything. A wait here that actually
exhausts 60s is reporting a bug, not a slow machine -- the last one to do so
was a stale closure in the upload form that meant the request was never sent
at all."""


@pytest.fixture
def page(browser_type, calibrator_server: str):
    context = browser_type.new_context(viewport={"width": 1280, "height": 900})
    context.set_default_timeout(DEFAULT_TIMEOUT_MS)
    context.set_default_navigation_timeout(DEFAULT_TIMEOUT_MS)
    page = context.new_page()
    # Phase 5 mounts the calibrator at /templates under the new app shell,
    # unchanged -- the bare origin now serves the Dashboard stub instead.
    page.goto(f"{calibrator_server}/templates")
    yield page
    context.close()


def _phone_page(browser_type, url: str, device: dict):
    context = browser_type.new_context(**device)
    context.set_default_timeout(DEFAULT_TIMEOUT_MS)
    context.set_default_navigation_timeout(DEFAULT_TIMEOUT_MS)
    page = context.new_page()
    page.goto(url)
    yield page
    context.close()


@pytest.fixture
def phone_page(browser_type, calibrator_server: str):
    """``page`` on a phone: touch input, the mobile viewport, at the Dashboard.
    Swipe on it with ``tests.support.mobile.swipe``."""
    yield from _phone_page(browser_type, calibrator_server, PHONE_CONTEXT)


@pytest.fixture
def webkit_phone_page(webkit_browser, calibrator_server: str):
    """``phone_page`` in WebKit. It has no touch drag, so drag with the mouse."""
    yield from _phone_page(webkit_browser, calibrator_server, PHONE_CONTEXT)


@pytest.fixture
def phone_landscape_page(browser_type, calibrator_server: str):
    """``phone_page`` with the phone held sideways."""
    yield from _phone_page(browser_type, calibrator_server, PHONE_LANDSCAPE_CONTEXT)
