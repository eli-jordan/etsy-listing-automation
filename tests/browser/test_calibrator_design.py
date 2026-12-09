"""The Organic design system, asserted through computed style.

A stylesheet can *contain* a token and still not reach the pixel -- a shadowed
selector, a stale build, an unimported file. Everything here therefore reads
`getComputedStyle` on the running app rather than the CSS source, which is the
same reason the rest of the browser layer asserts on decoded PNGs instead of
component state.

Colour assertions carry the hex they came from, because a bare `rgb(245, 234,
216)` in a diff tells the next reader nothing about which token moved.
"""

from __future__ import annotations

import pytest

pytestmark = pytest.mark.browser

PREVIEW_IMAGE = "img.quad-editor__image"

# _ds/organic-…/styles.css. The ground, the ink and the two accents.
ORGANIC_BG = "#f5ead8"
ORGANIC_TEXT = "#201e1d"
ORGANIC_ACCENT = "#c67139"
ORGANIC_ACCENT_2 = "#7a8a5e"
ORGANIC_SURFACE = "#ebddc5"


def _rgb(hex_colour: str) -> str:
    """`#f5ead8` -> `rgb(245, 234, 216)`, the shape getComputedStyle returns."""
    h = hex_colour.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
    return f"rgb({r}, {g}, {b})"


def _token(page, name: str) -> str:
    """Read a custom property off :root, trimmed."""
    return page.evaluate(
        f"() => getComputedStyle(document.documentElement).getPropertyValue('{name}').trim()"
    )


def _computed(page, selector: str, prop: str) -> str:
    return page.evaluate(
        f"() => {{ const el = document.querySelector('{selector}');"
        f"  return el && getComputedStyle(el).getPropertyValue('{prop}'); }}"
    )


def test_the_page_wears_the_organic_design_system(page) -> None:
    """The token layer is vendored from the design system, so its values are
    the contract between it and us -- if one drifts, the page has silently
    stopped being Organic."""
    page.wait_for_selector(PREVIEW_IMAGE)
    assert _token(page, "--color-bg") == ORGANIC_BG
    assert _token(page, "--color-text") == ORGANIC_TEXT
    assert _token(page, "--color-accent") == ORGANIC_ACCENT
    assert _token(page, "--color-accent-2") == ORGANIC_ACCENT_2
    assert _token(page, "--color-surface") == ORGANIC_SURFACE
    # Density 1.10x from the vendored Organic; radii are flattened to a
    # single 4px by the app's :root override (index.css:347) for boxes,
    # inputs and buttons.
    assert _token(page, "--space-3") == "13.2px"
    assert _token(page, "--radius-md") == "4px"
    assert _token(page, "--radius-lg") == "4px"
    assert _token(page, "--shadow-md") != ""
    # All three roles carry a 100-900 ramp; tinted fills and pressed states
    # come from these rather than ad-hoc color-mix().
    for role in ("neutral", "accent", "accent-2"):
        for step in (100, 500, 900):
            assert _token(page, f"--color-{role}-{step}") != "", f"--color-{role}-{step} missing"

    # The warm ground, not the old grey, and the two faces.
    assert _computed(page, "body", "background-color") == _rgb(ORGANIC_BG)
    assert _computed(page, "body", "color") == _rgb(ORGANIC_TEXT)
    assert "Figtree" in _computed(page, "body", "font-family")
    assert "Caprasimo" in _computed(page, "h1", "font-family")

    # Buttons use the flat 4px (via --radius-sm override); only tags, chips,
    # switches and circles keep the 999px pill radius.
    radius = page.get_by_role("button", name="Reset print realism").evaluate(
        "el => getComputedStyle(el).borderRadius"
    )
    assert radius == "4px", f"expected flat 4px, got {radius}"
    assert page.get_by_role("button", name="Save template.yaml").count() == 0
    # The photo frame was a cold #e5e5e5; on a warm ground that reads as a
    # hole in the page.
    assert _computed(page, ".app__preview", "background-color") == _rgb(ORGANIC_SURFACE)
    # The old overlay was hardcoded #3f7dff -- a blue that belongs to no token
    # and fights the warm ground.
    stroke = _computed(page, ".quad-editor__polygon", "stroke")
    assert stroke == _rgb(ORGANIC_ACCENT), f"overlay still {stroke}"

    # `.btn` is deliberately transparent -- the design system expects a
    # variant class on every button. The calibrator has plain `<button>`s that
    # never got one, and a transparent button is just text: no edge, no
    # affordance. "Duplicate" carries no variant class, which is exactly the
    # case this guards -- the primary actions opt in to `.btn-primary` and
    # would pass whether or not the fallback exists. It lives in the box's
    # right-click menu, now that a chart has no side panel.
    page.locator(".quad-editor__polygon").first.click(button="right")
    plain = page.get_by_role("menuitem", name="Duplicate")
    plain.wait_for()
    assert plain.evaluate("el => getComputedStyle(el).backgroundColor") != "rgba(0, 0, 0, 0)"
    page.keyboard.press("Escape")

    # `.seg-opt` and `.seg-opt--on` have the same specificity, so source order
    # decides -- and with the base rule last, the *active* tab rendered as the
    # grey one. The Calibrate/Preview tabs belong to the colour-matrix editor;
    # the chart kind (which loads first) has no second view to switch to.
    row = page.locator(".template-rail__item[data-template='flat-lay-01']")
    row.wait_for()
    row.click()
    active = page.get_by_role("tab", name="Calibrate")
    active.wait_for()
    assert active.evaluate("el => getComputedStyle(el).backgroundColor") == _rgb(ORGANIC_ACCENT)
