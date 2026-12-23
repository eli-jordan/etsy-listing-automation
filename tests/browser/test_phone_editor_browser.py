"""The listing editor on a phone, driven with a finger: the gallery across the
top with the round pins over it, the list of sections each opening at its own
address, the images list with its handle drag and each image's page, and the lightbox's
swipes."""

from __future__ import annotations

import re
import shutil
import time
from itertools import pairwise
from pathlib import Path

import pytest

from tests.support.browser import eventually, wait_for_listing
from tests.support.builders import edit_listing
from tests.support.mobile import PHONE_CONTEXT, assert_mobile_page_fits, swipe
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser


# The sections a stock listing lists, by the heading each opens on.
_SECTIONS = {
    "Design": "design",
    "Variants": "variants",
    "Pricing": "pricing",
    "Listing images": "images",
    "Listing details": "details",
}


def _open_editor(page, section: str | None = None) -> None:
    """The listing's page of sections, or ``section``'s own screen at its address."""
    origin = page.url.rstrip("/")
    if section is None:
        page.goto(f"{origin}/listings/take-a-hike")
        page.get_by_role("list", name="Sections").wait_for(state="visible")
        return
    page.goto(f"{origin}/listings/take-a-hike/{_SECTIONS[section]}")
    page.get_by_role("heading", name=section).wait_for(state="visible")


def _colours(listing: Path) -> list[str]:
    media = read_workspace_yaml(listing)["media"]
    return [entry["colour"] for entry in media]


def _middle(box: dict) -> float:
    return box["y"] + box["height"] / 2


def _assert_rows_read_from_the_left(menu) -> None:
    """Every row of a ⋯ menu, link or button, reads from the left, its icon in one column."""
    # The menu pops in with a scale animation, so measure once it has settled, and every row in
    # the same frame: rows read one by one mid-animation sit at different x.
    menu.evaluate("m => Promise.all(m.getAnimations({ subtree: true }).map((a) => a.finished))")
    icons = menu.locator(".btn-quiet").evaluate_all(
        "rows => rows.map((row) => Math.round(row.querySelector('svg').getBoundingClientRect().x))"
    )
    assert len(icons) >= 2
    assert len(set(icons)) == 1, icons


def _assert_the_bar_names(page, section: str) -> None:
    """A section's name sits in the bar between Back and the round buttons, and the section's
    save line is all that comes before the section, right under the bar."""
    heading = page.get_by_role("heading", name=section)
    heading.wait_for(state="visible")
    bar = heading.bounding_box()
    back = page.locator(".page-head--editor .page-head__crumb").bounding_box()
    deploy = page.get_by_role("button", name="Deploy changes").bounding_box()
    assert abs(_middle(bar) - _middle(back)) < 4
    assert back["x"] + back["width"] <= bar["x"]
    assert bar["x"] + bar["width"] <= deploy["x"]
    head = page.locator(".page-head--editor").bounding_box()
    assert head["y"] + head["height"] <= back["y"] + back["height"] + 60


def _assert_the_slideshow_hides_the_hero(page) -> None:
    """The slideshow is solid, so nothing under it shows through, and a step in it changes the
    hero under it without sliding it. Closes it on its third picture."""
    backdrop = page.locator(".lightbox").evaluate("el => getComputedStyle(el).backgroundColor")
    assert backdrop.startswith("rgb("), backdrop
    moved = page.evaluate(_STEP_AND_READ_THE_HERO)
    assert page.locator(".lightbox__count").inner_text() == "3 / 4"
    assert moved == "none"
    page.keyboard.press("Escape")
    page.locator(".lightbox").wait_for(state="detached")


# Steps the slideshow and reads the hero's transform two frames on, inside its 200ms slide-in.
_STEP_AND_READ_THE_HERO = """async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const hero = document.querySelector("button[aria-label$='Open the slideshow']");
    return getComputedStyle(hero).transform;
}"""


def test_the_listing_page_swipes_its_gallery_and_opens_every_section(phone_page) -> None:
    """Plan PR 1's walk: the hero swipes and opens the Lightbox, the pins sit on one line over
    it, every section opens at its address and comes back, and Deploy opens the deploy screen."""
    page = phone_page
    _open_editor(page)
    pill = page.locator(".editor").get_by_text(re.compile(r"^\d+/\d+$"))
    assert pill.inner_text() == "1/4"
    hero = page.get_by_role("button", name=re.compile("Open the slideshow")).bounding_box()
    y = hero["y"] + hero["height"] / 2
    swipe(page, (330, y), (60, y))
    page.wait_for_timeout(400)
    assert pill.inner_text() == "2/4"

    page.get_by_role("button", name=re.compile("2 of 4. Open the slideshow")).click()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    assert count.inner_text() == "2 / 4"
    _assert_the_slideshow_hides_the_hero(page)
    assert pill.inner_text() == "3/4"

    # Back, Deploy and "⋯" on one line over the picture; the title in the sheet under it.
    back = page.locator(".page-head--editor .page-head__crumb").bounding_box()
    deploy = page.get_by_role("button", name="Deploy changes").bounding_box()
    more = page.get_by_role("button", name="More actions").bounding_box()
    assert abs(_middle(back) - _middle(more)) < 4
    assert abs(_middle(deploy) - _middle(more)) < 4
    assert deploy["x"] + deploy["width"] <= more["x"]
    # Back is a round button the size of the "⋯".
    assert back["width"] == pytest.approx(more["width"], abs=1)
    assert back["height"] == pytest.approx(more["height"], abs=1)
    title = page.get_by_role("heading", name="take-a-hike").bounding_box()
    assert title["y"] >= hero["y"] + hero["height"] - 40
    assert_mobile_page_fits(page)

    page.get_by_role("button", name="More actions").tap()
    sheet = page.get_by_role("dialog", name="take-a-hike")
    sheet.get_by_role("button", name="Create listing template").wait_for(state="visible")
    _assert_rows_read_from_the_left(sheet)
    # A glass popover under the "⋯", without a Done: Escape or a tap outside closes it.
    page.keyboard.press("Escape")
    sheet.wait_for(state="hidden")

    for name, section in _SECTIONS.items():
        page.get_by_role("link", name=re.compile(f"^{name}")).tap()
        page.wait_for_url(f"**/listings/take-a-hike/{section}")
        heading = page.get_by_role("heading", name=name)
        heading.wait_for(state="visible")
        # The section's name sits in the bar between Back and the round buttons, and the
        # section starts right under it.
        bar = heading.bounding_box()
        back = page.locator(".page-head--editor .page-head__crumb").bounding_box()
        assert abs(_middle(bar) - _middle(back)) < 4
        assert bar["x"] >= back["x"] + back["width"]
        assert (
            bar["x"] + bar["width"]
            <= page.get_by_role("button", name="Deploy changes").bounding_box()["x"]
        )
        head = page.locator(".page-head--editor").bounding_box()
        assert head["y"] + head["height"] <= back["y"] + back["height"] + 60
        assert_mobile_page_fits(page)
        page.get_by_role("button", name="Back to Listing", exact=True).tap()
        page.wait_for_url("**/listings/take-a-hike")
        page.get_by_role("list", name="Sections").wait_for(state="visible")

    page.get_by_role("button", name="Deploy changes").tap()
    # The deploy screen's own address gives way to its run's as soon as that starts.
    page.wait_for_url(re.compile(r"/listings/deploy/[^/?]+\?listing=take-a-hike$"))


