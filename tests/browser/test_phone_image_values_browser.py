"""An image's values on a phone, through the built SPA: the Values sheet, from the image's
page, changes a copy's variables, the listing fields the image uses and a custom listing's
sample, and the gallery shows the new picture."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest

from tests.support.browser import eventually, listing_yaml, open_listing, origin, proof_ink
from tests.support.builders import FIXTURE_LISTING, edit_listing, offline_context, write_sample
from tests.support.layer_doubles import answer
from tests.support.layer_editor import (
    ENTRY,
    LABEL,
    add_layers,
    image_tile,
    open_images,
    saved_layers,
    write_layers,
)
from tests.support.mobile import assert_mobile_page_fits, swipe

pytestmark = [pytest.mark.browser, pytest.mark.usefixtures("editor_fonts")]

AT = "2026-12-01T10:00:00Z"
BARE = "flat-lay-01 · black"
BADGE = {
    "name": "Round badge",
    "size": [300, 300],
    "variables": {
        "top": {"label": "Top line", "kind": "text", "default": "Made for"},
        "colour": {"label": "Badge colour", "kind": "colour", "default": "#7a4fd6"},
        "icon": {"label": "Icon", "kind": "image", "default": "sticker:fluent/paw_prints"},
        "font": {"label": "Font", "kind": "font", "default": "Montserrat"},
        "tilt": {"label": "Icon tilt", "kind": "number", "default": 0},
        "show_icon": {"label": "Show icon", "kind": "visible", "default": True},
    },
    "elements": [
        {"id": "disc", "type": "shape", "shape": "ellipse", "x": 150, "y": 150,
         "width": 300, "height": 300, "fill": "{var.colour}"},
        {"id": "icon", "type": "image", "src": "{var.icon}", "x": 150, "y": 190, "width": 110,
         "height": 110, "rotation": "{var.tilt}", "visible": "{var.show_icon}"},
        {"id": "top", "type": "text", "text": "{var.top}", "x": 150, "y": 90, "width": 260,
         "fontSize": 40, "fontFamily": "{var.font}", "fill": "#ffffff"},
    ],
}  # fmt: skip
COPY = {"id": "inst_1", "type": "component", "component": "round-badge", "x": 240, "y": 380}
TAGLINE = {"id": "el_text", "type": "text", "text": "{listing.field.tagline}", "x": 240, "y": 120,
           "width": 420, "fontSize": 48, "fill": "#1d1a16"}  # fmt: skip
CUSTOM = {
    "brief": "A woodcut badge of {name}.",
    "questions": [{"id": "name", "type": "text", "label": "Pet name", "fills": "name"}],
    "proofs": [{"model": "gpt-image-2"}],
}


@pytest.fixture
def app_options() -> dict[str, Any]:
    return {"context_factory": offline_context}


def _values(root: Path) -> dict[str, Any]:
    layers = saved_layers(root)
    values: dict[str, Any] = next(x for x in layers if x["id"] == "inst_1").get("values", {})
    return values


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """The fixture listing whose ivory mockup holds a Round badge copy and a text reading the
    Tagline field; its other mockups hold no layers."""
    fields = {
        "tagline": {"label": "Tagline", "kind": "text", "value": "Dog people"},
        "unused": {"label": "Not on this image", "kind": "text", "value": "Elsewhere"},
    }
    add_layers(workspace_root, BADGE, [COPY, TAGLINE], fields=fields)
    return workspace_root


def _make_custom(root: Path) -> None:
    write_sample(root, "s1", label="Frenchie", proofs={"v1": (AT, (200, 40, 40))})
    write_sample(root, "s2", label="Golden", proofs={"v1": (AT, (40, 40, 200))})
    media = listing_yaml(root)["media"]
    for entry in media:
        entry["sample"] = {"id": "s1", "proof": "v1"}
    edit_listing(root, kind="custom", custom=CUSTOM, media=media)


def _picture(page, label: str = LABEL) -> str:
    """The tile's decoded picture, or nothing while it loads."""
    drawn: str = (
        image_tile(page, label)
        .locator("img")
        .first.evaluate(
            """img => {
            if (!img.complete || img.naturalWidth === 0) return "";
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            canvas.getContext("2d").drawImage(img, 0, 0);
            return canvas.toDataURL();
        }"""
        )
    )
    return drawn


def _risen(sheet) -> None:
    sheet.locator(".phone-sheet__box").evaluate(
        "el => Promise.all(el.getAnimations().map(a => a.finished))"
    )


def _image_page(page):
    return page.get_by_role("dialog", name=re.compile(r"^Image \d+ of \d+$"))


def _open_page(page, label: str = LABEL):
    """The image's page, from its row, after closing another image's page if one is open."""
    screen = _image_page(page)
    if screen.count() and screen.get_by_role("heading", name=label, exact=True).count() == 0:
        screen.get_by_role("button", name="Images").tap()
        screen.wait_for(state="hidden")
    if screen.count() == 0:
        page.get_by_role("button", name=f"Open {label}", exact=True).tap()
    screen.get_by_role("heading", name=label, exact=True).wait_for(state="visible")
    return screen


