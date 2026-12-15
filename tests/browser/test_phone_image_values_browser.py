"""An image's values on a phone, through the built SPA: the Values sheet changes a copy's
variables, the listing fields the image uses and a custom listing's sample, and the gallery
shows the new picture."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
import yaml

from etsy_listings.core.layers.fonts import using_font_client
from etsy_listings.core.layers.renderer import using_renderer

from tests.support.browser import editor_tab, eventually, listing_yaml, open_listing, origin
from tests.support.builders import FIXTURE_LISTING, edit_listing, offline_context, write_sample
from tests.support.google_fonts import PACIFICO, FakeGoogleFonts, metadata_family
from tests.support.mobile import assert_mobile_page_fits, swipe
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser

AT = "2026-12-01T10:00:00Z"
ENTRY = "flat-lay-01-ivory"
LABEL = "flat-lay-01 · ivory"
BARE = "flat-lay-01 · black"
FAMILIES = ["Montserrat", "Caveat", "Pacifico"]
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


@pytest.fixture(autouse=True)
def editor_fonts(no_font_downloads) -> Iterator[None]:
    fake = FakeGoogleFonts(
        files={
            (family, weight): PACIFICO.read_bytes() for family in FAMILIES for weight in (400, 700)
        },
        metadata=[
            metadata_family(family, index, ["400", "700"]) for index, family in enumerate(FAMILIES)
        ],
    )
    with fake.client() as client, using_font_client(client):
        yield


@pytest.fixture
def app_options() -> dict[str, Any]:
    return {"context_factory": offline_context}


@pytest.fixture
def real_layers(layer_renderer) -> Iterator[None]:
    with using_renderer(layer_renderer):
        yield


@pytest.fixture
def screenshots(tmp_path_factory: pytest.TempPathFactory) -> Path:
    return tmp_path_factory.mktemp("phone-values-screens")


def _layer_file(root: Path) -> Path:
    return root / "listings" / FIXTURE_LISTING / "layers" / f"{ENTRY}.yaml"


def _write_layers(root: Path, layers: list[dict[str, Any]]) -> None:
    path = _layer_file(root)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(yaml.safe_dump({"layers": layers}, sort_keys=False).encode())


def _values(root: Path) -> dict[str, Any]:
    layers = read_workspace_yaml(_layer_file(root))["layers"]
    values: dict[str, Any] = next(x for x in layers if x["id"] == "inst_1").get("values", {})
    return values


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """The fixture listing whose ivory mockup holds a Round badge copy and a text reading the
    Tagline field; its other mockups hold no layers."""
    components = workspace_root / "graphic-components"
    components.mkdir()
    (components / "round-badge.yaml").write_bytes(yaml.safe_dump(BADGE, sort_keys=False).encode())
    media = listing_yaml(workspace_root)["media"]
    for entry in media:
        if entry["id"] == ENTRY:
            entry["layers"] = f"./layers/{ENTRY}.yaml"
    fields = {
        "tagline": {"label": "Tagline", "kind": "text", "value": "Dog people"},
        "unused": {"label": "Not on this image", "kind": "text", "value": "Elsewhere"},
    }
    edit_listing(workspace_root, media=media, fields=fields)
    _write_layers(workspace_root, [COPY, TAGLINE])
    return workspace_root


def _make_custom(root: Path) -> None:
    write_sample(root, "s1", label="Frenchie", proofs={"v1": (AT, (200, 40, 40))})
    write_sample(root, "s2", label="Golden", proofs={"v1": (AT, (40, 40, 200))})
    media = listing_yaml(root)["media"]
    for entry in media:
        entry["sample"] = {"id": "s1", "proof": "v1"}
    edit_listing(root, kind="custom", custom=CUSTOM, media=media)


def _eventually(page, check: Callable[[], Any], what: str) -> Any:
    return eventually(page, check, what, attempts=60, interval_ms=200)


def _open_images(page) -> None:
    open_listing(page, tab="Images")
    page.locator(".reel").wait_for(state="visible")


def _tile(page, label: str = LABEL):
    return page.locator(".rtile").filter(has=page.get_by_role("img", name=label))


def _picture(page, label: str = LABEL) -> str:
    """The tile's decoded picture, or nothing while it loads."""
    drawn: str = (
        _tile(page, label)
        .get_by_role("img", name=label)
        .evaluate(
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


def _open_values(page, label: str = LABEL):
    page.get_by_role("button", name=f"Values for {label}").tap()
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
    phone_page, workspace_root: Path, screenshots: Path, real_layers
) -> None:
    page = phone_page
    _open_images(page)
    before = _eventually(page, lambda: _picture(page), "the first picture")
    _tile(page).evaluate("tile => tile.scrollIntoView({block: 'center'})")
    page.screenshot(path=str(screenshots / "01-images-tab.png"))
    sheet = _open_values(page)
    assert sheet.get_by_role("textbox", name="Not on this image").count() == 0
    sheet.get_by_role("textbox", name="Top line").fill("Royal pet")
    _eventually(page, lambda: _values(workspace_root) == {"top": "Royal pet"}, "the caption")
    sheet.get_by_text("Saved", exact=True).wait_for()
    captioned = _eventually(
        page, lambda: (now := _picture(page)) != before and now, "the caption's picture"
    )
    page.screenshot(path=str(screenshots / "02-values-sheet.png"))
    _fits(page, sheet)

    sheet.get_by_role("textbox", name="Tagline").fill("Cat people")
    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="hidden")

    _eventually(
        page,
        lambda: listing_yaml(workspace_root)["fields"]["tagline"]["value"] == "Cat people",
        "the field edited just before closing",
    )
    _eventually(page, lambda: _picture(page) not in ("", captioned, before), "the field's picture")
    assert "/images/" not in page.url
    assert_mobile_page_fits(page)


