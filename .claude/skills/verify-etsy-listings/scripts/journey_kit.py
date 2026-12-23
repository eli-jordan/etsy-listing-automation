"""What a journey file's ``run(j)`` gets: the run's page, evidence helpers, phone pages, and
read-only views of the files the app writes. ``verify.py journey FILE`` runs it."""

from __future__ import annotations

import json
import sqlite3
import sys
import traceback
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

import yaml
from playwright.sync_api import BrowserContext, Page, Route
from runs import REPO, RunState

import browser

if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from tests.support.mobile import PHONE_CONTEXT, PHONE_LANDSCAPE_CONTEXT, swipe

ETSY = ("etsy.com", "etsystatic.com")
EXTENSION_ID = "gldimlijihppolajjcnaokplbapnimfj"
"""The Listings extension's id, pinned by the key in its manifest."""
ETSY_FIXTURES = REPO / "src" / "browser-extension" / "chrome" / "src" / "etsy" / "fixtures"
BLOCKED_PAGE = "<title>Etsy (blocked)</title><p>verify-etsy-listings answered this, not Etsy.</p>"


class JourneyFailedError(AssertionError):
    """A check failed: the journey stops and reports it."""


class Journey:
    def __init__(self, state: RunState, page: Page, name: str) -> None:
        self.state = state
        self.page = page
        self.name = name
        self.workspace = Path(state.workspace)
        self.evidence = Path(state.evidence) / name
        self.evidence.mkdir(parents=True, exist_ok=True)
        self.etsy_requests: list[str] = []
        self.swipe = swipe
        self.block_etsy(page.context)

    def url(self, path: str) -> str:
        return browser.app_url(self.state, path)

    def goto(self, path: str, page: Page | None = None) -> None:
        (page or self.page).goto(self.url(path))
        self.note(f"goto {path}")

    def note(self, text: str) -> None:
        line = f"{datetime.now():%H:%M:%S} {text}"  # noqa: DTZ005 -- a local clock time in the log
        with (self.evidence / "journey.log").open("a", encoding="utf-8") as log:
            log.write(line + "\n")
        sys.stdout.write(line + "\n")

    def check(self, condition: object, message: str) -> None:
        if not condition:
            raise JourneyFailedError(message)
        self.note(f"ok: {message}")

    def shot(self, name: str, page: Page | None = None, *, full: bool = False) -> Path:
        path = self.evidence / f"{name}.png"
        browser.screenshot(page or self.page, path, full=full)
        self.note(f"screenshot {path.name}")
        return path

    def snap(self, name: str, page: Page | None = None) -> Path:
        path = self.evidence / f"{name}.aria.yml"
        browser.aria_snapshot(page or self.page, path)
        self.note(f"aria snapshot {path.name}")
        return path

    def order(self, receipt: int) -> dict[str, Any]:
        """The order's custom part (``status``, ``versions``, ``current_version``, ``mockup``,
        ``blocked_reason`` ...) as the app last stored it in ``.state/state.db``."""
        rows = self._state_rows("SELECT payload_json FROM orders WHERE receipt = ?", receipt)
        if not rows:
            raise KeyError(f"no order {receipt} in .state/state.db")
        custom = json.loads(rows[0])["custom"]
        if custom is None:
            raise KeyError(f"order {receipt} has no custom part")
        return dict(custom)

    def conversation(self, receipt: int) -> list[dict[str, Any]]:
        """The receipt's stored conversation entries (messages, readings), oldest first."""
        rows = self._state_rows(
            "SELECT payload_json FROM conversations WHERE receipt = ? ORDER BY seq", receipt
        )
        return [json.loads(row) for row in rows]

    def outbox(self, receipt: int) -> dict[str, Any] | None:
        """The message the seller approved for this order (``state``, ``kind``, ``text``,
        ``attempts``, ``error`` ...) until it is read back from the conversation, else None."""
        rows = self._state_rows("SELECT payload_json FROM kv_state WHERE key = ?", "outbox")
        outgoing = json.loads(rows[0]).get("outgoing", []) if rows else []
        return next((dict(o) for o in outgoing if o.get("receipt") == receipt), None)

    def _state_rows(self, sql: str, param: int | str) -> list[str]:
        """One column of ``.state/state.db``, opened read-only so a journey never writes it."""
        db = self.workspace / ".state" / "state.db"
        if not db.exists():
            raise OSError(f"{db} does not exist yet")
        conn = sqlite3.connect(f"{db.as_uri()}?mode=ro", uri=True, timeout=5)
        try:
            return [str(row[0]) for row in conn.execute(sql, (param,))]
        finally:
            conn.close()

    def listing(self, name: str) -> dict[str, Any]:
        text = (self.workspace / "listings" / name / "listing.yaml").read_text(encoding="utf-8")
        return yaml.safe_load(text)

    def wait_until(
        self, condition: Callable[[], object], message: str, seconds: float = 60
    ) -> None:
        for _ in range(int(seconds * 4)):
            try:
                if condition():
                    self.note(f"ok: {message}")
                    return
            except (OSError, ValueError, KeyError, sqlite3.Error):
                pass  # a file mid-replace on Windows; read it again
            self.page.wait_for_timeout(250)
        raise JourneyFailedError(f"timed out: {message}")

    def block_etsy(self, context: BrowserContext) -> None:
        """Every etsy.com request is answered here, never sent: a page gets a local placeholder
        (so its URL stays readable), anything else is aborted."""

        def refuse(route: Route) -> None:
            self.etsy_requests.append(route.request.url)
            self.note(f"blocked Etsy request {route.request.url}")
            if route.request.resource_type == "document":
                route.fulfill(status=200, content_type="text/html", body=BLOCKED_PAGE)
            else:
                route.abort()

        for host in ETSY:
            context.route(f"**://*.{host}/**", refuse)
            context.route(f"**://{host}/**", refuse)

    def etsy_fixture(self, context: BrowserContext, url: str, fixture: Path) -> None:
        """Answer one etsy.com page with a synthetic fixture file (a route registered later
        wins over :meth:`block_etsy`'s), so a content script runs without real Etsy."""
        body = fixture.read_bytes()

        def answer(route: Route) -> None:
            self.note(f"answered {route.request.url} with {fixture.name}")
            route.fulfill(status=200, content_type="text/html", body=body)

        context.route(url, answer)

    @contextmanager
    def phone(self, *, landscape: bool = False) -> Iterator[Page]:
        """A page in a phone context (touch, 390x844, or sideways)."""
        device = PHONE_LANDSCAPE_CONTEXT if landscape else PHONE_CONTEXT
        context = self.page.context.browser.new_context(**device)  # type: ignore[union-attr]  # -- a CDP-connected page always has a browser
        context.set_default_timeout(browser.TIMEOUT_MS)
        self.block_etsy(context)
        try:
            yield context.new_page()
        finally:
            context.close()


def run_journey(state: RunState, run: Callable[[Journey], None], *, name: str) -> int:
    with browser.connect(state) as (_p, _browser, page):
        journey = Journey(state, page, name)
        journey.note(f"journey {name} on {state.url} (run {state.run})")
        try:
            run(journey)
        except Exception as failure:  # noqa: BLE001 -- any failure is reported with evidence
            journey.note(f"FAILED: {failure}")
            (journey.evidence / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
            journey.shot("failure")
            return 1
        journey.note(f"journey {name} passed; evidence in {journey.evidence}")
        return 0