def test_the_section_rows_sit_flush_and_tight_as_the_prototype_drew_them(phone_page) -> None:
    """The rows touch, ruled off edge to edge in one card, and a row with no pictures under its
    summary is about 72px tall, as in the prototype."""
    page = phone_page
    _open_editor(page)
    sections = page.get_by_role("list", name="Sections")
    card = sections.bounding_box()
    # At one moment: a row grows when its summary's answer arrives.
    rows = sections.get_by_role("listitem").evaluate_all(
        "rows => rows.map(row => row.getBoundingClientRect().toJSON())"
    )
    for above, below in pairwise(rows):
        assert below["y"] == pytest.approx(above["y"] + above["height"], abs=1)
    for row in rows:
        assert row["x"] == pytest.approx(card["x"], abs=1)
        assert row["width"] == pytest.approx(card["width"], abs=1)
    pricing = sections.get_by_role("link", name=re.compile("^Pricing")).bounding_box()
    assert 64 <= pricing["height"] <= 76, pricing
    icon = sections.locator(".section-row__icon").first.bounding_box()
    assert icon["width"] == pytest.approx(36, abs=0.5)


def test_closing_a_section_returns_the_list_to_where_it_was(phone_page) -> None:
    """A section opens at its top, and its back returns the sections list to the scroll the
    seller left it at, not to the hero."""
    page = phone_page
    _open_editor(page)
    # The app's own memory, not the browser's history scroll, which a Home Screen app on iOS
    # doesn't keep reliably while the list re-renders.
    manual = "history.scrollRestoration = 'manual'"
    page.evaluate(manual)
    page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
    page.wait_for_timeout(300)
    left_at = page.evaluate("window.scrollY")
    assert left_at > 100

    page.get_by_role("link", name=re.compile("^Listing details")).tap()
    page.get_by_role("heading", name="Listing details").wait_for(state="visible")
    assert page.evaluate("window.scrollY") == 0
    # Scrolling the section is its own: the list keeps its place.
    page.evaluate("window.scrollTo(0, 200)")
    page.wait_for_timeout(300)
    page.get_by_role("button", name="Back to Listing", exact=True).tap()
    page.get_by_role("list", name="Sections").wait_for(state="visible")
    page.wait_for_function(f"Math.abs(window.scrollY - {left_at}) < 4", timeout=3000)

    # Not only the browser's own history scroll: after a reload inside the section, its back
    # replaces the address with the list's, and the app still remembers where the list was.
    page.get_by_role("link", name=re.compile("^Pricing")).tap()
    page.get_by_role("heading", name="Pricing").wait_for(state="visible")
    page.reload()
    page.get_by_role("heading", name="Pricing").wait_for(state="visible")
    page.evaluate(manual)
    page.get_by_role("button", name="Back to Listing", exact=True).tap()
    page.get_by_role("list", name="Sections").wait_for(state="visible")
    page.wait_for_function(f"Math.abs(window.scrollY - {left_at}) < 4", timeout=3000)


def test_variants_turns_a_colour_on_from_its_swatch(phone_page, workspace_root: Path) -> None:
    """Plan PR 5 and the seller's third round: the Variants section is a slideshow of the
    colours. A sideways swipe pages the colours, and only them; one tap on a swatch shows its
    colour and a second tap puts it on sale."""
    edit_listing(
        workspace_root,
        colors=["black", "ivory", "moss"],
        media=[{"template": "flat-lay-01", "colour": c} for c in ("black", "ivory", "moss")],
    )
    page = phone_page
    _open_editor(page)
    page.get_by_role("link", name=re.compile("^Variants")).tap()
    page.wait_for_url("**/listings/take-a-hike/variants")
    first = page.get_by_role("group", name="black, 1 of 4")
    first.wait_for(state="visible")

    box = first.bounding_box()
    y = box["y"] + box["height"] / 3
    swipe(page, (box["x"] + box["width"] - 30, y), (box["x"] + 30, y))
    slide = page.get_by_role("group", name="blue-jean, 2 of 4")
    slide.wait_for(state="visible")
    # The colours paged, not the section: the editor has no tab pager any more.
    assert page.url.endswith("/listings/take-a-hike/variants")
    assert page.get_by_text("2 / 4 · tap blue-jean again to put it on sale").is_visible()

    rail = page.get_by_role("group", name="Every colour")
    rail.get_by_role("button", name="moss, on sale").click()
    page.get_by_role("group", name="moss, 4 of 4").wait_for(state="visible")
    listing = workspace_root / "listings" / "take-a-hike" / "listing.yaml"
    assert read_workspace_yaml(listing)["colors"] == ["black", "ivory", "moss"]

    rail.get_by_role("button", name="blue-jean, not on sale").click()
    slide = page.get_by_role("group", name="blue-jean, 2 of 4")
    slide.wait_for(state="visible")
    assert page.get_by_text("2 / 4 · tap blue-jean again to put it on sale").is_visible()
    rail.get_by_role("button", name="blue-jean, not on sale").click()
    wait_for_listing(page, workspace_root, lambda d: "blue-jean" in d.get("colors", []))
    assert read_workspace_yaml(listing)["colors"] == ["black", "ivory", "moss", "blue-jean"]
    swatch = rail.get_by_role("button", name="blue-jean, on sale")
    assert swatch.get_attribute("aria-pressed") == "true"
    assert swatch.get_attribute("aria-current") == "true"
    assert page.get_by_text("2 / 4 · tap blue-jean again to take it off sale").is_visible()
    assert page.get_by_role("radio", name="On 4").is_visible()
    assert_mobile_page_fits(page)