def test_only_an_image_with_layers_has_values_on_a_stock_listing(phone_page) -> None:
    page = phone_page
    _open_images(page)

    page.get_by_role("button", name=f"Values for {LABEL}").wait_for(state="visible")

    assert _tile(page, BARE).count() == 1
    assert page.get_by_role("button", name="Values for").count() == 1


_RED = """img => {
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
    return red > blue;
}"""


def test_a_custom_listings_images_choose_their_sample_layers_or_not(
    phone_page, workspace_root: Path, screenshots: Path
) -> None:
    page = phone_page
    _make_custom(workspace_root)
    bound = {**COPY, "values": {"top": "For {listing.field.tagline}"}}
    _write_layers(workspace_root, [bound, TAGLINE])
    _open_images(page)
    assert page.get_by_role("button", name="Values for").count() == page.locator(".rtile").count()
    picture = _tile(page, BARE).get_by_role("img", name=BARE)
    _eventually(page, lambda: picture.evaluate(_RED) is True, "Frenchie's red proof")

    sheet = _open_values(page, BARE)
    sheet.get_by_role("combobox", name="Sample").select_option("s2/v1")

    def samples() -> dict[str, str]:
        media = listing_yaml(workspace_root)["media"]
        return {entry["id"]: entry["sample"]["id"] for entry in media}

    _eventually(page, lambda: samples()["flat-lay-01-black"] == "s2", "the chosen sample")
    assert samples()[ENTRY] == "s1"
    _eventually(page, lambda: picture.evaluate(_RED) is False, "Golden's blue proof")
    sheet.get_by_role("button", name="Done").tap()
    sheet.wait_for(state="hidden")
    sheet = _open_values(page)
    # A value that reads a field can't be rebuilt on a phone, so it shows by label, read-only.
    sheet.get_by_text("Change on desktop").wait_for()
    assert sheet.get_by_role("textbox", name="Top line").count() == 0
    assert "{" not in sheet.inner_text()
    _eventually(
        page,
        lambda: sheet.locator("img").first.evaluate("img => img.complete && img.naturalWidth > 0"),
        "the sheet's picture",
    )
    page.screenshot(path=str(screenshots / "03-custom-sample.png"))


