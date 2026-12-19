"""An image's layers and sample on a phone, through the built SPA: the image page's Layers card
changes a copy's variables and the listing fields the image uses, its boxes over the picture
select and move a copy, and a custom listing's Sample card chooses the sample and proof the
image prints (plan, PR 3)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from tests.support.browser import eventually, listing_yaml, origin, proof_ink
from tests.support.builders import FIXTURE_LISTING, edit_listing, offline_context, write_sample
from tests.support.layer_doubles import answer
from tests.support.layer_editor import ENTRY, LABEL, add_layers, saved_layers, write_layers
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
    """Frenchie prints red and has a blue second proof; Golden prints blue."""
    write_sample(
        root, "s1", label="Frenchie", proofs={"v1": (AT, (200, 40, 40)), "v2": (AT, (40, 40, 200))}
    )
    write_sample(root, "s2", label="Golden", proofs={"v1": (AT, (40, 40, 200))})
    media = listing_yaml(root)["media"]
    for entry in media:
        entry["sample"] = {"id": "s1", "proof": "v1"}
    edit_listing(root, kind="custom", custom=CUSTOM, media=media)


def _open_images(page) -> None:
    page.goto(f"{origin(page)}/listings/{FIXTURE_LISTING}/images")
    page.get_by_role("list", name="Listing images").wait_for(state="visible")


def _named(label: str) -> str:
    """A gallery label as the phone's rows read it: ``Flat Lay 01 · Ivory``."""
    return " · ".join(
        " ".join(word.capitalize() for word in re.split(r"[-_ ]+", part))
        for part in label.split(" · ")
    )


def _open_page(page, label: str = LABEL):
    """The image's own page, opened from the list."""
    page.get_by_role("button", name=f"Open {_named(label)}").click()
    screen = page.get_by_role("dialog", name=re.compile(r"^Image \d+ of \d+$"))
    screen.wait_for(state="visible")
    return screen


def _row(card, name: str) -> None:
    """Opens a layer's row in the Layers card."""
    head = card.get_by_role("button", name=name, exact=True)
    if head.get_attribute("aria-expanded") != "true":
        head.click()


def _layers(screen):
    """The Layers card with the Round badge copy's row open."""
    card = screen.get_by_role("region", name="Layers")
    _row(card, "Round badge")
    card.get_by_role("textbox", name="Top line").wait_for()
    return card


def _back(screen) -> None:
    screen.get_by_role("button", name="Back to Images", exact=True).click()


def _picture(screen, label: str = LABEL) -> str:
    """The page's decoded picture, or nothing while it loads."""
    drawn: str = screen.get_by_role("img", name=_named(label), exact=True).evaluate(
        """img => {
            if (!img.complete || img.naturalWidth === 0) return "";
            const canvas = document.createElement("canvas");
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            canvas.getContext("2d").drawImage(img, 0, 0);
            return canvas.toDataURL();
        }"""
    )
    return drawn


def _fits(page, root) -> None:
    """Nothing in ``root`` runs off the side of the screen."""
    wide = root.evaluate(
        "el => [...el.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right"
        " > innerWidth + 1).map(e => e.outerHTML.slice(0, 120))"
    )
    assert wide == []


@pytest.mark.layers_node
def test_a_captions_and_a_fields_new_values_reach_the_picture(
    phone_page, workspace_root: Path, real_layers
) -> None:
    page = phone_page
    _open_images(page)
    screen = _open_page(page)
    before = eventually(page, lambda: _picture(screen), "the first picture")
    card = _layers(screen)
    assert card.get_by_role("textbox", name="Not on this image").count() == 0
    card.get_by_role("textbox", name="Top line").fill("Royal pet")
    eventually(page, lambda: _values(workspace_root) == {"top": "Royal pet"}, "the caption")
    card.get_by_text("Saved", exact=True).wait_for()
    eventually(page, lambda: (now := _picture(screen)) != before and now, "the caption's picture")
    _fits(page, screen)

    _row(card, "Tagline")
    card.get_by_role("textbox", name="Tagline").fill("Cat people")
    _back(screen)
    screen.wait_for(state="hidden")

    eventually(
        page,
        lambda: listing_yaml(workspace_root)["fields"]["tagline"]["value"] == "Cat people",
        "the field edited just before leaving",
    )
    assert page.url.endswith(f"/listings/{FIXTURE_LISTING}/images")
    assert_mobile_page_fits(page)


