"""The review of a batch on a phone, as its browser tests see and press it."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from playwright.sync_api import Locator, Page, expect

from tests.support.batch_review_page import named

HOME_BAR = 34
"""An iPhone's, in CSS pixels."""


@dataclass(frozen=True)
class Device:
    width: int
    height: int
    webkit: bool = False

    @property
    def home_bar(self) -> int:
        """Chromium's only: WebKit has no way to set it."""
        return 0 if self.webkit else HOME_BAR

    @property
    def context(self) -> dict[str, Any]:
        return {
            "viewport": {"width": self.width, "height": self.height},
            "device_scale_factor": 2,
            "is_mobile": True,
            "has_touch": True,
        }


DEVICES = {
    "360": Device(360, 740),
    "390": Device(390, 844),
    "430": Device(430, 932),
    "sideways": Device(844, 390),
    "768": Device(768, 1024),
    "iphone": Device(390, 844, webkit=True),
}

WATCH = """() => {
  window.wasSeen = {};
  const look = () => {
    const foot = document.querySelector('main footer');
    const head = document.querySelector('main header');
    const listing = location.pathname.split('/').at(-1);
    if (foot && head && !document.querySelector('[aria-modal=true]'))
      for (const tile of document.querySelectorAll('main [aria-label^="Look at"]')) {
        const { top, bottom, height } = tile.getBoundingClientRect();
        const shows = Math.min(bottom, foot.getBoundingClientRect().top)
          - Math.max(top, head.getBoundingClientRect().bottom);
        const picture = [...tile.querySelectorAll('img, canvas, video')]
          .some(each => each.tagName !== 'IMG' || (each.complete && each.naturalWidth > 0));
        if (picture && shows >= height * 0.7)
          (window.wasSeen[listing] ??= new Set()).add(tile.getAttribute('aria-label'));
      }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}"""
"""Notes on its own which images of a listing have been between the header and the foot."""

NEVER_SEEN = """() => {
  const seen = window.wasSeen[location.pathname.split('/').at(-1)] ?? new Set();
  const first = document.querySelector('main [aria-label$=", larger"]')
    .getAttribute('aria-label').replace(', larger', '');
  return [...document.querySelectorAll('main [aria-label^="Look at"]')]
    .map(tile => tile.getAttribute('aria-label'))
    .filter(name => !name.startsWith(`Look at ${first}`) && !seen.has(name));
}"""

STANDS_STILL = """() => {
  const button = document.querySelector('main [data-main], main footer button');
  const come = button !== null
    && [...document.querySelectorAll('main img')].every(img => img.complete && img.naturalWidth > 0)
    && [...document.querySelectorAll('main [aria-label^="Look at"]')]
      .every(tile => tile.querySelector('img, canvas, video'));
  const now = `${location.pathname} ${come} ${button?.closest('footer').textContent}`
    + ` ${document.querySelector('main [data-page]')?.scrollTop}`;
  if (window.stoodStill?.now !== now) window.stoodStill = { now, since: performance.now() };
  return come && performance.now() - window.stoodStill.since > 550;
}"""

FITS = """home => {
  const button = document.querySelector('main [data-main]')
    ?? document.querySelector('main footer button, main footer a');
  const { top, bottom, left, right, width, height } = button.getBoundingClientRect();
  const over = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  const wide = [...document.querySelectorAll('main *')]
    .filter(each => each.getBoundingClientRect().right > innerWidth + 1
      && !each.closest('.sr-only'))
    .slice(0, 5).map(each => each.outerHTML.slice(0, 120));
  const first = document.querySelector('main [aria-label="The image"]');
  return Object.entries({
    'it scrolls sideways': document.documentElement.scrollWidth > innerWidth,
    [`too wide: ${wide}`]: wide.length > 0,
    'the window scrolls': document.documentElement.scrollHeight > innerHeight,
    [`the button ends at ${bottom}`]: bottom > innerHeight - Math.max(home, 12),
    'the button is off the window': top < 0 || left < 0 || right > innerWidth,
    'the button is small': height < 44 || width < 44,
    [`over the button: ${over?.outerHTML.slice(0, 120)}`]: !button.contains(over),
    'the first image is small': first !== null
      && first.getBoundingClientRect().height < Math.min(innerWidth, innerHeight) * 0.4,
  }).filter(([, wrong]) => wrong).map(([what]) => what);
}"""


def main_button(page: Page) -> Locator:
    return page.locator("main [data-main]")


def on_listing(page: Page, name: str) -> None:
    """Waits for the listing itself, by its name over it. The address can name it while the review
    is still loading."""
    expect(page.locator("main header h1")).to_have_text(named(name))


def has_home_bar(page: Page) -> None:
    page.context.new_cdp_session(page).send(
        "Emulation.setSafeAreaInsetsOverride",
        {"insets": {"bottom": HOME_BAR, "bottomMax": HOME_BAR}},
    )


def assert_fits(page: Page, home_bar: int) -> None:
    """Nothing overflows sideways, and the button at the foot can be pressed, over the home bar."""
    wrong = page.evaluate(FITS, home_bar)
    assert wrong == [], (wrong, page.url)


def stands_still(page: Page) -> None:
    """What is on screen has come, and nothing has moved for longer than a press waits."""
    page.evaluate("window.stoodStill = null")
    page.wait_for_function(STANDS_STILL)


def see_every_image(page: Page, home_bar: int) -> int:
    """Presses the button until it brings up nothing more. Answers how often that was."""
    going_on = re.compile("Read the rest|See all images|more image")
    pressed = 0
    stands_still(page)
    while main_button(page).filter(has_text=going_on).count():
        assert_fits(page, home_bar)
        says = main_button(page).inner_text()
        main_button(page).tap()
        expect(main_button(page).filter(has_text=re.compile(f"^{says}$"))).to_have_count(0)
        stands_still(page)
        pressed += 1
        assert pressed < 12, "the button never ends"
    assert_fits(page, home_bar)
    return pressed