def test_pickers_open_as_sheets_that_fit_a_narrow_phone(
    phone_page, workspace_root: Path, screenshots: Path
) -> None:
    page = phone_page
    page.set_viewport_size({"width": 320, "height": 640})
    _open_images(page)
    values = page.get_by_role("button", name=f"Values for {LABEL}").bounding_box()
    assert values["height"] >= 44
    assert_mobile_page_fits(page)
    sheet = _open_values(page)
    sheet.get_by_role("textbox", name="Top line").wait_for()
    _fits(page, sheet)
    page.screenshot(path=str(screenshots / "04-values-320.png"))

    sheet.get_by_role("button", name="Font: Montserrat").tap()
    fonts = page.get_by_role("dialog", name="Choose font")
    fonts.get_by_role("button", name="Caveat", exact=True).wait_for()
    _fits(page, fonts)
    # A phone's keyboard scrolls the page under the picker, which must stay open.
    page.evaluate("document.dispatchEvent(new Event('scroll'))")
    fonts.get_by_role("searchbox", name="Search fonts").fill("pacif")
    page.screenshot(path=str(screenshots / "05-fonts-320.png"))
    fonts.get_by_role("button", name="Pacifico", exact=True).tap()
    fonts.wait_for(state="hidden")
    _eventually(page, lambda: _values(workspace_root).get("font") == "Pacifico", "the font")

    sheet.get_by_role("button", name="Icon: ").tap()
    pictures = page.get_by_role("dialog", name="Choose picture")
    pictures.locator(".editor-stickers button").first.wait_for()
    _fits(page, pictures)
    page.screenshot(path=str(screenshots / "06-pictures-320.png"))
    # Back closes the picker alone.
    page.go_back()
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
    phone_page, workspace_root: Path, screenshots: Path
) -> None:
    page = phone_page
    _open_images(page)
    sheet = _open_values(page)
    sheet.get_by_role("textbox", name="Top line").wait_for()
    _write_layers(workspace_root, [{**COPY, "values": {"top": "Theirs"}}, TAGLINE])
    sheet.get_by_role("textbox", name="Top line").fill("Mine")
    swipe(page, (195, sheet.locator(".sheet-grabber").bounding_box()["y"] + 10), (195, 800))

    sheet.get_by_role("alert").filter(has_text="changed somewhere else").wait_for()
    sheet.get_by_role("button", name="Keep mine").wait_for(state="visible")
    _fits(page, sheet)
    page.wait_for_timeout(400)
    page.screenshot(path=str(screenshots / "07-conflict.png"))
    assert _values(workspace_root) == {"top": "Theirs"}
    assert sheet.get_by_role("textbox", name="Top line").input_value() == "Mine"
    sheet.get_by_role("button", name="Keep mine").click()
    _eventually(page, lambda: _values(workspace_root) == {"top": "Mine"}, "mine")


def test_back_right_after_closing_waits_for_a_save_that_fails(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    # From inside the app, so Back is the router's and not the browser leaving the page.
    page.goto(f"{origin(page)}/listings")
    page.locator(f'a[href="/listings/{FIXTURE_LISTING}"]').first.tap()
    editor_tab(page, "Images").click()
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
    _eventually(page, lambda: waiting, "the save")
    listing = page.url
    page.evaluate("history.back()")
    page.wait_for_timeout(300)
    waiting[0].fulfill(status=500, json={"detail": "The disk is full"})

    sheet.get_by_role("alert").filter(has_text="Leave again to discard them").wait_for()
    assert page.url == listing
    assert sheet.get_by_role("textbox", name="Top line").input_value() == "Mine"
    assert _values(workspace_root) == {}