def test_variants_filters_the_slides_and_rails_every_colour(
    phone_page, workspace_root: Path
) -> None:
    """The seller's review of the prototype: the slide fills its width under the filter with
    nothing over the photo, a grid of every colour sits under it, and the shirt comes right after
    it: the rail is the one colour picker, with no list of the colours on sale beside it."""
    edit_listing(
        workspace_root,
        colors=["black", "ivory"],
        media=[{"template": "flat-lay-01", "colour": c} for c in ("black", "ivory")],
    )
    page = phone_page
    _open_editor(page, "Variants")
    slide = page.get_by_role("group", name="black, 1 of 4")
    slide.wait_for(state="visible")
    picture = slide.get_by_role("img")
    page.wait_for_function(
        "(img) => img.complete && img.naturalWidth > 0", arg=picture.element_handle()
    )
    photo = picture.bounding_box()
    frame = slide.bounding_box()
    assert abs(photo["width"] - frame["width"]) < 2
    # The seller's phone review: no frosted bar naming the colour over the photo.
    assert slide.locator(".glass").count() == 0
    assert slide.get_by_text(re.compile("on sale", re.IGNORECASE)).count() == 0
    assert slide.get_by_role("switch").count() == 0

    rail = page.get_by_role("group", name="Every colour")
    # Seller review 5: a grid of every colour, nothing scrolled out of sight.
    assert rail.evaluate("r => r.scrollWidth <= r.clientWidth")
    edge = rail.bounding_box()
    for swatch in rail.get_by_role("button").all():
        box = swatch.bounding_box()
        assert edge["x"] <= box["x"]
        assert box["x"] + box["width"] <= edge["x"] + edge["width"]
    rail.get_by_role("button", name="moss, not on sale").click()
    page.get_by_role("group", name="moss, 4 of 4").wait_for(state="visible")

    page.get_by_role("radio", name="On 2").click()
    slide = page.get_by_role("group", name="ivory, 2 of 2")
    slide.wait_for(state="visible")
    assert rail.get_by_role("button").count() == 2

    assert page.get_by_role("group", name=re.compile("^On sale")).count() == 0
    shirt = page.get_by_label("Shirt").bounding_box()
    assert slide.bounding_box()["y"] < rail.bounding_box()["y"] < shirt["y"]
    assert_mobile_page_fits(page)


# Samples the slide every frame: where it is and whether its picture can paint yet.
_SAMPLE_SLIDE = """
() => {
  window.__slideFrames = [];
  const tick = () => {
    const zone = document.querySelector('[aria-roledescription="slide"]');
    const img = zone && zone.querySelector("img");
    if (img) {
      window.__slideFrames.push({
        label: zone.getAttribute("aria-label"),
        img,
        painted: img.complete && img.naturalWidth > 0,
        x: new DOMMatrix(getComputedStyle(zone).transform).m41,
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
"""


def test_a_variants_slide_slides_in_only_once_its_picture_can_paint(
    phone_page, workspace_root: Path
) -> None:
    """The seller's third round: moving from one colour to the next flickered. The slide's
    picture is one `<img>` whose `src` changes, and an image keeps painting its old picture until
    the new one decodes, so the old colour slid in and then turned into the new one. The slide
    now waits for its picture; the `<img>` stays the same element throughout."""
    edit_listing(
        workspace_root,
        colors=["black", "ivory", "moss"],
        media=[{"template": "flat-lay-01", "colour": c} for c in ("black", "ivory", "moss")],
    )
    page = phone_page
    _open_editor(page, "Variants")
    first = page.get_by_role("group", name="black, 1 of 4")
    first.wait_for(state="visible")
    page.wait_for_function(
        "(img) => img.complete && img.naturalWidth > 0",
        arg=first.get_by_role("img").element_handle(),
    )

    # A slow phone connection: every colour's picture takes a while to arrive.
    def slowly(route) -> None:
        time.sleep(0.3)
        route.continue_()

    page.route("**/scene-preview**", slowly)
    page.evaluate(_SAMPLE_SLIDE)

    box = first.bounding_box()
    y = box["y"] + box["height"] / 3
    swipe(page, (box["x"] + box["width"] - 30, y), (box["x"] + 30, y))
    page.get_by_role("group", name="blue-jean, 2 of 4").wait_for(state="visible")
    page.get_by_role("group", name="Every colour").get_by_role(
        "button", name="moss, on sale"
    ).click()
    page.get_by_role("group", name="moss, 4 of 4").wait_for(state="visible")
    page.wait_for_function(
        "() => { const f = window.__slideFrames.at(-1); return f.painted && f.x === 0 }"
    )

    report = page.evaluate(
        """() => {
          const frames = window.__slideFrames;
          return {
            elements: new Set(frames.map((f) => f.img)).size,
            labels: [...new Set(frames.map((f) => f.label))],
            slidingIn: frames.filter((f) => f.x > 1).length,
            oldPictureSliding: frames.filter((f) => f.x > 1 && !f.painted).length,
          };
        }"""
    )
    assert report["labels"] == ["black, 1 of 4", "blue-jean, 2 of 4", "moss, 4 of 4"]
    assert report["elements"] == 1
    assert report["slidingIn"] > 0
    assert report["oldPictureSliding"] == 0, report


def _slideshow(page):
    """The listing's Lightbox, from the hero on its page of sections (PR 1)."""
    _open_editor(page)
    page.get_by_role("button", name=re.compile("1 of 4. Open the slideshow")).click()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    return count


def _image_page(page):
    return page.get_by_role("dialog", name=re.compile(r"^Image \d+ of \d+$"))


def _open_image(page, label: str):
    """An image's page, from its row in the images list (plan P6)."""
    page.get_by_role("button", name=f"Open {label}", exact=True).tap()
    screen = _image_page(page)
    screen.wait_for(state="visible")
    return screen


def _ids(listing: Path) -> list[str]:
    media = read_workspace_yaml(listing)["media"]
    return [entry if isinstance(entry, str) else entry["id"] for entry in media]


def _saved(page, listing: Path, expected: list[str]) -> None:
    eventually(page, lambda: _ids(listing) == expected, f"the gallery saved as {expected}")


def test_the_images_list_stands_alone_and_its_image_page_leaves_reordering_to_it(
    phone_page,
) -> None:
    """The list has no preview pane and keeps Add media in a sheet; an image's page has no Place
    in the gallery card, since the list's handles reorder (seller review 4)."""
    page = phone_page
    _open_editor(page, "Listing images")
    page.get_by_role("list", name="Listing images").wait_for(state="visible")
    # No preview pane a scroll below the gallery: an image's page adjusts its picture in place.
    assert page.locator(".preview-pane").count() == 0
    assert not page.get_by_role("tab", name="Files", exact=True).is_visible()
    assert page.get_by_text("Drag ⋮⋮ to reorder", exact=False).count() == 0

    page.get_by_role("button", name="Add image").tap()
    sheet = page.get_by_role("dialog", name="Add media")
    sheet.get_by_role("tab", name="Files", exact=True).wait_for(state="visible")
    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="hidden")

    screen = _open_image(page, "Flat Lay 01 · Blue Jean")
    screen.get_by_role("region", name="Mockup template").wait_for(state="visible")
    assert screen.get_by_role("region", name="Place in the gallery").count() == 0
    assert screen.get_by_role("button", name="Move later").count() == 0
    assert_mobile_page_fits(page)


