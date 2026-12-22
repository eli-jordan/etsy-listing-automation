"""The design system, asserted through computed style.

A stylesheet can *contain* a token and still not reach the pixel -- a shadowed
selector, a stale build, an unimported file. Everything here therefore reads
`getComputedStyle` on the running app rather than the CSS source, which is the
same reason the rest of the browser layer asserts on decoded PNGs instead of
component state.

Colour assertions carry the hex they came from, because a bare `rgb(251, 246,
236)` in a diff tells the next reader nothing about which token moved.
"""

from __future__ import annotations

import pytest

from tests.support.browser import css_token

pytestmark = pytest.mark.browser

PREVIEW_IMAGE = "img.quad-editor__image"

# src/ui/src/index.css. The ground, the ink and the two accents.
BG = "#fbf6ec"
TEXT = "#201e1d"
ACCENT = "#ad541c"
ACCENT_2 = "#7a8a5e"
SURFACE = "#f3e8d5"


def _rgb(hex_colour: str) -> str:
    """`#fbf6ec` -> `rgb(251, 246, 236)`, the shape getComputedStyle returns."""
    h = hex_colour.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
    return f"rgb({r}, {g}, {b})"


def _computed(page, selector: str, prop: str) -> str:
    return page.evaluate(
        f"() => {{ const el = document.querySelector('{selector}');"
        f"  return el && getComputedStyle(el).getPropertyValue('{prop}'); }}"
    )


def test_the_page_wears_the_design_system(page) -> None:
    """The token values are the look the seller agreed, so one that drifts has
    changed every page."""
    page.wait_for_selector(PREVIEW_IMAGE)
    assert css_token(page, "--color-bg") == BG
    assert css_token(page, "--color-text") == TEXT
    assert css_token(page, "--color-accent") == ACCENT
    assert css_token(page, "--color-accent-2") == ACCENT_2
    assert css_token(page, "--color-surface") == SURFACE
    # One 4px radius for boxes, inputs and buttons.
    assert css_token(page, "--space-3") == "13.2px"
    assert css_token(page, "--radius-md") == "4px"
    assert css_token(page, "--radius-lg") == "4px"
    assert css_token(page, "--shadow-md") != ""
    # All three roles carry a 100-900 ramp; tinted fills and pressed states
    # come from these rather than ad-hoc color-mix().
    for role in ("neutral", "accent", "accent-2"):
        for step in (100, 500, 900):
            assert css_token(page, f"--color-{role}-{step}") != "", f"--color-{role}-{step} missing"

    # The warm ground, not the old grey, and the two faces.
    assert _computed(page, "body", "background-color") == _rgb(BG)
    assert _computed(page, "body", "color") == _rgb(TEXT)
    assert "Figtree" in _computed(page, "body", "font-family")
    assert "Zilla Slab" in _computed(page, "h1", "font-family")
    assert _computed(page, "h1", "font-weight") == "700"
    button = page.get_by_role("button", name="Reset print realism")
    assert "Figtree" in button.evaluate("el => getComputedStyle(el).fontFamily")

    # Buttons use the flat 4px (via --radius-sm override); only tags, chips,
    # switches and circles keep the 999px pill radius.
    radius = button.evaluate("el => getComputedStyle(el).borderRadius")
    assert radius == "4px", f"expected flat 4px, got {radius}"
    assert page.get_by_role("button", name="Save template.yaml").count() == 0
    # The photo frame was a cold #e5e5e5; on a warm ground that reads as a
    # hole in the page.
    assert _computed(page, ".app__preview", "background-color") == _rgb(SURFACE)
    # The old overlay was hardcoded #3f7dff -- a blue that belongs to no token
    # and fights the warm ground.
    stroke = _computed(page, ".quad-editor__polygon", "stroke")
    assert stroke == _rgb(ACCENT), f"overlay still {stroke}"

    # `.btn` is deliberately transparent -- the design system expects a
    # variant class on every button, and a transparent button is just text: no
    # edge, no affordance. A `<button>` with no class at all gets a fallback
    # fill; a primary action opts in to `.btn-primary` and would pass whether
    # or not the fallback exists, so the check makes a bare one.
    plain = page.evaluate(
        """() => {
          const button = document.createElement("button");
          document.querySelector(".app__preview").append(button);
          const fill = getComputedStyle(button).backgroundColor;
          button.remove();
          return fill;
        }"""
    )
    assert plain != "rgba(0, 0, 0, 0)"

    # `.seg-opt` and `.seg-opt--on` have the same specificity, so source order
    # decides -- and with the base rule last, the *active* tab rendered as the
    # grey one. The Calibrate/Preview tabs belong to the colour-matrix editor;
    # the chart kind (which loads first) has no second view to switch to.
    row = page.locator(".template-rail__item[data-template='flat-lay-01']")
    row.wait_for()
    row.click()
    active = page.get_by_role("tab", name="Calibrate")
    active.wait_for()
    assert active.evaluate("el => getComputedStyle(el).backgroundColor") == _rgb(ACCENT)
