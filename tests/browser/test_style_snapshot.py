"""Every element's computed style on every route, for proving a stylesheet rewrite moves nothing.

Opt-in (``capture``): ``STYLE_SNAPSHOT_DIR=<dir> uv run pytest -m capture
tests/browser/test_style_snapshot.py`` writes one JSON file per screen state, and
``scripts/style_diff.py <before> <after>`` lists every element whose computed style,
or whose ``::before``/``::after``, differs. Elements are keyed by their position in the
DOM, not their classes, so a class rename that keeps the look reads as no change.
``STYLE_SNAPSHOT_ONLY=admin*,dashboard`` limits the run to the screens whose names match.
"""

from __future__ import annotations

import fnmatch
import itertools
import json
import os
import re
import shutil
import uuid
import zipfile
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, tzinfo
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
import yaml
from playwright.sync_api import BrowserContext, BrowserType, Page, Route
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError

from etsy_listings.core.ai.proposals import ProposalStore
from etsy_listings.core.application.ai.coordinator import AiCoordinator
from etsy_listings.core.application.batch_staging import stage_upload
from etsy_listings.core.application.batch_workflow import confirm_batch
from etsy_listings.core.batches import BatchRecords, BatchStore, StagingStore
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api import app as api_app
from etsy_listings.server.api import batches as api_batches

from tests.support import backup_responses as backups
from tests.support import orders
from tests.support.ai_runs import ChainProvider, seed_prompts, seeded_market
from tests.support.batches import LISTING_TEMPLATE, a_listing_template, png, uploads
from tests.support.browser import is_phone
from tests.support.builders import edit_listing, listing_file, write_sample
from tests.support.clients import FakeClients
from tests.support.deploy_runs import RUNS, run_answer
from tests.support.mobile import PHONE_CONTEXT, PHONE_LANDSCAPE_CONTEXT

pytestmark = pytest.mark.capture

REGULAR = "trail-mix"
NOW = datetime(2026, 12, 1, 9, 30, tzinfo=UTC)
SCRIPT = (Path(__file__).parent / "style_snapshot.js").read_text(encoding="utf-8")

Action = Callable[[Page], None]


@dataclass(frozen=True)
class Screen:
    """A route, and the states reached from it, each snapshotted after its action."""

    name: str
    path: str
    states: dict[str, Action] = field(default_factory=dict)
    init: str = ""
    """A script run before the page's own, in a page of its own."""
    ready: str = ""
    """A selector to wait for first, for a part that shows up after the screen goes quiet."""
    routes: dict[str, Callable[[Route], None]] = field(default_factory=dict)
    """API answers to fake, by URL glob, in a page of its own."""


# The Home Screen app, where the Dashboard offers notifications and Admin can turn them on.
HOME_SCREEN = "Object.defineProperty(navigator, 'standalone', { get: () => true });"
# A headless browser denies notifications outright; the app could still ask on an iPhone.
ASKABLE = "Object.defineProperty(Notification, 'permission', { get: () => 'default' });"


def _click(role: str, name: str, *, exact: bool = True) -> Action:
    return lambda page: page.get_by_role(role, name=name, exact=exact).first.click()


def _press(selector: str) -> Action:
    return lambda page: page.locator(selector).first.click()


def _hover(selector: str) -> Action:
    return lambda page: page.locator(selector).first.hover()


def _select(label: str, value: str) -> Action:
    return lambda page: page.get_by_label(label, exact=True).first.select_option(value)


def _rename(name: str) -> Action:
    def act(page: Page) -> None:
        field = page.locator("td input").last
        field.fill(name)
        field.press("Enter")

    return act


def _refuse_drop(page: Page) -> None:
    page.locator("input[type=file]").set_input_files(
        [{"name": "notes.txt", "mimeType": "text/plain", "buffer": b"not a design"}]
    )


