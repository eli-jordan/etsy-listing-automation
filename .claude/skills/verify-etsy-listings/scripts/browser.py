"""The run's Chromium: started once with a DevTools port, then driven by short Playwright
connections, so every step command acts on the same page.

Chromium resolves every etsy.com and etsystatic.com host to nothing, so no step can reach
real Etsy whatever a page or the extension asks for.
"""

from __future__ import annotations

import os
import subprocess
import sys
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import processes
from playwright.sync_api import Browser, Locator, Page, Playwright, sync_playwright
from runs import RefusedError, RunState

TIMEOUT_MS = 60_000
NO_ETSY = "MAP *.etsy.com ~NOTFOUND, MAP etsy.com ~NOTFOUND, MAP *.etsystatic.com ~NOTFOUND"
DESKTOP = {"width": 1280, "height": 900}


def start(state: RunState, *, extension: Path | None) -> None:
    profile = Path(state.folder) / "chrome"
    profile.mkdir(exist_ok=True)
    args = [
        _executable(),
        "--headless=new",
        "--remote-debugging-port=0",
        f"--user-data-dir={profile}",
        "--no-first-run",
        "--no-default-browser-check",
        f"--window-size={DESKTOP['width']},{DESKTOP['height']}",
        f"--host-resolver-rules={NO_ETSY}",
        # A page left for another keeps its order event stream open in the back/forward
        # cache; six of those fill Chromium's connections to the app, and every later
        # request, screenshot and navigation waits forever.
        "--disable-features=BackForwardCache",
        # On a Mac whose display is asleep, frames paced by the display stop a minute or two
        # into a run, for every page; each click and screenshot then waits for a frame that
        # never comes. Unpaced frames keep drawing. The rest match Playwright's own launch.
        "--disable-gpu-vsync",
        "--disable-frame-rate-limit",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
    ]
    if extension is not None:
        args += [f"--disable-extensions-except={extension}", f"--load-extension={extension}"]
    with (Path(state.folder) / "chrome.log").open("ab") as log:
        pid = processes.spawn_detached(
            [*args, "about:blank"], env=dict(os.environ), log=log, cwd=profile
        )
    state.browser_pid = pid
    state.save()
    state.cdp_url = _devtools_url(profile / "DevToolsActivePort", pid)
    state.save()


def _executable() -> str:
    """Asked in a child process: a driver stopped this soon logs asyncio noise at exit."""
    ask = (
        "from playwright.sync_api import sync_playwright as s\n"
        "with s() as p:\n"
        "    print(p.chromium.executable_path)"
    )
    done = subprocess.run([sys.executable, "-c", ask], capture_output=True, text=True, check=True)
    return done.stdout.strip()


def _devtools_url(port_file: Path, pid: int) -> str:
    for _ in range(300):
        if not processes.alive(pid):
            raise RefusedError("Chromium exited at start; see chrome.log in the run folder")
        port = _first_line(port_file)
        if port:
            return f"http://127.0.0.1:{port}"
        time.sleep(0.1)
    raise RefusedError("Chromium did not open its DevTools port in 30s")


def _first_line(path: Path) -> str:
    """Chromium holds the file open while it writes it, which Windows refuses to share."""
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return ""
    return lines[0].strip() if lines else ""


@contextmanager
def connect(state: RunState) -> Iterator[tuple[Playwright, Browser, Page]]:
    """The run's browser and its app page (made on first use)."""
    if not state.cdp_url:
        raise RefusedError("this run has no browser; relaunch it")
    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(state.cdp_url)
        context = browser.contexts[0]
        context.set_default_timeout(TIMEOUT_MS)
        pages = [pg for pg in context.pages if pg.url.startswith(("http", "about:blank"))]
        page = pages[0] if pages else context.new_page()
        page.set_viewport_size(DESKTOP)
        yield p, browser, page


def app_url(state: RunState, path: str) -> str:
    if path.startswith("http"):
        if not path.startswith(state.url):
            raise RefusedError(f"{path} is not this run's app ({state.url})")
        return path
    return state.url + (path if path.startswith("/") else f"/{path}")


@dataclass(frozen=True)
class Target:
    """An element by ARIA role and accessible name, label or text, optionally inside a
    ``(role, name)`` container such as ``("dialog", "Design editor")``."""

    role: str | None = None
    name: str | None = None
    label: str | None = None
    text: str | None = None
    within: tuple[str, str] | None = None
    exact: bool = False
    css: str | None = None

    def locate(self, page: Page) -> Locator:
        scope: Any = page
        if self.within is not None:
            scope = page.get_by_role(self.within[0], name=self.within[1])  # type: ignore[arg-type]  # -- an ARIA role string
        if self.css is not None:
            return scope.locator(self.css, has_text=self.text)
        if self.role is not None:
            return scope.get_by_role(self.role, name=self.name, exact=self.exact)
        if self.label is not None:
            return scope.get_by_label(self.label, exact=self.exact)
        if self.text is not None:
            return scope.get_by_text(self.text, exact=self.exact)
        raise RefusedError("name the element with --role (and --name), --label, --text or --css")


def aria_snapshot(page: Page, path: Path) -> None:
    path.write_bytes(page.locator("body").aria_snapshot().encode())


def screenshot(page: Page, path: Path, *, full: bool = False) -> None:
    page.wait_for_function("[...document.images].every((image) => image.complete)")
    page.screenshot(path=str(path), full_page=full)