def _open_values(page, label: str = LABEL):
    """The Values sheet, from the Layers card on the image's page (plan P6)."""
    _open_page(page, label).get_by_role("button", name=f"Values for {label}").tap()
    sheet = page.get_by_role("dialog", name=f"Values for {label}")
    sheet.wait_for(state="visible")
    _risen(sheet)
    return sheet


def _fits(page, sheet) -> None:
    """Nothing in the sheet runs off the side of the screen."""
    wide = sheet.evaluate(
        "el => [...el.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right"
        " > innerWidth + 1).map(e => e.outerHTML.slice(0, 120))"
    )
    assert wide == []


@pytest.mark.layers_node
def test_a_captions_and_a_fields_new_values_reach_the_tile(
    phone_page, workspace_root: Path, real_layers
) -> None:
    page = phone_page
    open_images(page, "Images")
    before = eventually(page, lambda: _picture(page), "the first picture")
    image_tile(page).evaluate("tile => tile.scrollIntoView({block: 'center'})")
    sheet = _open_values(page)
    assert sheet.get_by_role("textbox", name="Not on this image").count() == 0
    sheet.get_by_role("textbox", name="Top line").fill("Royal pet")
    eventually(page, lambda: _values(workspace_root) == {"top": "Royal pet"}, "the caption")
    sheet.get_by_text("Saved", exact=True).wait_for()
    captioned = eventually(
        page, lambda: (now := _picture(page)) != before and now, "the caption's picture"
    )
    _fits(page, sheet)

    sheet.get_by_role("textbox", name="Tagline").fill("Cat people")
    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="hidden")

    eventually(
        page,
        lambda: listing_yaml(workspace_root)["fields"]["tagline"]["value"] == "Cat people",
        "the field edited just before closing",
    )
    eventually(page, lambda: _picture(page) not in ("", captioned, before), "the field's picture")
    # The sheet left the address alone: still the image's page.
    assert page.url.endswith(f"/images/{ENTRY}")
    assert_mobile_page_fits(page)


def test_only_an_image_with_layers_has_values_on_a_stock_listing(phone_page) -> None:
    page = phone_page
    open_images(page, "Images")
    _open_page(page).get_by_role("button", name=f"Values for {LABEL}").wait_for(state="visible")

    screen = _open_page(page, BARE)
    screen.get_by_role("region", name="Place in the gallery").wait_for(state="visible")
    assert screen.get_by_role("region", name="Layers").count() == 0
    assert page.get_by_role("button", name="Values for").count() == 0


def test_a_custom_listings_images_choose_their_sample_layers_or_not(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    _make_custom(workspace_root)
    bound = {**COPY, "values": {"top": "For {listing.field.tagline}"}}
    write_layers(workspace_root, [bound, TAGLINE])
    open_images(page, "Images")
    picture = image_tile(page, BARE).locator("img").first
    eventually(page, lambda: proof_ink(picture) == "red", "Frenchie's red proof")

    sheet = _open_values(page, BARE)
    sheet.get_by_role("combobox", name="Sample").select_option("s2/v1")

    def samples() -> dict[str, str]:
        media = listing_yaml(workspace_root)["media"]
        return {entry["id"]: entry["sample"]["id"] for entry in media}

    eventually(page, lambda: samples()["flat-lay-01-black"] == "s2", "the chosen sample")
    assert samples()[ENTRY] == "s1"
    eventually(page, lambda: proof_ink(picture) == "blue", "Golden's blue proof")
    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="hidden")
    sheet = _open_values(page)
    # A value that reads a field can't be rebuilt on a phone, so it shows by label, read-only.
    sheet.get_by_text("Change on desktop").wait_for()
    assert sheet.get_by_role("textbox", name="Top line").count() == 0
    assert "{" not in sheet.inner_text()


