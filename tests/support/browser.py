"""Page helpers shared by the browser tests: opening a listing, waiting on the files a page
writes, decoded pictures, CSS tokens and pointer drags."""

from __future__ import annotations

import re
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from tests.support.builders import FIXTURE_LISTING, listing_file
from tests.support.workspace_files import read_workspace_yaml

LINE_END = "Meta+ArrowRight" if sys.platform == "darwin" else "End"
"""Moves the caret to the end of the line. On macOS End only scrolls."""


def origin(page: Any) -> str:
    """The app's base URL, whichever page the test is on."""
    url = urlparse(page.url)
    return f"{url.scheme}://{url.netloc}"


def editor_tab(page: Any, label: str) -> Any:
    """A tab of the listing (or listing-template) editor."""
    return page.locator(".tabs .line-tab", has_text=label)


# The editor's tab labels, and the address of the section a phone opens for each.
_SECTIONS = {
    "Variants": "variants",
    "Pricing": "pricing",
    "Images": "images",
    "Listing Images": "images",
    "Details": "details",
    "Listing Details": "details",
    "Customisation": "customisation",
    "Buyer messages": "messages",
}

_PHONE_QUERY = (
    "(max-width: 700px), (pointer: coarse) and (orientation: landscape) and (max-height: 500px)"
)


def is_phone(page: Any) -> bool:
    """Whether the page has the phone layout (``PHONE_QUERY`` in src/phone/usePhone.ts)."""
    return bool(page.evaluate("query => matchMedia(query).matches", _PHONE_QUERY))


def open_listing(page: Any, name: str = FIXTURE_LISTING, *, tab: str | None = None) -> None:
    """Opens the listing's editor once its heading shows, then ``tab`` if given: on a phone,
    the section's own screen at its address."""
    if tab is not None and is_phone(page):
        page.goto(f"{origin(page)}/listings/{name}/{_SECTIONS[tab]}")
        page.locator(".page-head--editor").wait_for(state="visible")
        return
    page.goto(f"{origin(page)}/listings/{name}")
    page.get_by_role("heading", name=name).wait_for(state="visible")
    if tab is not None:
        editor_tab(page, tab).click()


def listing_yaml(root: Path, name: str = FIXTURE_LISTING) -> dict[str, Any]:
    document: dict[str, Any] = read_workspace_yaml(listing_file(root, name))
    return document


def eventually[T](
    page: Any, check: Callable[[], T], what: str, *, attempts: int = 150, interval_ms: int = 100
) -> T:
    """Polls ``check`` between page waits until it returns something truthy, and returns it.

    Autosave waits out its debounce while the page already reads "Saved", so a test waits on
    the file the page writes, not on the page."""
    for _ in range(attempts):
        value = check()
        if value:
            return value
        page.wait_for_timeout(interval_ms)
    raise AssertionError(f"{what} never happened")


def wait_for_listing(
    page: Any, root: Path, done: Callable[[dict[str, Any]], bool], name: str = FIXTURE_LISTING
) -> dict[str, Any]:
    """``listing.yaml`` once ``done`` holds for it."""
    seen: list[dict[str, Any]] = [{}]

    def settled() -> dict[str, Any] | None:
        seen[0] = listing_yaml(root, name)
        return seen[0] if done(seen[0]) else None

    try:
        return eventually(page, settled, f"{name}/listing.yaml settling")
    except AssertionError as error:
        raise AssertionError(f"{error}: {seen[0]}") from None


def wait_for_decoded(page: Any, selector: str) -> None:
    """Waits until the image ``selector`` names has really decoded: a broken or pending
    ``<img>`` still has a DOM node."""
    page.wait_for_function(
        """selector => {
            const image = document.querySelector(selector);
            return image !== null && image.complete && image.naturalWidth > 0;
        }""",
        arg=selector,
    )


def css_token(page: Any, name: str) -> str:
    """A custom property's computed value on ``:root``, trimmed."""
    value: str = page.evaluate(
        "name => getComputedStyle(document.documentElement).getPropertyValue(name).trim()", name
    )
    return value


def centre(target: Any) -> tuple[float, float]:
    """The middle of a locator's box, in whole screen pixels: Chromium delivers pointer
    coordinates rounded, so a fractional start would shift a drag's travel by a pixel."""
    box = target.bounding_box()
    assert box is not None
    return round(box["x"] + box["width"] / 2), round(box["y"] + box["height"] / 2)


def drag(
    page: Any, target: Any, dx: float, dy: float, *, steps: int = 10, holding: str | None = None
) -> None:
    """Presses the mouse in the middle of ``target`` and slides it by ``(dx, dy)``, with the
    ``holding`` key down for the slide."""
    x, y = centre(target)
    page.mouse.move(x, y)
    page.mouse.down()
    if holding is not None:
        page.keyboard.down(holding)
    page.mouse.move(x + dx, y + dy, steps=steps)
    page.mouse.up()
    if holding is not None:
        page.keyboard.up(holding)


def slide_to_adjust_position(page: Any, image: str, *, by_template: int | None = None) -> None:
    """In an editor opened on ``image``, takes the mouse from the press that opened it to *Adjust
    position*, straight or by way of a template of the list. It is on, and off and on by a press."""
    adjust = page.locator(".preview-pane").get_by_role("switch", name="Adjust position")
    adjust.wait_for()
    templates = page.locator(".loc-tmpl__head")
    templates.first.wait_for()
    page.wait_for_load_state("networkidle")
    foot = page.locator(".preview-foot", has_text=image)
    foot.wait_for()
    if by_template is not None:
        page.mouse.move(*centre(templates.nth(by_template)), steps=20)
    page.mouse.move(*centre(adjust), steps=20)
    page.wait_for_timeout(100)
    assert foot.count() == 1
    box = page.get_by_role("button", name=re.compile("^Design position"))
    adjust.click()
    box.wait_for(state="hidden")
    adjust.click()
    box.wait_for()


_INKS = """img => {
  if (!img.complete || img.naturalWidth === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const context = canvas.getContext("2d");
  context.drawImage(img, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let red = 0, blue = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] - data[i + 2] > 80) red++;
    if (data[i + 2] - data[i] > 80) blue++;
  }
  return red > 0 && blue === 0 ? "red" : blue > 0 && red === 0 ? "blue" : "neither";
}"""


def proof_ink(picture: Any) -> str | None:
    """``red``, ``blue`` or ``neither``: which sample proof's ink an ``img`` locator shows, or
    nothing while it loads."""
    ink: str | None = picture.evaluate(_INKS)
    return ink