def _remove_button(row):
    return row.get_by_role("button", name=re.compile("^Remove "))


def _shown(remove) -> bool:
    """Whether a row's Remove is uncovered: its round actions drawn rather than see-through."""
    opacity: str = remove.evaluate("b => getComputedStyle(b.parentElement).opacity")
    return opacity == "1"


def _swipe_row_open(page, row) -> None:
    box = row.bounding_box()
    y = _middle(box)
    swipe(page, (box["x"] + box["width"] - 30, y), (box["x"] + 60, y))


def _assert_red(colour: str) -> None:
    red, green, blue = (int(n) for n in re.findall(r"\d+", colour)[:3])
    assert red > 120, colour
    assert max(green, blue) < 100, colour


def test_a_row_swiped_left_shows_its_remove_which_removes_it(
    phone_page, workspace_root: Path
) -> None:
    """Seller review 4: swipe a row left for a red Remove; one row is open at a time, and a
    tap elsewhere closes it."""
    page = phone_page
    _open_editor(page, "Listing images")
    second, third = _rows(page).nth(1), _rows(page).nth(2)
    third.get_by_role("button", name="Open Flat Lay 01 · Ivory").wait_for()
    remove = _remove_button(third)
    assert not _shown(remove)

    row = third.bounding_box()
    _swipe_row_open(page, third)
    eventually(page, lambda: _shown(remove), "the Remove showing")
    # Red, at the row's right, uncovered by the slid row.
    page.wait_for_timeout(400)
    drawn = remove.bounding_box()
    slid = third.get_by_role("button", name="Open Flat Lay 01 · Ivory").bounding_box()
    assert drawn["x"] + drawn["width"] <= row["x"] + row["width"] + 1
    assert slid["x"] + slid["width"] <= drawn["x"] + 2
    _assert_red(remove.locator("span").first.evaluate("s => getComputedStyle(s).backgroundColor"))

    # Swiping another row open closes this one, and a tap elsewhere closes that.
    _swipe_row_open(page, second)
    eventually(page, lambda: not _shown(remove), "the first row closing")
    eventually(page, lambda: _shown(_remove_button(second)), "the second row opening")
    page.get_by_role("heading", name="Listing images").click()
    eventually(page, lambda: not _shown(_remove_button(second)), "the second row closing")

    _swipe_row_open(page, third)
    eventually(page, lambda: _shown(remove), "the Remove showing again")
    remove.click()
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _colours(listing) == ["black", "blue-jean", "moss"], "removed")
    assert _rows(page).count() == 3
    assert_mobile_page_fits(page)


def test_a_rows_handle_still_drags_rather_than_opening_its_remove(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    _open_editor(page, "Listing images")
    start = _centre(_handle(page, 2))
    first = _rows(page).nth(0).bounding_box()
    _drag(page, start, (start[0] + 120, _middle(first) - first["height"] / 2), hold_ms=100)
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _colours(listing)[0] == "ivory", "the drag")
    for row in range(4):
        assert not _shown(_remove_button(_rows(page).nth(row)))


def test_image_rows_read_as_words_with_their_chips_on_one_short_line(phone_page) -> None:
    """Seller review: readable names in the body font, chips small and on one line."""
    page = phone_page
    _open_editor(page, "Listing images")
    first = _rows(page).first
    first.get_by_role("button", name="Open Flat Lay 01 · Black", exact=True).wait_for()
    name = first.get_by_text("Flat Lay 01 · Black", exact=True)
    assert "Zilla Slab" not in name.evaluate("el => getComputedStyle(el).fontFamily")
    chips = first.locator(".chip")
    tops = {round(chip.bounding_box()["y"]) for chip in chips.all()}
    assert len(tops) == 1
    assert first.bounding_box()["height"] < 90
    assert_mobile_page_fits(page)


def test_a_tap_on_the_picture_opens_the_lightbox_at_the_image(phone_page) -> None:
    """Seller review 4: no Full screen button; the picture itself opens the slideshow."""
    page = phone_page
    _open_editor(page, "Listing images")
    screen = _open_image(page, "Flat Lay 01 · Ivory")
    assert screen.get_by_role("button", name="Full screen").count() == 0
    screen.get_by_role("img", name="Flat Lay 01 · Ivory").tap()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    assert count.inner_text() == "3 / 4"
    swipe(page, (195, 300), (195, 700))
    page.locator(".lightbox").wait_for(state="detached")
    assert screen.is_visible()


def test_the_lightbox_swipes_between_images_and_down_to_close(phone_page) -> None:
    page = phone_page
    count = _slideshow(page)
    assert count.inner_text() == "1 / 4"

    swipe(page, (330, 450), (60, 450))
    page.wait_for_timeout(400)
    assert count.inner_text() == "2 / 4"
    swipe(page, (60, 450), (330, 450))
    page.wait_for_timeout(400)
    assert count.inner_text() == "1 / 4"

    swipe(page, (195, 300), (195, 700))
    page.locator(".lightbox").wait_for(state="detached")


def test_a_pinch_zoomed_lightbox_pans_rather_than_paging_or_closing(phone_page) -> None:
    page = phone_page
    count = _slideshow(page)

    session = page.context.new_cdp_session(page)
    try:
        session.send("Emulation.setPageScaleFactor", {"pageScaleFactor": 2.5})
        page.wait_for_function("() => visualViewport.scale > 2")
        swipe(page, (330, 450), (60, 450))
        page.wait_for_timeout(400)
        # The finger panned the zoomed view instead of turning the page.
        assert page.evaluate("visualViewport.offsetLeft") > 50
        assert count.inner_text() == "1 / 4"
        page.evaluate("window.scrollTo(0, 0)")
        swipe(page, (195, 300), (195, 700))
        page.wait_for_timeout(400)
        assert page.locator(".lightbox").count() == 1

        # Zoomed out again, the swipes work as before.
        session.send("Emulation.setPageScaleFactor", {"pageScaleFactor": 1})
        page.wait_for_function("() => visualViewport.scale === 1")
        swipe(page, (330, 450), (60, 450))
        page.wait_for_timeout(400)
        assert count.inner_text() == "2 / 4"
    finally:
        session.detach()


def test_details_fields_are_full_width_under_their_labels(phone_page) -> None:
    page = phone_page
    _open_editor(page, "Listing details")
    title = page.locator("#details-title").bounding_box()
    field = page.locator(".field:has(#details-title)").bounding_box()
    assert title["width"] == pytest.approx(field["width"], abs=2)
    count = page.locator(".field:has(#details-title) .field__count").bounding_box()
    assert count["y"] + count["height"] <= title["y"]

    brief = page.locator("#details-brief").bounding_box()
    ai = page.locator(".seo-ai-mode-anchor").bounding_box()
    assert ai["y"] >= brief["y"] + brief["height"]
    assert_mobile_page_fits(page)