def _zip(*entries: tuple[str, bytes]) -> bytes:
    buffer = BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in entries:
            archive.writestr(name, data)
    return buffer.getvalue()


def _answer(body: Callable[[datetime], backups.Json]) -> Callable[[Route], None]:
    return lambda route: route.fulfill(json=body(NOW))


def _with_backup_settings(route: Route) -> None:
    """The real settings, with a ``backup:`` block the page's Setup reads."""
    response = route.fetch()
    route.fulfill(response=response, json=response.json() | {"backup": backups.settings_block()})


def _backed_up(status: Callable[[datetime], backups.Json]) -> dict[str, Callable[[Route], None]]:
    return {
        "**/api/backup": _answer(status),
        "**/api/backup/history": _answer(backups.history),
        "**/api/backup/snapshots": _answer(backups.snapshots),
        "**/api/admin/settings": _with_backup_settings,
    }


# A preparation queued part-way through: the inspector's steps and the rail's queue.
# Queued, since a running job's clock ticks every second and the screen never settles.
PREPARING_JOB = {
    "config_revision": "r1",
    "elapsed": 42,
    "engine_version": None,
    "error": None,
    "id": "job-1",
    "kind": "prepare",
    "last_event_sequence": 3,
    "phase": "queued",
    "placements_completed": 1,
    "placements_total": 3,
    "queue_position": None,
    "step": "lighting",
    "template": "photo-set-01",
    "waiting_for_backup": False,
}


def _preparing(route: Route) -> None:
    """The template's real preparation, with ``PREPARING_JOB`` running on it."""
    response = route.fetch()
    template = route.request.url.split("/api/templates/")[1].split("/")[0]
    job = PREPARING_JOB | {"template": template}
    route.fulfill(response=response, json=response.json() | {"active_job": job})


PREPARING = {
    "**/api/templates/*/preparation": _preparing,
    "**/api/preparation/jobs": _answer(lambda now: [PREPARING_JOB]),
}

# The job's event stream stays open and silent. A stream that ends makes the page read
# again, and an unanswered one is a request the snapshot waits on forever.
QUIET_PREPARATION_STREAM = """
const fetchBefore = window.fetch;
window.fetch = (input, init) =>
  String(input).includes("/api/preparation/jobs/") && String(input).endsWith("/events")
    ? Promise.resolve(new Response(new ReadableStream(), {
        headers: { "content-type": "text/event-stream" },
      }))
    : fetchBefore(input, init);
"""


def _then(*actions: Action) -> Action:
    """Each action in turn, each after the screen settles from the last."""

    def act(page: Page) -> None:
        for i, action in enumerate(actions):
            if i:
                _settle(page)
            action(page)

    return act


def _delete(page: Page) -> None:
    """The delete confirm, from the More actions sheet where a phone keeps Delete."""
    more = page.get_by_role("button", name="More actions")
    if more.count() and more.first.is_visible():
        more.first.click()
        _settle(page)
    page.get_by_role("button", name="Delete", exact=False).first.click()


# A phone keeps the rail in a sheet, so there may be none on the page.
MARIGOLD_RAIL = """() => {
    const headings = [...document.querySelectorAll(".template-rail__heading")];
    return headings.length === 0 || headings.some((h) => h.textContent.startsWith("Templates"));
}"""


def _focus_by_tab(presses: int) -> Action:
    def act(page: Page) -> None:
        page.locator("body").click(position={"x": 1, "y": 1})
        for _ in range(presses):
            page.keyboard.press("Tab")

    return act


def _editor_tab(label: str) -> Action:
    """The editor's tab, or on a phone its section's row (plan P3). ``label`` is matched
    loosely, case aside: "Images" names the "Listing images" row."""

    def act(page: Page) -> None:
        if is_phone(page):
            loose = re.compile(re.escape(label), re.IGNORECASE)
            page.locator(".section-row", has_text=loose).first.click()
            page.locator(".page-head--editor").wait_for(state="visible")
            return
        page.locator(".tabs .line-tab", has_text=label).first.click()

    return act


