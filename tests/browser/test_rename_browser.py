"""Renaming from a page's title on a desktop, by its pencil, a double-click or the keyboard."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from etsy_listings.core.batches import Batch, BatchStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.batches import LISTING_TEMPLATE, a_listing_template
from tests.support.browser import eventually, origin
from tests.support.builders import FIXTURE_LISTING, copy_listing

pytestmark = pytest.mark.browser

NOW = datetime(2026, 12, 1, 9, 30, tzinfo=UTC)
BATCH = "20261201-093000"
TEMPLATE = "colour-chart-01"
NEW_NAME = "renamed-by-the-seller"
CROWDED = """() => {
  const parts = [...document.querySelector(".page-head").children].map((part) => {
    const box = part.getBoundingClientRect();
    const inner = [...part.querySelectorAll("button, input, h1")].map((e) =>
      e.getBoundingClientRect());
    return { part: part.className, top: box.top,
             left: Math.min(box.left, ...inner.map((e) => e.left)),
             right: Math.max(box.right, ...inner.map((e) => e.right)) };
  });
  const crowds = (a, b) => a.top <= b.top && b.top - a.top < 20 && a.right > b.left + 9.5;
  const page = document.querySelector("main").getBoundingClientRect();
  return parts.filter(({ left, right }, at) => left < page.left || right > page.right ||
    (at + 1 < parts.length && crowds(parts[at], parts[at + 1]))).map(({ part }) => part);
}"""
"""The parts of the page head that reach over their neighbour or out of the page. The field may
start up to 9 px before the name did."""
LONG_NAME = "-".join(["grandpas-garage-retro-sunset"] * 5)


@dataclass(frozen=True)
class Renamed:
    """A page whose title is the name of something in the workspace."""

    path: str
    name: str
    field: str
    stored: Callable[[Path], list[str]]
    """The names the workspace holds for this kind of thing."""
    title: str = "h1"


def _folders(kind: str) -> Callable[[Path], list[str]]:
    return lambda root: [folder.name for folder in (root / kind).iterdir()]


def _batches(root: Path) -> list[str]:
    return [batch.label for batch in BatchStore(Workspace.discover(root_override=root)).all()]


PAGES = {
    "listing": Renamed(
        f"/listings/{FIXTURE_LISTING}", FIXTURE_LISTING, "Listing name", _folders("listings")
    ),
    "batch": Renamed(f"/batches/{BATCH}", "Trail drop", "Batch label", _batches),
    "listing-template": Renamed(
        f"/listing-templates/{LISTING_TEMPLATE}",
        LISTING_TEMPLATE,
        "Template name",
        _folders("listing-templates"),
    ),
    "mockup-template": Renamed(
        "/templates", TEMPLATE, "Template name", _folders("mockup-templates"), ".app__crumb"
    ),
}


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    workspace = Workspace.discover(root_override=workspace_root)
    a_listing_template(workspace)
    BatchStore(workspace).save(
        Batch(
            id=BATCH,
            listing_template=LISTING_TEMPLATE,
            template={},
            template_saved_at=NOW,
            label=PAGES["batch"].name,
            created_at=NOW,
            rows=[],
        )
    )
    return workspace_root


@pytest.fixture(params=PAGES, ids=list(PAGES))
def renamed(request: pytest.FixtureRequest, page: Any) -> Renamed:
    """One of the four pages, open."""
    chosen = PAGES[request.param]
    page.goto(f"{origin(page)}{chosen.path}")
    _title(page, chosen).wait_for()
    return chosen


def _title(page: Any, renamed: Renamed) -> Any:
    return page.locator(renamed.title, has_text=renamed.name)


def _pencil(page: Any) -> Any:
    return page.get_by_role("button", name="Rename")


def _focused(control: Any) -> bool:
    return bool(control.evaluate("control => control === document.activeElement"))


def _tab_to(page: Any, control: Any) -> None:
    for _ in range(60):
        page.keyboard.press("Tab")
        if _focused(control):
            return
    raise AssertionError("Tab never reached it")


def _by_pencil(page: Any, renamed: Renamed) -> None:
    _pencil(page).click()


def _by_double_click(page: Any, renamed: Renamed) -> None:
    _title(page, renamed).dblclick()


def _by_keyboard(page: Any, renamed: Renamed) -> None:
    _tab_to(page, _pencil(page))
    page.keyboard.press("Enter")


@pytest.mark.parametrize(
    "way", [_by_pencil, _by_double_click, _by_keyboard], ids=["pencil", "double-click", "keyboard"]
)
def test_a_name_changes_from_its_title(
    page, workspace_root: Path, renamed: Renamed, way: Callable[[Any, Renamed], None]
) -> None:
    way(page, renamed)
    page.keyboard.press("ControlOrMeta+A")
    page.keyboard.type(NEW_NAME)
    page.keyboard.press("Enter")

    page.locator(renamed.title, has_text=NEW_NAME).wait_for()
    names = eventually(
        page,
        lambda: NEW_NAME in (found := renamed.stored(workspace_root)) and found,
        "the new name in the workspace",
    )
    assert renamed.name not in names


WHERE_TEXT_IS = """element => {
  const box = element.getBoundingClientRect();
  if (element.tagName !== "INPUT") return { left: box.left, middle: (box.top + box.bottom) / 2 };
  const style = getComputedStyle(element);
  const inset = parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
  return { left: box.left + inset, middle: (box.top + box.bottom) / 2 };
}"""
HEAD_ENDS = """() => {
  const head = document.querySelector(".page-head") ?? document.querySelector("main header");
  return head.getBoundingClientRect().bottom;
}"""


def test_the_name_stays_where_it_is_while_it_is_edited(page, renamed: Renamed) -> None:
    # A mockup template's status chip, which comes with its settings, makes the head taller.
    page.wait_for_load_state("networkidle")
    name = _title(page, renamed).evaluate(WHERE_TEXT_IS)
    head = page.evaluate(HEAD_ENDS)

    _pencil(page).hover()
    assert _title(page, renamed).evaluate(WHERE_TEXT_IS) == name
    _pencil(page).click()

    editing = page.get_by_label(renamed.field).evaluate(WHERE_TEXT_IS)
    assert editing == pytest.approx(name, abs=1)
    assert page.evaluate(HEAD_ENDS) == pytest.approx(head, abs=0.5)


RING_STARTS = """button => {
  const { outlineWidth, outlineOffset } = getComputedStyle(button);
  return button.getBoundingClientRect().left - parseFloat(outlineWidth) - parseFloat(outlineOffset);
}"""


def test_the_pencil_is_easy_to_hit_and_shows_the_focus(page, renamed: Renamed) -> None:
    pencil = _pencil(page)
    box = pencil.bounding_box()
    assert min(box["width"], box["height"]) >= 32

    _tab_to(page, pencil)
    assert pencil.evaluate("button => getComputedStyle(button).outlineStyle") == "solid"
    name = _title(page, renamed).bounding_box()
    assert 3 <= pencil.evaluate(RING_STARTS) - (name["x"] + name["width"]) <= 4.1
    page.keyboard.press("Enter")
    page.keyboard.press("Escape")
    assert _focused(pencil)


def test_escape_drops_a_name_and_a_press_elsewhere_keeps_the_next(
    page, workspace_root: Path
) -> None:
    """The browser blurs a field that goes away, which must not read as a press elsewhere."""
    batch = PAGES["batch"]
    page.goto(f"{origin(page)}{batch.path}")
    _pencil(page).click()
    page.get_by_label(batch.field).fill("Dropped")
    page.keyboard.press("Escape")
    assert _title(page, batch).is_visible()

    _pencil(page).click()
    page.get_by_label(batch.field).fill(NEW_NAME)
    page.locator("main").click(position={"x": 5, "y": 5})
    page.locator(batch.title, has_text=NEW_NAME).wait_for()
    assert batch.stored(workspace_root) == [NEW_NAME]


LONG_TITLES = {
    "listing": (f"/listings/{LONG_NAME}", "Listing name"),
    "batch": (f"/batches/{BATCH}", "Batch label"),
}


@pytest.mark.parametrize("width", [1440, 1280])
@pytest.mark.parametrize("kind", LONG_TITLES)
def test_a_long_name_covers_nothing_and_keeps_its_pencil(
    page, workspace_root: Path, width: int, kind: str
) -> None:
    copy_listing(workspace_root, LONG_NAME)
    store = BatchStore(Workspace.discover(root_override=workspace_root))
    store.save(store.load(BATCH).model_copy(update={"label": LONG_NAME.replace("-", " ")}))
    path, field = LONG_TITLES[kind]
    page.set_viewport_size({"width": width, "height": 800})
    page.goto(f"{origin(page)}{path}")
    _pencil(page).wait_for()
    assert page.evaluate(CROWDED) == []

    _pencil(page).click()
    page.get_by_label(field).wait_for()
    assert page.evaluate(CROWDED) == []