def _assert_grows_to_fit(page, box) -> None:
    """Six lines show whole; forty stop at about twelve lines and scroll inside the box."""
    box.fill("\n".join(f"Line {n}" for n in range(6)))
    sizes = box.evaluate("b => ({client: b.clientHeight, scroll: b.scrollHeight})")
    assert sizes["scroll"] <= sizes["client"] + 1, sizes
    line = box.evaluate("b => parseFloat(getComputedStyle(b).lineHeight)")
    assert sizes["client"] >= 6 * line, (sizes, line)

    box.fill("\n".join(f"Line {n}" for n in range(40)))
    sizes = box.evaluate("b => ({client: b.clientHeight, scroll: b.scrollHeight})")
    assert 11 * line <= sizes["client"] <= 13.5 * line, (sizes, line)
    assert sizes["scroll"] > sizes["client"], sizes


def test_the_brief_and_the_description_lead_grow_to_fit_their_text(phone_page) -> None:
    page = phone_page
    _open_editor(page, "Listing details")
    for field in ("#details-brief", "#details-description-lead"):
        _assert_grows_to_fit(page, page.locator(field))
    assert_mobile_page_fits(page)


def test_the_style_brief_grows_to_fit_its_text(phone_page, workspace_root: Path) -> None:
    edit_listing(workspace_root, kind="custom", design={}, custom={"brief": "A woodcut."})
    page = phone_page
    page.goto(f"{page.url.rstrip('/')}/listings/take-a-hike/customisation")
    brief = page.get_by_label("Style brief")
    brief.wait_for(state="visible")
    _assert_grows_to_fit(page, brief)
    assert_mobile_page_fits(page)


def test_a_failed_action_from_the_more_sheet_shows_under_the_head(phone_page) -> None:
    page = phone_page

    def refuse_delete(route) -> None:
        if route.request.method == "DELETE":
            route.fulfill(status=500, json={"detail": "no"})
        else:
            route.fallback()

    page.route("**/api/listings/take-a-hike", refuse_delete)
    _open_editor(page)
    page.get_by_role("button", name="More actions").tap()
    sheet = page.get_by_role("dialog", name="take-a-hike", exact=True)
    sheet.locator(".btn-quiet--danger").tap()
    sheet.wait_for(state="hidden")
    confirm = page.get_by_role("dialog")
    confirm.get_by_role("button").filter(has_text="elet").last.tap()

    alert = page.get_by_role("alert").filter(has_text="Could not")
    alert.wait_for(state="visible")
    head = page.locator(".page-head--editor").bounding_box()
    box = alert.bounding_box()
    assert box["y"] >= head["y"] + head["height"] - 1
    assert box["y"] + box["height"] <= page.viewport_size["height"]


def test_fix_opens_its_section_at_the_top(phone_page) -> None:
    page = phone_page
    page.goto(f"{page.url.rstrip('/')}/listings/new")
    page.locator(".issues").wait_for(state="visible")
    page.get_by_role("button", name="Show").tap()
    page.locator(".issue__fix", has_text="Fix").last.tap()

    page.wait_for_url("**/listings/new/details")
    page.get_by_role("heading", name="Listing details").wait_for(state="visible")
    assert page.evaluate("window.scrollY") == 0
    assert_mobile_page_fits(page)


def test_the_sections_and_their_issue_counts_fit_a_320px_screen(
    browser_type, calibrator_server: str
) -> None:
    context = browser_type.new_context(
        **{**PHONE_CONTEXT, "viewport": {"width": 320, "height": 568}}
    )
    try:
        page = context.new_page()
        page.goto(f"{calibrator_server}/listings/new")
        rows = page.get_by_role("list", name="Sections").get_by_role("link")
        rows.first.wait_for(state="visible")
        page.evaluate("async () => { await document.fonts.ready }")
        assert page.locator(".section-row .tab-badge").count() >= 2
        for row in rows.all():
            box = row.bounding_box()
            assert box["x"] >= 0
            assert box["x"] + box["width"] <= 320
        assert_mobile_page_fits(page)
    finally:
        context.close()


def test_adjust_position_shows_on_a_template_whose_photos_kept_an_older_name(
    phone_page, workspace_root: Path
) -> None:
    """Seller review 4: cc1717-folded-with-hat-and-leaf's photos are still named
    cc1717-folded-hat-and-leaf-<colour>.png, which the server finds by the colour's trailing
    segments; the image page must too, or it drops Adjust position. Shared files and the video
    come first, as on the seller's listing."""
    folded = workspace_root / "mockup-templates" / "folded-with-hat"
    shutil.copytree(workspace_root / "mockup-templates" / "flat-lay-01", folded)
    for photo in folded.glob("*.png"):
        photo.rename(folded / f"folded-hat-{photo.name}")
    (workspace_root / "common-media").mkdir()
    shutil.copy(_VIDEO, workspace_root / "common-media" / "size-guide.mp4")
    shutil.copy(folded / "folded-hat-black.png", workspace_root / "common-media" / "info.png")
    mockup = {"id": "folded-with-hat-black", "template": "folded-with-hat", "colour": "black"}
    edit_listing(
        workspace_root,
        media=["common-media/info.png", "common-media/size-guide.mp4", mockup],
    )
    page = phone_page
    _open_editor(page, "Listing images")
    screen = _open_image(page, "Folded With Hat · Black")
    card = screen.get_by_role("region", name="Mockup template")
    card.get_by_role("button", name="Adjust position").tap()
    screen.get_by_role(
        "button", name="Design position — drag to move, arrow keys to nudge"
    ).wait_for(state="visible")
    card.get_by_role("button", name="Done").wait_for(state="visible")


_LISTING = Path("listings") / "take-a-hike"
_VIDEO = Path(__file__).parent.parent / "fixtures" / "video" / "valid-3s-512.mp4"


def _long_gallery(root: Path, files: int) -> list[str]:
    """The four mockups with a shared video second and ``files`` of the listing's own
    pictures after them, as the gallery's ids."""
    (root / "common-media").mkdir()
    shutil.copy(_VIDEO, root / "common-media" / "size-guide.mp4")
    black = root / "mockup-templates" / "flat-lay-01" / "black.png"
    own = [f"./detail-{n}.png" for n in range(1, files + 1)]
    for name in own:
        shutil.copy(black, root / _LISTING / name[2:])
    mockups = [
        {"id": f"flat-lay-01-{c}", "template": "flat-lay-01", "colour": c}
        for c in ("black", "blue-jean", "ivory", "moss")
    ]
    edit_listing(root, media=[mockups[0], "common-media/size-guide.mp4", *mockups[1:], *own])
    return _ids(root / _LISTING / "listing.yaml")