def _phone_or(phone: Action, desktop: Action) -> Action:
    """``phone`` on a phone's layout, ``desktop`` on the rest."""
    return lambda page: (phone if is_phone(page) else desktop)(page)


# A phone opens an image's page from its row in the images list (plan P6).
_OPEN_IMAGE = _press("button[aria-label^='Open ']")


# A phone's Listings and Orders keep their search and filters behind one button.
_FIND_OR_FILTER = _phone_or(
    _click("button", "Search and filter", exact=False), _click("button", "Filters", exact=False)
)


def _phone_design_section(page: Page) -> None:
    """A phone keeps the design in its Design section; the desktop shows it over the tabs."""
    if is_phone(page):
        _editor_tab("Design")(page)


def _find_a_design(page: Page) -> None:
    """The full design list: the desktop's Find a design…, or the phone's picker sheet, which
    Change already opened (plan PR 6)."""
    if is_phone(page):
        page.get_by_role("dialog", name="Design for", exact=False).wait_for(state="visible")
        return
    _click("button", "Find a design…")(page)


@dataclass
class Seeded:
    staging: str = ""
    batch: str = ""
    checks: str = ""


SEEDED = Seeded()


# Render done, the product failed: the stages after it are not reached.
APPLY_FAILED = {
    "render": {
        "kind": "applied",
        "started_at": "2026-11-24T10:01:00Z",
        "finished_at": "2026-11-24T10:01:07Z",
    },
    "printify_product": {
        "kind": "failed",
        "message": "Printify refused the price.",
        "started_at": "2026-11-24T10:01:07Z",
        "finished_at": "2026-11-24T10:01:09Z",
    },
}