def test_pickers_open_as_sheets_that_fit_a_narrow_phone(phone_page, workspace_root: Path) -> None:
    page = phone_page
    page.set_viewport_size({"width": 320, "height": 640})
    open_images(page, "Images")
    values = _open_page(page).get_by_role("button", name=f"Values for {LABEL}").bounding_box()
    assert values["height"] >= 44
    assert_mobile_page_fits(page)
    sheet = _open_values(page)
    sheet.get_by_role("textbox", name="Top line").wait_for()
    _fits(page, sheet)

    sheet.get_by_role("button", name="Font: Montserrat").tap()
    fonts = page.get_by_role("dialog", name="Choose font")
    fonts.get_by_role("button", name="Caveat", exact=True).wait_for()
    _fits(page, fonts)
    # A phone's keyboard scrolls the page under the picker, which must stay open.
    page.evaluate("document.dispatchEvent(new Event('scroll'))")
    fonts.get_by_role("searchbox", name="Search fonts").fill("pacif")
    fonts.get_by_role("button", name="Pacifico", exact=True).tap()
    fonts.wait_for(state="hidden")
    eventually(page, lambda: _values(workspace_root).get("font") == "Pacifico", "the font")

    sheet.get_by_role("button", name="Icon: ").tap()
    pictures = page.get_by_role("dialog", name="Choose picture")
    pictures.locator(".editor-stickers button").first.wait_for()
    _fits(page, pictures)
    # Back closes the picker alone, and so does Escape.
    page.go_back()
    pictures.wait_for(state="hidden")
    assert sheet.is_visible()
    sheet.get_by_role("button", name="Icon: ").tap()
    pictures.wait_for(state="visible")
    page.keyboard.press("Escape")
    pictures.wait_for(state="hidden")
    assert sheet.is_visible()

    small = sheet.evaluate(
        """el => [...el.querySelectorAll('button, input, select, textarea')]
            .filter(e => e.type !== 'color' && e.offsetParent !== null && !e.matches('.switch'))
            .map(e => ({
                name: e.ariaLabel || e.textContent,
                height: e.getBoundingClientRect().height,
            }))
            .filter(({height}) => height < 44)"""
    )
    assert small == []


def test_a_conflict_keeps_both_and_a_dragged_away_sheet_comes_back_to_say_so(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    open_images(page, "Images")
    sheet = _open_values(page)
    sheet.get_by_role("textbox", name="Top line").wait_for()
    write_layers(workspace_root, [{**COPY, "values": {"top": "Theirs"}}, TAGLINE])
    sheet.get_by_role("textbox", name="Top line").fill("Mine")
    swipe(page, (195, sheet.locator(".sheet-grabber").bounding_box()["y"] + 10), (195, 800))

    sheet.get_by_role("alert").filter(has_text="changed somewhere else").wait_for()
    sheet.get_by_role("button", name="Keep mine").wait_for(state="visible")
    _fits(page, sheet)
    assert _values(workspace_root) == {"top": "Theirs"}
    assert sheet.get_by_role("textbox", name="Top line").input_value() == "Mine"
    sheet.get_by_role("button", name="Keep mine").click()
    eventually(page, lambda: _values(workspace_root) == {"top": "Mine"}, "mine")


def test_back_right_after_closing_waits_for_a_save_that_fails(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    # From inside the app, so Back is the router's and not the browser leaving the page.
    page.goto(f"{origin(page)}/listings")
    page.locator(f'a[href="/listings/{FIXTURE_LISTING}"]').first.tap()
    page.get_by_role("link", name=re.compile("^Listing images")).click()
    sheet = _open_values(page)
    sheet.get_by_role("textbox", name="Top line").wait_for()
    waiting = []
    page.route(
        "**/api/listings/*/layers/*",
        lambda route: waiting.append(route) if route.request.method == "PUT" else route.fallback(),
    )
    sheet.get_by_role("textbox", name="Top line").fill("Mine")
    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="hidden")
    eventually(page, lambda: waiting, "the save")
    listing = page.url
    page.evaluate("history.back()")
    page.wait_for_timeout(300)
    waiting[0].fulfill(status=500, json={"detail": "The disk is full"})

    sheet.get_by_role("alert").filter(has_text="Leave again to discard them").wait_for()
    assert page.url == listing
    assert sheet.get_by_role("textbox", name="Top line").input_value() == "Mine"
    assert _values(workspace_root) == {}


@pytest.mark.parametrize("cause", ["the renderer fails", "the layer file is gone"])
def test_layers_that_cannot_be_drawn_are_named_on_the_tile_and_its_large_view(
    phone_page, workspace_root: Path, fake_layers: Path, cause: str
) -> None:
    page = phone_page
    if cause == "the renderer fails":
        answer(fake_layers, "render", {"ok": False, "error": "no canvas"})
    else:
        (workspace_root / "listings" / FIXTURE_LISTING / "layers" / f"{ENTRY}.yaml").unlink()
    open_images(page, "Images")
    eventually(page, lambda: _picture(page), "the plain mockup")
    _open_page(page).get_by_text("Layers failed to render").wait_for()
    assert_mobile_page_fits(page)

    # The Lightbox opens from the listing's hero (PR 1); the ivory mockup is third.
    open_listing(page)
    page.get_by_role("button", name=re.compile("1 of 4. Open the slideshow")).click()
    count = page.locator(".lightbox__count")
    count.wait_for(state="visible")
    for shown in ("2 / 4", "3 / 4"):
        swipe(page, (330, 450), (60, 450))
        page.wait_for_function(
            f"document.querySelector('.lightbox__count')?.textContent === '{shown}'"
        )

    message = "The layers failed to render. This is the plain mockup."
    page.locator(".lightbox").get_by_text(message).wait_for()