def _rows(page):
    return page.get_by_role("list", name="Listing images").get_by_role("listitem")


def _handle(page, index: int):
    return _rows(page).nth(index).get_by_title("Drag to reorder")


def _drag(page, start: tuple[float, float], end: tuple[float, float], hold_ms: int = 0) -> None:
    """One finger on a handle, dragged to ``end`` and held there ``hold_ms`` before lifting."""
    session = page.context.new_cdp_session(page)
    try:
        (x0, y0), (x1, y1) = start, end
        touch = "Input.dispatchTouchEvent"
        session.send(touch, {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0}]})
        for step in range(1, 21):
            t = step / 20
            point = {"x": x0 + (x1 - x0) * t, "y": y0 + (y1 - y0) * t}
            session.send(touch, {"type": "touchMove", "touchPoints": [point]})
            page.wait_for_timeout(16)
        page.wait_for_timeout(hold_ms)
        session.send(touch, {"type": "touchEnd", "touchPoints": []})
    finally:
        session.detach()


def _centre(locator) -> tuple[float, float]:
    box = locator.bounding_box()
    return box["x"] + box["width"] / 2, _middle(box)


def test_a_handle_drags_image_seven_to_the_front_and_the_video_stays_second(
    phone_page, workspace_root: Path
) -> None:
    """Plan P7: the handle drag, and the gallery's rule that Etsy's featured video is second."""
    page = phone_page
    ids = _long_gallery(workspace_root, files=2)
    _open_editor(page, "Listing images")
    # The video has a lock, not a handle.
    _rows(page).nth(1).get_by_title("The video stays second").wait_for(state="visible")
    assert _rows(page).nth(1).get_by_title("Drag to reorder").count() == 0
    # A dark round ▶ bottom left on the video's picture says it is a video.
    picture = _rows(page).nth(1).locator(".video-mark").locator("..").bounding_box()
    mark = _rows(page).nth(1).locator(".video-mark").bounding_box()
    assert mark["width"] == mark["height"] == 20
    assert mark["x"] - picture["x"] < 5
    assert picture["y"] + picture["height"] - (mark["y"] + mark["height"]) < 5
    assert _rows(page).nth(0).locator(".video-mark").count() == 0

    _handle(page, 6).scroll_into_view_if_needed()
    # Clear of the screen's edges, where a drag scrolls the page: further on a busy machine.
    page.evaluate("scrollBy(0, 100)")
    start = _centre(_handle(page, 6))
    first = _rows(page).nth(0).bounding_box()
    # The dragged row's centre goes above the first row's: it lands first.
    lift = _middle(first) - start[1] - first["height"] / 2
    _drag(page, start, (start[0], start[1] + lift), hold_ms=100)

    _saved(page, workspace_root / _LISTING / "listing.yaml", [ids[6], ids[1], *ids[0:1], *ids[2:6]])
    assert "Etsy thumbnail" in (_rows(page).nth(0).text_content() or "")
    assert "Featured · shown 2nd" in (_rows(page).nth(1).text_content() or "")


def test_a_drag_at_the_screens_edge_scrolls_the_list(phone_page, workspace_root: Path) -> None:
    page = phone_page
    ids = _long_gallery(workspace_root, files=10)
    _open_editor(page, "Listing images")
    last = len(ids) - 1
    _handle(page, last).scroll_into_view_if_needed()
    page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
    page.wait_for_timeout(300)
    bottom = page.evaluate("window.scrollY")
    assert bottom > 200

    start = _centre(_handle(page, last))
    # Held at the top edge, the page scrolls under the finger, a few pixels a frame.
    _drag(page, start, (start[0], 20), hold_ms=1200)
    assert page.evaluate("window.scrollY") < bottom - 200

    listing = workspace_root / _LISTING / "listing.yaml"
    moved = eventually(page, lambda: (now := _ids(listing)) != ids and now, "the drop")
    assert moved.index(ids[last]) < last - 3
    assert moved[1] == ids[1]


_FLAT_LAY = [f"flat-lay-01-{c}" for c in ("black", "blue-jean", "ivory", "moss")]


def _second_colour_template(root: Path) -> None:
    """fence-02, a colour template with flat-lay-01's photos."""
    templates = root / "mockup-templates"
    shutil.copytree(templates / "flat-lay-01", templates / "fence-02")


def _swatches_from(root: Path, template: str) -> None:
    listing = root / _LISTING / "listing.yaml"
    edit_listing(root, etsy={**read_workspace_yaml(listing)["etsy"], "variation_images": template})


def _swatch_template(listing: Path) -> str | None:
    return read_workspace_yaml(listing)["etsy"].get("variation_images")


def _swatch_rows(page) -> list[bool]:
    rows = _rows(page)
    return ["Swatch" in (rows.nth(i).text_content() or "") for i in range(rows.count())]


def _swatch_picker(page):
    return page.get_by_role("dialog", name="Choose a swatch template")


def test_enabling_colour_swatches_picks_a_template_and_lists_its_new_photos(
    phone_page, workspace_root: Path
) -> None:
    """Seller review: tap a colour template and it's done, back on the list with a ◆ row for
    each colour it adds."""
    _second_colour_template(workspace_root)
    page = phone_page
    _open_editor(page, "Listing images")
    page.get_by_role("button", name=re.compile("Enable colour swatches")).tap()
    picker = _swatch_picker(page)
    picker.get_by_text("fence-02", exact=True).tap()
    picker.wait_for(state="hidden")

    page.get_by_text("Colour swatches · Fence 02").wait_for(state="visible")
    page.get_by_text("4 photos", exact=True).wait_for(state="visible")
    assert _swatch_rows(page) == [False] * 4 + [True] * 4
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _swatch_template(listing) == "fence-02", "the swatch template")
    eventually(page, lambda: len(_ids(listing)) == 8, "the four swatch photos")
    assert_mobile_page_fits(page)


def test_the_swatch_picker_lists_colour_templates_and_dims_one_that_wont_fit(
    phone_page, workspace_root: Path
) -> None:
    """Colour (matrix) templates only; one that needs more places than the gallery has left is
    dimmed with the count, and a tap on it does nothing."""
    _second_colour_template(workspace_root)
    _long_gallery(workspace_root, 15)
    page = phone_page
    _open_editor(page, "Listing images")
    page.get_by_role("button", name=re.compile("Enable colour swatches")).tap()
    picker = _swatch_picker(page)
    picker.get_by_text("flat-lay-01", exact=True).wait_for(state="visible")
    assert picker.get_by_text("colour-chart-01").count() == 0
    picker.get_by_text("needs 4 places, 1 left").wait_for(state="visible")
    picker.get_by_text("fence-02", exact=True).tap()
    assert picker.is_visible()

    picker.get_by_text("flat-lay-01", exact=True).tap()
    picker.wait_for(state="hidden")
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _swatch_template(listing) == "flat-lay-01", "the swatch template")