def _screens() -> list[Screen]:
    return [
        Screen(
            "dashboard",
            "/",
            {
                "hover-nav": _hover("nav a"),
                "focus": _focus_by_tab(3),
                # A phone's tab bar keeps the rarer pages behind More.
                "more-tab": _click("button", "More"),
            },
        ),
        Screen(
            "dashboard-home-screen",
            "/",
            init=HOME_SCREEN + ASKABLE,
            ready='section[aria-label="Notifications"]',
        ),
        Screen(
            "admin-notifications-home-screen",
            "/admin?section=notifications",
            init=HOME_SCREEN + ASKABLE,
            ready="text=Off on this",
        ),
        Screen(
            "admin-notifications-blocked",
            "/admin?section=notifications",
            init=HOME_SCREEN,
            ready="text=Check again",
        ),
        Screen(
            "listings",
            "/listings",
            {
                "hover-row": _hover("table.listings tbody tr"),
                "hover-button": _hover(".btn-primary"),
                "filters": _FIND_OR_FILTER,
                "more": _click("button", "More actions"),
                "hover-card": _hover(".listing-hover"),
                "hover-status": _hover(".status-tag:visible"),
            },
        ),
        Screen(
            "editor",
            "/listings/take-a-hike",
            {
                # A phone's colour slideshow (plan PR 5); the desktop's default tab.
                "variants": _editor_tab("Variants"),
                "pricing": _editor_tab("Pricing"),
                # A phone's Design section, here designed per order.
                "design": _phone_design_section,
                "images": _editor_tab("Images"),
                "images-position": _then(
                    _editor_tab("Images"), _click("switch", "Adjust position")
                ),
                # A phone's image page and its Add media sheet.
                "images-tile": _then(
                    _editor_tab("Images"), _phone_or(_OPEN_IMAGE, _press(".rtile__face"))
                ),
                "images-add-media": _then(
                    _editor_tab("Images"),
                    _phone_or(_click("button", "Add image"), _click("button", "Add media")),
                ),
                "details": _editor_tab("Details"),
                "customisation": _editor_tab("Customisation"),
                "customisation-not-run": _then(
                    _editor_tab("Customisation"), _click("option", "Golden", exact=False)
                ),
                "customisation-add-sample": _then(
                    _editor_tab("Customisation"), _click("button", "Add sample")
                ),
                "customisation-question": _then(
                    _editor_tab("Customisation"), _click("button", "Add question")
                ),
                "customisation-mockup": _then(
                    _editor_tab("Customisation"), _click("button", "mockup…", exact=False)
                ),
                "messages": _editor_tab("messages"),
                "messages-edit": _then(_editor_tab("messages"), _click("radio", "Edit")),
                "messages-picker": _then(
                    _editor_tab("messages"),
                    _press(".bm-picker .description-source-picker__trigger"),
                ),
                "more": _click("button", "More actions"),
                "saved": _press(".save-chip__trigger"),
                "delete": _delete,
            },
        ),
        # A page of its own: the open lightbox is in the page's history, so a reload reopens it.
        Screen(
            "editor-lightbox",
            "/listings/take-a-hike",
            {
                # A phone opens it from the listing's hero (PR 1).
                "open": _phone_or(
                    _click("button", "Open the slideshow", exact=False),
                    _then(_editor_tab("Images"), _press(".rtile__face"), _click("button", "View")),
                ),
            },
            init="// a page of its own",
        ),
        # A phone's slideshow from the hero, and the image page its Edit opens (plan P8). Pages of
        # their own, as the lightbox's: the open slideshow is an entry in the page's history.
        Screen(
            "editor-slideshow",
            "/listings/take-a-hike",
            {"open": _click("button", "Open the slideshow", exact=False)},
            init="// a page of its own",
        ),
        Screen(
            "editor-slideshow-edit",
            "/listings/take-a-hike",
            {
                "open": _then(
                    _click("button", "Open the slideshow", exact=False),
                    _press(".lightbox button:text-is('Edit')"),
                ),
            },
            init="// a page of its own",
        ),
        # A regular listing: the fixture's own is custom here, and the two editors differ.
        Screen(
            "editor-regular",
            f"/listings/{REGULAR}",
            {
                "variants": _editor_tab("Variants"),
                "design": _phone_design_section,
                "details": _editor_tab("Details"),
                "images": _editor_tab("Images"),
                "artwork-picker": _then(
                    _phone_design_section,
                    _click("button", "Change design for", exact=False),
                    _find_a_design,
                ),
                # A phone's image page adjusting in place: a custom listing's mockups have no
                # position.
                "images-adjust": _phone_or(
                    _then(_editor_tab("Images"), _OPEN_IMAGE, _click("button", "Adjust position")),
                    _then(
                        _editor_tab("Images"), _press(".rtile__face"), _click("button", "Adjust")
                    ),
                ),
                # Last: the run's proposal stays, and every later load opens on it.
                "ai-mode": _then(_editor_tab("Details"), _click("button", "AI Mode")),
            },
        ),
        Screen("editor-new", "/listings/new"),
        Screen(
            "listing-templates",
            "/listing-templates",
            {
                "hover-card": _hover("article"),
                "hover-clone": _hover("a[title='Clone listing template']"),
            },
        ),
        Screen(
            "listing-template",
            f"/listing-templates/{LISTING_TEMPLATE}",
            {"variants": _editor_tab("Variants")},
        ),
        Screen("listing-template-new", "/listing-templates/new"),
        Screen(
            "orders",
            "/orders",
            {
                "messages": _click("tab", "Follow-up", exact=False),
                "messages-edit": _then(
                    _click("tab", "Follow-up", exact=False), _click("radio", "Edit")
                ),
                "messages-check-in": _then(
                    _click("tab", "Follow-up", exact=False),
                    _click("button", "Delivered check-in", exact=False),
                ),
                "hover-row": _hover(".co-row"),
                "stage-tip": _hover(".stage-chain__node"),
                "filters": _FIND_OR_FILTER,
            },
        ),
        Screen("order-pick", f"/orders/{orders.PICK}"),
        Screen(
            "order-revision",
            f"/orders/{orders.REVISION}",
            {
                "mockup-tool": _click("button", "Edit mockup"),
                "design-tool": _click("button", "Edit design"),
                "stage-tip": _hover(".stage-chain__node"),
                "not-right": _click("button", "Not right?"),
                "more": _click("button", "More actions"),
            },
        ),
        Screen("order-blocked", f"/orders/{orders.BLOCKED}"),
        Screen("order-printify", f"/orders/{orders.PRINTIFY}"),
        Screen("order-proof-sent", f"/orders/{orders.PROOF_SENT}"),
        Screen("order-regular", f"/orders/{orders.REGULAR_ORDER}"),
        Screen(
            "batches",
            "/batches",
            {
                "hover-row": _hover("table.listings tbody tr"),
                "filters": _click("button", "Filters"),
            },
        ),
        Screen("batch-new", "/batches/new", {"refused": _refuse_drop}),
        Screen("batch-staging", f"/batches/staging/{SEEDED.staging}"),
        Screen(
            "batch-staging-checks",
            f"/batches/staging/{SEEDED.checks}",
            {
                "hover-remove": _hover("td button"),
                "ignored-open": _press("details summary"),
                "name-taken": _rename("cedar-trail"),
            },
        ),
        Screen(
            "batch",
            f"/batches/{SEEDED.batch}",
            {
                "hover-review": _hover("td button"),
                "hover-delete": _hover('button:has-text("Delete batch record")'),
                "more": _click("button", "More actions"),
            },
        ),
        Screen("batch-add", f"/batches/{SEEDED.batch}/add"),
        Screen(
            "admin",
            "/admin",
            {
                "currency-dialog": _click("button", "Change currency…"),
                "info": _click("button", "About", exact=False),
            },
        ),
        *(
            Screen(f"admin-{section}", f"/admin?section={section}")
            for section in ("defaults", "notifications", "ai", "rendering", "backup")
        ),
        Screen(
            "admin-backup-create",
            "/admin?section=backup",
            {"form": _click("button", "Set up backups")},
        ),
        Screen(
            "admin-backup-on",
            "/admin?section=backup",
            {
                "hover-run": _hover(".bk-run"),
                "restore": _click("button", "Restore…"),
                "restored": _click("button", "Show"),
                "repair": _click("button", "Repair the iCloud Drive copy…"),
            },
            routes=_backed_up(backups.status_needing_attention),
        ),
        Screen(
            "admin-backup-running",
            "/admin?section=backup",
            {"restoring": _click("button", "Show")},
            routes=_backed_up(backups.status_running),
        ),
        Screen(
            "admin-backup-missing",
            "/admin?section=backup",
            {
                "create": _click("button", "Create a new repository"),
                "connect": _click("button", "Connect an existing repository"),
            },
            routes=_backed_up(backups.status_repository_missing),
        ),
        Screen(
            "admin-backup-setup",
            "/admin?section=backup&page=setup",
            routes=_backed_up(backups.status_needing_attention),
        ),
        Screen(
            "dashboard-backup-warning", "/", routes=_backed_up(backups.status_needing_attention)
        ),
        Screen(
            "admin-custom",
            "/admin?section=custom",
            {"agent": _click("tab", "Design agent", exact=False)},
        ),
        Screen(
            "calibrator",
            "/templates",
            {
                "template-sheet": _click("button", "Choose another", exact=False),
                "preview": _click("tab", "Preview"),
                "labels": _click("button", "Add label"),
                "label-menu": _click("combobox", "Search templates by title or label"),
                "label-create": _then(
                    _click("button", "Add label"), lambda page: page.keyboard.type("zz")
                ),
                "preview-large": _then(_click("tab", "Preview"), _press(".preview-grid__open")),
                "kind-picker": _click("button", "photo-set-01", exact=False),
                # A phone picks templates from a sheet.
                "kind-picker-sheet": _then(
                    _click("button", "Choose another", exact=False),
                    _click("button", "photo-set-01", exact=False),
                ),
                "label-pill": _then(
                    _click("combobox", "Search templates by title or label"),
                    lambda page: page.get_by_role("option").first.click(),
                ),
                # A phone reaches the label search and other templates through the sheet.
                "sheet-label-menu": _then(
                    _click("button", "Choose another", exact=False),
                    _click("combobox", "Search templates by title or label"),
                ),
                "sheet-multiple-preview": _then(
                    _click("button", "Choose another", exact=False),
                    _click("button", "colour-chart-01", exact=False),
                    _click("tab", "Preview"),
                ),
                "multiple": _click("button", "colour-chart-01", exact=False),
                "multiple-preview": _then(
                    _click("button", "colour-chart-01", exact=False), _click("tab", "Preview")
                ),
                # Last: choosing a renderer saves it, and every later load opens on Marigold.
                "marigold": _then(
                    _select("Renderer", "marigold"),
                    # Marigold's rail is one group; until it shows, the snapshot races the switch.
                    lambda page: page.wait_for_function(MARIGOLD_RAIL),
                ),
                "marigold-info": _then(
                    _select("Renderer", "marigold"), _click("button", "About", exact=False)
                ),
                "marigold-settings": _then(
                    _select("Renderer", "marigold"),
                    _click("button", "Advanced settings", exact=False),
                ),
            },
        ),
        Screen(
            "calibrator-preparing",
            "/templates",
            {
                "marigold": _then(
                    _select("Renderer", "marigold"),
                    lambda page: page.get_by_role("button", name="Cancel preparation").wait_for(),
                )
            },
            init=QUIET_PREPARATION_STREAM,
            routes=PREPARING,
        ),
        Screen("deploy", "/listings/take-a-hike/deploy"),
        Screen(
            "batch-deploy",
            "/listings/deploy/w1",
            routes={RUNS: run_answer("w1", "workspace", ["take-a-hike", REGULAR])},
        ),
        Screen(
            "batch-deploy-attention",
            "/listings/deploy/w2",
            {"hover-row": _hover(".batch-listing-row")},
            routes={
                RUNS: run_answer(
                    "w2", "workspace", [REGULAR], failed={"fern-gully": "Printify was unreachable."}
                )
            },
        ),
        Screen(
            "deploy-drift",
            "/listings/take-a-hike/deploy",
            {"compare": _click("button", "Compare Title")},
            routes={RUNS: run_answer("r1", "listings", ["take-a-hike"])},
        ),
        Screen(
            "deploy-rich",
            "/listings/deploy/r2?listing=take-a-hike",
            {
                "publish": _click("checkbox", "Publish on Etsy", exact=False),
                "compare": _click("button", "Compare Description"),
                "unfolded": _then(
                    _click("button", "Compare Description"),
                    _click("button", "identical paragraph", exact=False),
                ),
                "actions": _press(".dv-step summary"),
            },
            routes={RUNS: run_answer("r2", "listings", ["take-a-hike"], rich=True)},
        ),
        Screen(
            "deploy-applied",
            "/listings/deploy/r3?listing=take-a-hike",
            {},
            routes={RUNS: run_answer("r3", "listings", ["take-a-hike"], runtime=APPLY_FAILED)},
        ),
    ]