def test_only_an_image_with_layers_has_a_layers_card_on_a_stock_listing(phone_page) -> None:
    page = phone_page
    _open_images(page)
    assert page.get_by_role("button", name=re.compile("^Values for")).count() == 0

    screen = _open_page(page, BARE)
    screen.get_by_role("region", name="Mockup template").wait_for()
    assert screen.get_by_role("region", name="Layers").count() == 0
    assert screen.get_by_role("region", name="Sample").count() == 0
    _back(screen)
    screen.wait_for(state="hidden")

    _layers(_open_page(page))


def test_a_tapped_copy_opens_its_row_and_a_dragged_one_saves_its_new_place(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    _open_images(page)
    screen = _open_page(page)
    card = _layers(screen)
    box = screen.locator('button[aria-pressed][aria-label="Round badge"]')
    card.get_by_role("button", name="Round badge", exact=True).click()  # closes its row
    card.get_by_role("textbox", name="Top line").wait_for(state="detached")
    box.click()
    assert box.get_attribute("aria-pressed") == "true"
    # The box's tap selects it; it does not open the slideshow (seller review 4).
    page.wait_for_timeout(300)
    assert page.locator(".lightbox").count() == 0
    assert card.get_by_role("region", name="Round badge").get_attribute("aria-current") == "true"
    card.get_by_role("textbox", name="Top line").wait_for()

    # The opened row scrolls itself into view, smoothly: drag once the box is back on screen.
    page.wait_for_timeout(500)
    box.scroll_into_view_if_needed()
    at = box.bounding_box()
    centre = (at["x"] + at["width"] / 2, at["y"] + at["height"] / 2)
    swipe(page, centre, (centre[0] + 40, centre[1]))
    # The box's drag moves it; it neither pages to another image nor opens the slideshow.
    page.wait_for_timeout(400)
    assert page.get_by_role("dialog", name="Image 3 of 4").is_visible()
    assert page.locator(".lightbox").count() == 0
    # A tap beside the box, on the bare picture, opens the slideshow at this image.
    screen.get_by_role("img", name=_named(LABEL), exact=True).click(position={"x": 12, "y": 12})
    page.locator(".lightbox__count").wait_for(state="visible")
    assert page.locator(".lightbox__count").inner_text() == "3 / 4"
    swipe(page, (195, 300), (195, 700))
    page.locator(".lightbox").wait_for(state="detached")
    _back(screen)
    screen.wait_for(state="hidden")

    copy = eventually(
        page,
        lambda: next(
            (x for x in saved_layers(workspace_root) if x["id"] == "inst_1" and x["x"] > COPY["x"]),
            None,
        ),
        "the copy's new place",
    )
    assert abs(copy["y"] - COPY["y"]) <= 2


def test_a_custom_listings_image_chooses_its_sample_and_a_proof_to_prefer(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    _make_custom(workspace_root)
    _open_images(page)
    screen = _open_page(page, BARE)
    picture = screen.get_by_role("img", name=_named(BARE), exact=True)
    eventually(page, lambda: proof_ink(picture) == "red", "Frenchie's red proof")
    sample = screen.get_by_role("region", name="Sample")
    assert sample.get_by_role("radio", name="Frenchie").is_checked()
    # An image without layers has its sample and no Layers card.
    assert screen.get_by_role("region", name="Layers").count() == 0

    def samples() -> dict[str, dict[str, str]]:
        media = listing_yaml(workspace_root)["media"]
        return {entry["id"]: entry["sample"] for entry in media}

    sample.get_by_role("radio", name="Golden").click()
    eventually(page, lambda: samples()["flat-lay-01-black"]["id"] == "s2", "the chosen sample")
    assert samples()[ENTRY]["id"] == "s1"
    eventually(page, lambda: proof_ink(picture) == "blue", "Golden's blue proof")
    _fits(page, screen)

    sample.get_by_role("button", name=re.compile(r"^Frenchie, proof 2")).click()

    def preferred() -> str | None:
        folder = workspace_root / "listings" / FIXTURE_LISTING / "samples" / "s1"
        found: str | None = json.loads((folder / "sample.json").read_bytes()).get("preferred")
        return found

    eventually(page, lambda: preferred() == "v2", "Frenchie's second proof preferred")
    eventually(
        page,
        lambda: samples()["flat-lay-01-black"] == {"id": "s1", "proof": "v2"},
        "the image on Frenchie's preferred proof",
    )
    # Every image of the sample moves onto its preferred proof.
    eventually(page, lambda: samples()[ENTRY] == {"id": "s1", "proof": "v2"}, "the other image")
    eventually(page, lambda: proof_ink(picture) == "blue", "Frenchie's blue proof")
    assert sample.get_by_role("radio", name="Frenchie").is_checked()


def test_a_custom_listings_rows_name_their_sample_and_its_cards_scroll_sideways(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    _make_custom(workspace_root)
    for n in range(3, 6):
        write_sample(
            workspace_root, f"s{n}", label=f"Pet {n} (mutt)", proofs={"v1": (AT, (40, 200, 40))}
        )
    _open_images(page)
    first = page.get_by_role("list", name="Listing images").get_by_role("listitem").first
    first.get_by_title("Prints Frenchie's sample").wait_for()

    screen = _open_page(page, BARE)
    sample = screen.get_by_role("region", name="Sample")
    strip = sample.get_by_role("radiogroup", name="Sample this image prints")
    strip.get_by_role("radio", name="Pet 5 (mutt)").wait_for()
    assert strip.evaluate("el => el.scrollWidth > el.clientWidth")
    cards = [strip.get_by_role("radio", name=n).bounding_box() for n in ("Frenchie", "Golden")]
    assert abs(cards[0]["y"] - cards[1]["y"]) < 2
    assert cards[1]["x"] > cards[0]["x"]
    assert "mutt" in (strip.get_by_role("radio", name="Pet 5 (mutt)").text_content() or "")
    assert_mobile_page_fits(page)


def test_a_value_that_reads_a_field_shows_read_only_on_a_custom_listing(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    _make_custom(workspace_root)
    bound = {**COPY, "values": {"top": "For {listing.field.tagline}"}}
    write_layers(workspace_root, [bound, TAGLINE])
    _open_images(page)
    screen = _open_page(page)
    card = screen.get_by_role("region", name="Layers")
    _row(card, "Round badge")
    # A value that reads a field can't be rebuilt on a phone, so it shows by label, read-only.
    card.get_by_text("Change on desktop").wait_for()
    assert card.get_by_role("textbox", name="Top line").count() == 0
    assert "{" not in card.inner_text()
    screen.get_by_role("region", name="Sample").wait_for()


def test_pickers_open_as_sheets_that_fit_a_narrow_phone(phone_page, workspace_root: Path) -> None:
    page = phone_page
    page.set_viewport_size({"width": 320, "height": 640})
    _open_images(page)
    screen = _open_page(page)
    card = _layers(screen)
    _fits(page, screen)
    assert_mobile_page_fits(page)

    card.get_by_role("button", name="Font: Montserrat").click()
    fonts = page.get_by_role("dialog", name="Choose font")
    fonts.get_by_role("button", name="Caveat", exact=True).wait_for()
    _fits(page, fonts)
    # A phone's keyboard scrolls the page under the picker, which must stay open.
    page.evaluate("document.dispatchEvent(new Event('scroll'))")
    fonts.get_by_role("searchbox", name="Search fonts").fill("pacif")
    fonts.get_by_role("button", name="Pacifico", exact=True).tap()
    fonts.wait_for(state="hidden")
    eventually(page, lambda: _values(workspace_root).get("font") == "Pacifico", "the font")

    card.get_by_role("button", name="Icon: ").click()
    pictures = page.get_by_role("dialog", name="Choose picture")
    pictures.locator(".editor-stickers button").first.wait_for()
    _fits(page, pictures)
    # Back closes the picker alone, and so does Escape.
    page.go_back()
    pictures.wait_for(state="hidden")
    assert screen.is_visible()
    card.get_by_role("button", name="Icon: ").click()
    pictures.wait_for(state="visible")
    page.keyboard.press("Escape")
    pictures.wait_for(state="hidden")
    assert screen.is_visible()

    small = card.evaluate(
        """el => [...el.querySelectorAll('button, input, select, textarea')]
            .filter(e => e.type !== 'color' && e.offsetParent !== null && !e.matches('.switch'))
            .map(e => ({
                name: e.ariaLabel || e.textContent,
                height: e.getBoundingClientRect().height,
            }))
            .filter(({height}) => height < 44)"""
    )
    assert small == []


def test_a_conflict_keeps_both_and_holds_the_page_to_say_so(
    phone_page, workspace_root: Path
) -> None:
    page = phone_page
    _open_images(page)
    screen = _open_page(page)
    card = _layers(screen)
    write_layers(workspace_root, [{**COPY, "values": {"top": "Theirs"}}, TAGLINE])
    card.get_by_role("textbox", name="Top line").fill("Mine")
    _back(screen)

    card.get_by_role("alert").filter(has_text="changed somewhere else").wait_for()
    card.get_by_role("button", name="Keep mine").wait_for(state="visible")
    assert screen.is_visible()
    assert _values(workspace_root) == {"top": "Theirs"}
    assert card.get_by_role("textbox", name="Top line").input_value() == "Mine"
    card.get_by_role("button", name="Keep mine").click()
    eventually(page, lambda: _values(workspace_root) == {"top": "Mine"}, "mine")


def test_back_waits_for_a_save_that_fails(phone_page, workspace_root: Path) -> None:
    page = phone_page
    _open_images(page)
    screen = _open_page(page)
    card = _layers(screen)
    waiting = []
    page.route(
        "**/api/listings/*/layers/*",
        lambda route: waiting.append(route) if route.request.method == "PUT" else route.fallback(),
    )
    card.get_by_role("textbox", name="Top line").fill("Mine")
    image = page.url
    _back(screen)
    eventually(page, lambda: waiting, "the save")
    page.wait_for_timeout(300)
    waiting[0].fulfill(status=500, json={"detail": "The disk is full"})

    card.get_by_role("alert").filter(has_text="Leave again to discard them").wait_for()
    assert page.url == image
    assert card.get_by_role("textbox", name="Top line").input_value() == "Mine"
    assert _values(workspace_root) == {}


@pytest.mark.parametrize("cause", ["the renderer fails", "the layer file is gone"])
def test_layers_that_cannot_be_drawn_are_named_on_the_image_page(
    phone_page, workspace_root: Path, fake_layers: Path, cause: str
) -> None:
    page = phone_page
    if cause == "the renderer fails":
        answer(fake_layers, "render", {"ok": False, "error": "no canvas"})
    else:
        (workspace_root / "listings" / FIXTURE_LISTING / "layers" / f"{ENTRY}.yaml").unlink()
    _open_images(page)
    screen = _open_page(page)
    screen.get_by_text("Layers failed to render").wait_for()
    eventually(page, lambda: _picture(screen), "the plain mockup")
    assert_mobile_page_fits(page)