def test_a_swatch_photos_page_locks_its_colour(phone_page, workspace_root: Path) -> None:
    """Seller review: a swatch photo stays its colour, and no image page shows the swatch
    switch."""
    _swatches_from(workspace_root, "flat-lay-01")
    page = phone_page
    _open_editor(page, "Listing images")
    screen = _open_image(page, "Flat Lay 01 · Black")
    card = screen.get_by_role("region", name="Mockup template")
    card.get_by_text("A colour swatch stays black").wait_for(state="visible")
    assert card.get_by_role("radio", name="black").is_disabled()
    assert card.get_by_role("radio", name="moss").count() == 0
    assert card.get_by_role("switch").count() == 0
    assert_mobile_page_fits(page)


def test_change_template_replaces_the_swatch_photos(phone_page, workspace_root: Path) -> None:
    """The ⋯'s Change template opens the same picker; the old template's photos go and the new
    one's come in."""
    _second_colour_template(workspace_root)
    _swatches_from(workspace_root, "flat-lay-01")
    page = phone_page
    _open_editor(page, "Listing images")
    page.get_by_role("button", name="Colour swatch actions").tap()
    page.get_by_role("button", name="Change template").tap()
    picker = _swatch_picker(page)
    picker.get_by_text("In use").wait_for(state="visible")
    picker.get_by_text("fence-02", exact=True).tap()
    picker.wait_for(state="hidden")

    page.get_by_text("Colour swatches · Fence 02").wait_for(state="visible")
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _swatch_template(listing) == "fence-02", "the new swatch template")
    eventually(
        page,
        lambda: (
            {entry["template"] for entry in read_workspace_yaml(listing)["media"]} == {"fence-02"}
        ),
        "flat-lay-01's photos replaced",
    )
    assert _swatch_rows(page) == [True] * 4


def test_turning_colour_swatches_off_keeps_the_photos(phone_page, workspace_root: Path) -> None:
    _swatches_from(workspace_root, "flat-lay-01")
    page = phone_page
    _open_editor(page, "Listing images")
    assert _swatch_rows(page) == [True] * 4
    page.get_by_role("button", name="Colour swatch actions").tap()
    page.get_by_role("button", name="Turn off colour swatches").tap()

    page.get_by_role("button", name=re.compile("Enable colour swatches")).wait_for(state="visible")
    assert _swatch_rows(page) == [False] * 4
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _swatch_template(listing) is None, "swatches off")
    assert _ids(listing) == _FLAT_LAY


_THREE = [
    {"id": f"flat-lay-01-{colour}", "template": "flat-lay-01", "colour": colour}
    for colour in ("black", "blue-jean", "ivory")
]


def test_an_image_pages_colour_changes_that_image_in_its_place(
    phone_page, workspace_root: Path
) -> None:
    """Seller review 3: one colour picked, a tap recolours the image, adding and removing none."""
    edit_listing(workspace_root, media=_THREE)
    page = phone_page
    _open_editor(page, "Listing images")
    screen = _open_image(page, "Flat Lay 01 · Ivory")
    colour = screen.get_by_role("radiogroup", name="Colour")
    assert colour.get_by_role("radio", name="ivory").get_attribute("aria-checked") == "true"
    assert colour.get_by_role("radio", name="black, already in the gallery").is_disabled()

    colour.get_by_role("radio", name="moss").tap()
    screen.get_by_role("heading", name="Flat Lay 01 · Moss").wait_for(state="visible")
    assert colour.get_by_role("radio", name="moss").get_attribute("aria-checked") == "true"
    page.get_by_role("dialog", name="Image 3 of 3").wait_for(state="visible")
    assert page.url.endswith("/images/flat-lay-01-ivory")
    eventually(
        page,
        lambda: "colour=moss" in (screen.locator("img").first.get_attribute("src") or ""),
        "the hero on moss",
    )
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _colours(listing) == ["black", "blue-jean", "moss"], "recoloured")
    assert _ids(listing) == [entry["id"] for entry in _THREE]
    assert_mobile_page_fits(page)


def test_a_mockup_template_opens_a_preview_whose_add_puts_one_image_in_the_gallery(
    phone_page, workspace_root: Path
) -> None:
    """Seller review 3: pick a template, see it on a colour, then add that one image."""
    edit_listing(workspace_root, media=_THREE)
    page = phone_page
    _open_editor(page, "Listing images")
    page.get_by_role("button", name="Add image").tap()
    sheet = page.get_by_role("dialog", name="Add media")
    sheet.get_by_text("flat-lay-01", exact=True).tap()

    add = page.get_by_role("dialog", name="Add image")
    add.wait_for(state="visible")
    page.wait_for_url("**/images/+flat-lay-01")
    assert not sheet.is_visible()
    add.get_by_role("heading", name="Flat Lay 01 · Moss").wait_for(state="visible")
    assert add.get_by_role("radio", name="moss").get_attribute("aria-checked") == "true"
    assert add.get_by_role("radio", name="ivory, already in the gallery").is_disabled()
    assert "colour=moss" in (add.locator("img").first.get_attribute("src") or "")
    assert_mobile_page_fits(page)

    add.get_by_role("button", name="Add to gallery").tap()
    page.get_by_role("dialog", name="Image 4 of 4").wait_for(state="visible")
    page.wait_for_url("**/images/@4")
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _colours(listing) == ["black", "blue-jean", "ivory", "moss"], "added")
    screen = _image_page(page)
    screen.get_by_role("button", name="Back to Images").tap()
    screen.wait_for(state="hidden")
    page.wait_for_url("**/listings/take-a-hike/images")
    assert _rows(page).count() == 4


def _swipe_picture(page, screen, *, leftwards: bool = True) -> None:
    """A sideways swipe across the middle of the image page's picture."""
    box = screen.locator("img").first.bounding_box()
    y = box["y"] + box["height"] / 2
    left, right = box["x"] + 40, box["x"] + box["width"] - 40
    swipe(page, (right, y) if leftwards else (left, y), (left, y) if leftwards else (right, y))