VIEWPORTS: dict[str, dict[str, Any]] = {
    "desktop": {"viewport": {"width": 1280, "height": 900}},
    "phone": PHONE_CONTEXT,
    "landscape": PHONE_LANDSCAPE_CONTEXT,
}


class _FrozenClock(datetime):
    @classmethod
    def now(cls, tz: tzinfo | None = None) -> datetime:
        return NOW.astimezone(tz)


@pytest.fixture
def workspace_root(workspace_root: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Custom and regular orders, a listing template, a batch and a staging session to show,
    with the same ids every run: a batch shows its id, and a longer one moves the layout."""
    ids = (uuid.UUID(int=(n << 96) | n) for n in itertools.count(1))
    monkeypatch.setattr(uuid, "uuid4", lambda: next(ids))
    # The orders are seeded hours before "now", and the timeline groups them by day.
    monkeypatch.setattr(orders, "datetime", _FrozenClock)
    # The server sweeps expired staging sessions as it starts and lists batches: they were
    # staged at NOW.
    monkeypatch.setattr(api_app, "datetime", _FrozenClock)
    monkeypatch.setattr(api_batches, "datetime", _FrozenClock)
    seed_prompts(workspace_root)
    # A regular listing, before the fixture's turns custom: it has the design slot and AI Mode.
    shutil.copytree(
        workspace_root / "listings" / "take-a-hike", workspace_root / "listings" / REGULAR
    )
    orders.seed_custom_orders(workspace_root)
    # Samples on the custom listing: one run, one not, so the Customisation tab's dock has both.
    write_sample(
        workspace_root,
        "s1",
        label="Biscuit",
        proofs={
            "v1": ("2026-12-01T09:00:00Z", (200, 60, 40)),
            "v2": ("2026-12-01T09:00:00Z", (40, 60, 200)),
        },
    )
    write_sample(workspace_root, "s2", label="Golden", proofs={})
    # A style reference, so the Style row shows the image with Replace and Remove.
    listing = listing_file(workspace_root)
    shutil.copy(
        workspace_root / "mockup-templates" / "flat-lay-01" / "black.png",
        listing.parent / "style-reference.png",
    )
    custom = yaml.safe_load(listing.read_text(encoding="utf-8"))["custom"]
    edit_listing(workspace_root, custom={**custom, "style_reference": "./style-reference.png"})
    workspace = Workspace.discover(root_override=workspace_root)
    orders.seed_regular_order(workspace, at=NOW)
    a_listing_template(workspace)
    # Labels, so the template search has some to offer and the rail some pills to show.
    chart = workspace_root / "mockup-templates" / "colour-chart-01" / "template.yaml"
    with chart.open("a", encoding="utf-8") as file:
        file.write("labels: [theme:christmas, cosy]\n")
    # A folder of photos with no template.yaml yet, which opens on the kind picker.
    photos = workspace_root / "mockup-templates" / "photo-set-01"
    photos.mkdir()
    black = (workspace_root / "mockup-templates" / "flat-lay-01" / "black.png").read_bytes()
    for name in ("black.png", "ivory.png", "studio-shot.png"):
        (photos / name).write_bytes(black)
    records = BatchRecords(StagingStore(workspace), BatchStore(workspace))
    market = seeded_market()
    queue = AiCoordinator(
        workspace,
        proposals=ProposalStore(workspace),
        batches=records.batches,
        providers=lambda _workspace, _ai: [ChainProvider()],
        market_client=lambda _workspace: market,
    ).queue
    first = stage_upload(
        records.staging, LISTING_TEMPLATE, uploads(("cedar-trail.png", png(1))), now=NOW
    )
    SEEDED.batch = confirm_batch(workspace, records, first.id, queue=queue).id
    SEEDED.staging = stage_upload(
        records.staging,
        LISTING_TEMPLATE,
        uploads(("night-hike.png", png(2)), ("moss.png", png(3))),
        now=NOW,
    ).id
    # Every check a staged row can fail or pass with a note, and a ZIP's ignored file.
    checks = _zip(
        ("tiny.png", png(4, size=(20, 20))),
        ("!!!.png", png(5)),
        ("a/twin.png", png(6)),
        ("b/twin.png", png(6)),
        ("cedar-trail.png", png(1)),
        ("readme.txt", b"notes"),
    )
    SEEDED.checks = stage_upload(
        records.staging, LISTING_TEMPLATE, uploads(("kittl-export.zip", checks)), now=NOW
    ).id
    return workspace_root


@pytest.fixture
def app_options() -> dict[str, Any]:
    provider = ChainProvider()
    market = seeded_market()
    return {
        "seo_provider_factory": lambda _workspace, _ai: [provider],
        "clients": FakeClients(etsy_market=market).factories(),
    }


def _settle(page: Page) -> None:
    page.wait_for_load_state("load")
    # The quiet spell starts now: an action's own changes may not have begun yet.
    page.evaluate(
        "() => { if (window.__styleSnapshot) window.__styleSnapshot.last = performance.now(); }"
    )
    try:
        page.wait_for_function(
            "() => {" + SCRIPT + "; return settled(); }", polling=200, timeout=30_000
        )
    except PlaywrightTimeoutError as timeout:
        waiting = page.evaluate(
            "() => [window.__styleSnapshot?.waiting, window.__styleSnapshot?.mutated]"
        )
        raise AssertionError(f"{page.url} never settled, waiting on {waiting}") from timeout


def _snapshot(page: Page, destination: Path, name: str) -> None:
    _settle(page)
    styles = page.evaluate("() => {" + SCRIPT + "; return snapshot(); }")
    styles["url"] = page.url.split("://", 1)[1].split("/", 1)[1]
    (destination / f"{name}.json").write_text(json.dumps(styles, sort_keys=True), encoding="utf-8")


def _chosen(screens: list[Screen]) -> list[Screen]:
    patterns = [p for p in os.environ.get("STYLE_SNAPSHOT_ONLY", "").split(",") if p]
    if not patterns:
        return screens
    return [s for s in screens if any(fnmatch.fnmatchcase(s.name, p) for p in patterns)]


def test_capture_style_snapshot_every_screen(
    browser_type: BrowserType, calibrator_server: str, tmp_path: Path
) -> None:
    destination = Path(os.environ.get("STYLE_SNAPSHOT_DIR", str(tmp_path / "styles")))
    destination.mkdir(parents=True, exist_ok=True)
    screens = _chosen(_screens())
    for viewport, options in VIEWPORTS.items():
        context = browser_type.new_context(**options)
        context.set_default_timeout(10_000)
        # The webfonts come from Google, which serves slightly different files from run to run.
        context.route(re.compile(r"^https://fonts\.(googleapis|gstatic)\.com/"), _offline)
        page = _page(context)
        for screen in screens:
            on = (
                _page(context, screen.init, screen.routes) if screen.init or screen.routes else page
            )
            url = f"{calibrator_server}{screen.path}"
            _snapshot_screen(on, url, screen, destination, f"{viewport}--{screen.name}")
            if on is not page:
                on.close()
        context.close()


def _snapshot_screen(page: Page, url: str, screen: Screen, destination: Path, name: str) -> None:
    """The screen, then each of its states from a fresh load, as ``name`` and ``name--state``."""
    page.goto(url)
    if screen.ready:
        page.locator(screen.ready).first.wait_for()
    _snapshot(page, destination, name)
    for state, action in screen.states.items():
        page.goto(url)
        _settle(page)
        try:
            action(page)
        except Exception as exc:  # noqa: BLE001 -- a state this viewport lacks is recorded, not fatal
            (destination / f"{name}--{state}.skipped").write_text(
                str(exc).splitlines()[0], encoding="utf-8"
            )
            continue
        _snapshot(page, destination, f"{name}--{state}")


def _offline(route: Route) -> None:
    route.abort()


def _page(
    context: BrowserContext,
    init: str = "",
    routes: dict[str, Callable[[Route], None]] | None = None,
) -> Page:
    page = context.new_page()
    for url, answer in (routes or {}).items():
        page.route(url, answer)
    page.add_init_script(SCRIPT + "; countRequests();")
    if init:
        page.add_init_script(init)
    page.clock.install(time=NOW)
    return page