def test_an_image_page_swipes_through_the_gallery_and_goes_back_with_images(phone_page) -> None:
    """Seller review 4: no ‹ › in the head; the picture swipes, and ⋯ sits top right."""
    page = phone_page
    _open_editor(page)
    page.get_by_role("link", name=re.compile("^Listing images")).tap()
    page.wait_for_url("**/listings/take-a-hike/images")
    _open_image(page, "Flat Lay 01 · Black")
    assert page.url.endswith("/images/flat-lay-01-black")
    screen = _image_page(page)
    assert screen.get_by_role("button", name="Next image").count() == 0
    assert screen.get_by_role("button", name="Previous image").count() == 0

    # The head is a section's: round 40px Back, the title, then the round ⋯, all on one line.
    back, title, more = (
        screen.get_by_role("button", name="Back to Images").bounding_box(),
        screen.get_by_role("heading", name="Image 1 of 4").bounding_box(),
        screen.get_by_role("button", name="More actions").bounding_box(),
    )
    for button in (back, more):
        assert button["width"] == button["height"] == 40
        assert abs(_middle(button) - _middle(back)) < 2
    assert abs(_middle(title) - _middle(back)) < 4
    assert back["x"] + 40 <= title["x"]
    assert title["x"] + title["width"] <= more["x"]
    assert more["x"] + more["width"] > page.viewport_size["width"] - 20

    # Past the first image the picture resists and stays.
    _swipe_picture(page, screen, leftwards=False)
    page.wait_for_timeout(400)
    page.get_by_role("dialog", name="Image 1 of 4").wait_for(state="visible")
    _swipe_picture(page, screen)
    page.get_by_role("dialog", name="Image 2 of 4").wait_for(state="visible")
    page.wait_for_url("**/images/flat-lay-01-blue-jean")
    screen.get_by_role("heading", name="Flat Lay 01 · Blue Jean").wait_for(state="visible")
    page.wait_for_timeout(300)
    _swipe_picture(page, screen)
    page.get_by_role("dialog", name="Image 3 of 4").wait_for(state="visible")
    page.wait_for_timeout(300)
    _swipe_picture(page, screen, leftwards=False)
    page.get_by_role("dialog", name="Image 2 of 4").wait_for(state="visible")
    # A vertical drag scrolls the page and stays on the image.
    swipe(page, (195, 600), (195, 300))
    page.wait_for_timeout(300)
    page.get_by_role("dialog", name="Image 2 of 4").wait_for(state="visible")
    swipe(page, (195, 300), (195, 600))

    # Swipes replace the address, so Images is one step back to the list, and the next leaves.
    screen.get_by_role("button", name="Back to Images").click()
    screen.wait_for(state="hidden")
    page.wait_for_url("**/listings/take-a-hike/images")
    page.get_by_role("list", name="Listing images").wait_for(state="visible")
    page.go_back()
    page.wait_for_url("**/listings/take-a-hike")


def test_an_image_pages_more_removes_the_image(phone_page, workspace_root: Path) -> None:
    """Seller review 4: ⋯ → Remove image, red like a section's Delete; the page closes."""
    page = phone_page
    _open_editor(page, "Listing images")
    screen = _open_image(page, "Flat Lay 01 · Ivory")
    assert screen.get_by_role("button", name="Remove image").count() == 0
    screen.get_by_role("button", name="More actions").tap()
    menu = page.get_by_role("dialog", name="Flat Lay 01 · Ivory")
    remove = menu.get_by_role("button", name="Remove image")
    remove.wait_for(state="visible")
    _assert_red(remove.evaluate("b => getComputedStyle(b).color"))
    remove.tap()

    screen.wait_for(state="hidden")
    page.wait_for_url("**/listings/take-a-hike/images")
    listing = workspace_root / _LISTING / "listing.yaml"
    eventually(page, lambda: _colours(listing) == ["black", "blue-jean", "moss"], "removed")
    assert _rows(page).count() == 3
    # Neither the page nor its ⋯ left an entry behind: Back leaves the list.
    page.go_back()
    page.wait_for_url(lambda url: "/listings/" not in url)


def test_edit_from_the_slideshow_comes_back_to_the_picture_it_was_swiped_to(
    phone_page,
) -> None:
    """Plan PR 4: the Lightbox's Edit opens the image's page, whose picture swipes to the next
    image; Slideshow comes back to that one, and the phone's Back steps page, slideshow, list."""
    page = phone_page
    _open_editor(page)
    page.get_by_role("button", name=re.compile("Open the slideshow")).tap()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    page.get_by_role("button", name="Next preview").tap()
    assert count.inner_text() == "2 / 4"

    page.get_by_role("button", name="Edit", exact=True).tap()
    page.wait_for_url("**/listings/take-a-hike/images/flat-lay-01-blue-jean")
    image = page.get_by_role("dialog", name="Image 2 of 4")
    image.wait_for(state="visible")
    _swipe_picture(page, image)
    image = page.get_by_role("dialog", name="Image 3 of 4")
    image.wait_for(state="visible")
    page.wait_for_url("**/listings/take-a-hike/images/flat-lay-01-ivory")

    image.get_by_role("button", name="Back to Slideshow").click()
    page.wait_for_url("**/listings/take-a-hike")
    slideshow = page.get_by_role("dialog", name=re.compile(r"ivory, preview 3 of 4"))
    slideshow.wait_for(state="visible")

    # The phone's Back: from the page to the slideshow, then from the slideshow to the list.
    page.get_by_role("button", name="Edit", exact=True).click()
    page.get_by_role("dialog", name="Image 3 of 4").wait_for(state="visible")
    page.go_back()
    slideshow.wait_for(state="visible")
    page.go_back()
    page.locator(".lightbox").wait_for(state="detached")
    assert page.url.endswith("/listings/take-a-hike")
    page.get_by_role("list", name="Sections").wait_for(state="visible")


def test_a_new_listing_starts_with_every_colour_off(phone_page, workspace_root: Path) -> None:
    """The seller's fourth round: "a new listing should start with all colors off". Picking
    its shirt switches none on: Variants shows every colour, none of them on sale."""
    page = phone_page
    page.goto(f"{page.url.rstrip('/')}/listings")
    page.get_by_role("heading", name="Listings").wait_for(state="visible")
    page.get_by_role("button", name="More actions").click()
    page.get_by_role("dialog", name="Listings").get_by_text("New listing").click()
    page.get_by_label("Listing name").fill("wildflower-crew")
    page.get_by_label("Listing name").press("Enter")
    page.wait_for_url("**/listings/wildflower-crew")

    page.get_by_role("link", name=re.compile("^Variants")).click()
    page.wait_for_url("**/listings/wildflower-crew/variants")
    page.get_by_label("Shirt").select_option("comfort-colors-1717")
    written = wait_for_listing(
        page,
        workspace_root,
        lambda d: d.get("garment_profile") == "comfort-colors-1717",
        "wildflower-crew",
    )

    assert written["colors"] == []
    assert written["media"] == []
    rail = page.get_by_role("group", name="Every colour")
    rail.get_by_role("button", name="black, not on sale").wait_for(state="visible")
    assert rail.get_by_role("button", name=re.compile(", on sale$")).count() == 0
    assert rail.get_by_role("button", name=re.compile(", not on sale$")).count() > 1
    assert_mobile_page_fits(page)
