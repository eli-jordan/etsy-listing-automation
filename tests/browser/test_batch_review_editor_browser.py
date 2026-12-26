"""From the review of a batch to the listing editor and back: the same listing, the same image, and
never the picture from before."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
import yaml
from playwright.sync_api import Locator, Page, Route, expect

from etsy_listings.core.batches import Batch, BatchRow

from tests.support.batch_review import FOLDED, seed_review_batch
from tests.support.browser import (
    centre,
    drag,
    eventually,
    listing_yaml,
    slide_to_adjust_position,
)
from tests.support.builders import edit_listing
from tests.support.mobile import swipe

pytestmark = [pytest.mark.browser, pytest.mark.usefixtures("editor_fonts")]

CAFE = "woman-at-a-cafe"
WAITING = 4
"""The place of a listing nobody has approved."""

BADGE = {
    "name": "Round badge",
    "size": [300, 300],
    "variables": {"top": {"label": "Top line", "kind": "text", "default": "Made for"}},
    "elements": [
        {"id": "disc", "type": "shape", "shape": "ellipse", "x": 150, "y": 150, "width": 300,
         "height": 300, "fill": "#7a4fd6"},
        {"id": "top", "type": "text", "text": "{var.top}", "x": 150, "y": 90, "width": 260,
         "fontSize": 40, "fill": "#ffffff"},
    ],
}  # fmt: skip
COPY = {
    "id": "copy",
    "type": "component",
    "component": "round-badge",
    "x": 50,
    "y": 50,
    "scale": 0.1,
}

KEEP_LOOKING = """() => {
  window.seen = new Set();
  const look = () => {
    const review = document.querySelector('[role=group][aria-label="The image"]');
    for (const img of review ? document.images : [])
      if (img.complete && img.naturalWidth > 0) window.seen.add(img.src);
    requestAnimationFrame(look);
  };
  look();
}"""
"""Notes every picture the review draws, frame by frame."""


@pytest.fixture
def batch(workspace_root: Path) -> Batch:
    return seed_review_batch(workspace_root)


@pytest.fixture
def app_options(batch: Batch) -> dict[str, Any]:
    """The server reads the shop's currency when it starts, so the batch and its shop come first."""
    return {}


@pytest.fixture
def row(batch: Batch) -> BatchRow:
    return batch.rows[WAITING]


@pytest.fixture
def review(batch: Batch, calibrator_server: str) -> str:
    return f"{calibrator_server}/batches/{batch.id}/review"


def _image(page: Page) -> Locator:
    return page.get_by_role("group", name="The image")


def _picture(page: Page, name: str = "Woman at a cafe, Ivory") -> str:
    """The address of the large picture, once it is there."""
    picture = _image(page).get_by_role("img", name=name)
    expect(picture).to_be_visible()
    page.wait_for_function(
        "img => img.complete && img.naturalWidth > 0", arg=picture.element_handle()
    )
    return picture.get_attribute("src") or ""


def _first_picture(page: Page) -> str:
    return _picture(page, "Folded with hat, Ivory")


def _look_at_the_cafe(page: Page, review: str, row: BatchRow) -> str:
    page.goto(f"{review}/{row.id}")
    page.get_by_role("button", name=re.compile("^Look at Woman at a cafe")).click()
    return _picture(page)


def _back_to_review(page: Page) -> Locator:
    """The one at the top of the page, on every tab."""
    return page.get_by_role("link", name="Back to review").first


def _is_back(page: Page, review: str, row: BatchRow) -> None:
    """The review itself is there. The browser's Back shows its address before that: the router
    takes it back while the editor saves."""
    expect(_image(page)).to_be_visible()
    expect(page).to_have_url(f"{review}/{row.id}?image={CAFE}")


def _positions(root: Path, name: str) -> dict[str, Any]:
    positions: dict[str, Any] = listing_yaml(root, name).get("template_positions") or {}
    return positions


def _move_the_print(page: Page) -> None:
    """In the editor opened on an image, where *Adjust position* is on already."""
    box = page.get_by_role("button", name=re.compile("^Design position"))
    box.wait_for(state="visible")
    drag(page, box, 14, 0, steps=8)


def _versions(sources: list[str]) -> set[str]:
    """What tells pictures of the café from each other, at whatever size they are drawn."""
    found = [re.search(r"[?&]v=([^&]+)", source) for source in sources if CAFE in source]
    return {match[1] for match in found if match}


@pytest.mark.parametrize("way", ["the editor's own", "the browser's Back"])
def test_a_print_moved_in_the_editor_is_moved_on_the_same_image_of_the_review(
    page: Page, review: str, row: BatchRow, workspace_root: Path, way: str
) -> None:
    before = _look_at_the_cafe(page, review, row)
    page.get_by_role("link", name="Edit", exact=True).click()
    expect(page.locator(".preview-foot")).to_contain_text("woman-at-a-cafe")
    _move_the_print(page)
    page.evaluate(KEEP_LOOKING)
    # At once: the move may not have been saved yet.
    if way == "the browser's Back":
        page.go_back()
    else:
        _back_to_review(page).click()

    _is_back(page, review, row)
    after = _picture(page)
    assert after != before
    assert _versions([before]).isdisjoint(_versions(page.evaluate("[...window.seen]")))
    assert set(_positions(workspace_root, row.name)) == {CAFE}
    expect(
        page.get_by_role("button", name=re.compile("^Look at Woman at a cafe"))
    ).to_have_attribute("aria-current", "true")


WINDOWS = [{"width": 1440, "height": 900}, {"width": 1280, "height": 720}]

KEEP_THE_PLACE = """() => {
  window.places = [];
  const look = () => {
    const stage = document.querySelector('.images-tab .preview-stage');
    if (stage) window.places.push(Math.round(stage.getBoundingClientRect().top));
    requestAnimationFrame(look);
  };
  look();
}"""
"""Notes where the preview stands in the window, frame by frame."""


def _within(page: Page, *shown: Locator) -> None:
    for one in shown:
        box = one.bounding_box()
        assert box is not None
        assert box["y"] >= 0
        assert box["y"] + box["height"] <= page.evaluate("innerHeight")


@pytest.mark.parametrize("window", WINDOWS, ids=lambda window: f"{window['width']}")
@pytest.mark.parametrize("image", ["one shirt", "one of five colours"])
def test_a_print_is_moved_and_left_without_scrolling(
    page: Page, review: str, row: BatchRow, window: Any, image: str
) -> None:
    page.set_viewport_size(window)
    if image == "one shirt":
        before = _look_at_the_cafe(page, review, row)
    else:
        page.goto(f"{review}/{row.id}")
        before = _first_picture(page)
    page.evaluate(KEEP_THE_PLACE)
    page.get_by_role("link", name="Edit", exact=True).click()
    pane = page.locator(".preview-pane")
    adjust = pane.get_by_role("switch", name="Adjust position")
    back = pane.get_by_role("link", name="Back to review")
    adjust.wait_for()
    expect(adjust).to_have_attribute("aria-checked", "true")
    page.wait_for_load_state("networkidle")
    _within(page, page.locator(".preview-stage"), adjust, back)
    _within(page, pane.get_by_role("button", name="Edit image"))
    there = page.evaluate("scrollY")
    # Never seen anywhere else, whatever has loaded since.
    assert len(set(page.evaluate("window.places"))) == 1

    edit = pane.get_by_role("button", name="Edit image")
    stood = [one.bounding_box() for one in (adjust, edit, back)]
    _move_the_print(page)
    reset = pane.get_by_role("button", name="Reset to template")
    reset.wait_for()
    _within(page, page.locator(".preview-stage"), adjust, reset, back)
    assert [one.bounding_box() for one in (adjust, edit, back)] == stood
    adjust.click()
    _within(page, adjust, back, edit)
    assert page.evaluate("scrollY") == there
    back.click()

    expect(_image(page)).to_be_visible()
    if image == "one shirt":
        _is_back(page, review, row)
        assert _picture(page) != before
    else:
        assert _first_picture(page) != before


@pytest.mark.parametrize("window", WINDOWS, ids=lambda window: f"{window['width']}")
@pytest.mark.parametrize("way", ["the listing", "the large view"])
def test_the_mouse_reaches_an_images_tools_past_the_templates(
    page: Page, review: str, row: BatchRow, window: Any, way: str
) -> None:
    page.set_viewport_size(window)
    _look_at_the_cafe(page, review, row)
    if way == "the large view":
        _image(page).get_by_role("button", name=re.compile("larger$")).click()
        page.get_by_role("dialog").get_by_role("link", name="Edit", exact=True).click()
        slide_to_adjust_position(page, CAFE)
    else:
        page.get_by_role("link", name="Edit", exact=True).click()
        # A hand drifts: the straight line runs just above the templates.
        slide_to_adjust_position(page, CAFE, by_template=2)

    template = page.locator(".loc-tmpl__head", has_text="flat-lay-01")
    page.mouse.move(*centre(template), steps=20)
    expect(page.locator(".preview-foot")).to_contain_text("flat-lay-01")


def test_a_template_under_the_pointer_is_previewed_on_any_other_visit(
    page: Page, review: str, row: BatchRow
) -> None:
    """One the mouse goes to, and one that is scrolled under it."""
    page.set_viewport_size(WINDOWS[1])
    page.goto(f"{review.split('/batches/')[0]}/listings/{row.name}/images")
    page.get_by_role("switch", name="Adjust position").wait_for()
    page.wait_for_load_state("networkidle")
    heads = page.locator(".loc-tmpl__head")
    foot = page.locator(".preview-foot")
    page.mouse.move(*centre(heads.first), steps=20)
    first = heads.first.locator(".loc-tmpl__name").inner_text()
    expect(foot).to_contain_text(first)
    page.mouse.wheel(0, 150)
    under = page.locator(".loc-tmpl__head:hover .loc-tmpl__name")
    expect(under).not_to_have_text(first)
    expect(foot).to_contain_text(under.inner_text())


def test_the_editor_goes_to_the_image_once(page: Page, review: str, row: BatchRow) -> None:
    _look_at_the_cafe(page, review, row)
    page.get_by_role("link", name="Edit", exact=True).click()
    page.locator(".preview-pane").get_by_role("link", name="Back to review").wait_for()
    assert page.evaluate("scrollY") > 0
    page.mouse.move(800, 400)
    page.mouse.wheel(0, -3000)
    eventually(page, lambda: page.evaluate("scrollY") == 0, "the top of the page")
    page.locator(".tabs .line-tab", has_text="Pricing").click()
    page.locator(".tabs .line-tab", has_text="Listing Images").click()
    page.get_by_role("switch", name="Adjust position").wait_for()
    assert page.evaluate("scrollY") == 0
    page.reload()
    adjust = page.get_by_role("switch", name="Adjust position")
    expect(adjust).to_have_attribute("aria-checked", "false")
    page.wait_for_load_state("networkidle")
    assert page.evaluate("scrollY") == 0


def test_a_rename_leaves_the_page_where_it_is(page: Page, review: str, row: BatchRow) -> None:
    _look_at_the_cafe(page, review, row)
    page.get_by_role("link", name="Edit", exact=True).click()
    page.locator(".preview-pane").get_by_role("link", name="Back to review").wait_for()
    page.get_by_role("button", name="Rename").click()
    page.evaluate(KEEP_THE_PLACE)
    page.get_by_role("textbox", name="Listing name").fill("sun-and-hills")
    page.keyboard.press("Enter")
    page.wait_for_url(re.compile("/listings/sun-and-hills/"))
    page.wait_for_load_state("networkidle")
    assert len(set(page.evaluate("window.places"))) == 1


@pytest.mark.parametrize("search", ["", f"?image={CAFE}", "?batch={batch}"])
def test_the_editor_opened_any_other_way_stays_at_its_top(
    page: Page, review: str, row: BatchRow, batch: Batch, search: str
) -> None:
    origin = review.split("/batches/")[0]
    page.goto(f"{origin}/listings/{row.name}/images{search.format(batch=batch.id)}")
    page.get_by_role("switch", name="Adjust position").wait_for()
    page.wait_for_load_state("networkidle")
    assert page.evaluate("scrollY") == 0
    expect(page.get_by_role("link", name="Back to review")).to_have_count(0)


def _add_a_badge(root: Path, name: str) -> None:
    """A copy of a graphic component on the listing's café mockup."""
    components = root / "graphic-components"
    components.mkdir()
    (components / "round-badge.yaml").write_text(yaml.safe_dump(BADGE), encoding="utf-8")
    layers = root / "listings" / name / "layers"
    layers.mkdir()
    (layers / f"{CAFE}.yaml").write_text(yaml.safe_dump({"layers": [COPY]}), encoding="utf-8")
    media = listing_yaml(root, name)["media"]
    next(m for m in media if isinstance(m, dict) and m["id"] == CAFE)["layers"] = (
        f"./layers/{CAFE}.yaml"
    )
    edit_listing(root, name, media=media)


def _editor(page: Page, name: str) -> Locator:
    dialog = page.get_by_role("dialog", name=name)
    dialog.wait_for(state="visible")
    dialog.locator(".layer-canvas[data-ready='true']").wait_for(state="attached")
    return dialog


def test_closing_the_image_editor_keeps_the_way_back(
    page: Page, review: str, row: BatchRow, workspace_root: Path
) -> None:
    """And so does the way from it to a graphic component's own editor."""
    _add_a_badge(workspace_root, row.name)
    before = _look_at_the_cafe(page, review, row)
    page.get_by_role("link", name="Edit", exact=True).click()
    page.get_by_role("button", name="Edit image").click()
    editor = _editor(page, "Image editor")
    editor.get_by_role("button", name="Round badge", exact=True).click()
    page.get_by_role("textbox", name="Top line").fill("Hello")
    page.get_by_role("link", name="Edit component").click()
    _editor(page, "Component editor").get_by_role("button", name="Close", exact=True).click()

    editor = _editor(page, "Image editor")
    editor.get_by_role("navigation", name="Images").get_by_role("button").nth(3).click()
    page.wait_for_url(re.compile(rf"/images/(?!{CAFE})"))
    _editor(page, "Image editor").get_by_role("button", name="Close", exact=True).click()
    _back_to_review(page).click()

    _is_back(page, review, row)
    assert _picture(page) != before


def test_the_way_back_is_there_after_all_a_seller_does_in_the_editor(
    page: Page, review: str, row: BatchRow
) -> None:
    _look_at_the_cafe(page, review, row)
    page.get_by_role("link", name="Edit", exact=True).click()
    back = _back_to_review(page)
    shown = page.locator(".preview-foot")
    expect(shown).to_contain_text(CAFE)
    page.locator(f".rtile img[alt='{FOLDED} · yam']").click()
    expect(shown).to_contain_text("yam")
    page.reload()
    expect(back).to_be_visible()
    expect(shown).to_contain_text("yam")
    page.locator(".tabs .line-tab", has_text="Pricing").click()
    expect(back).to_be_visible()

    page.get_by_role("button", name="Rename").click()
    name = page.get_by_role("textbox", name="Listing name")
    name.fill("sun-and-hills")
    name.press("Enter")
    page.wait_for_url(re.compile("/listings/sun-and-hills/"))
    page.go_back()
    _is_back(page, review, row)
    page.go_forward()
    page.get_by_role("heading", name="sun-and-hills").wait_for()
    back.click()

    _is_back(page, review, row)
    _picture(page)


def test_a_flagged_image_reads_changed_once_it_is_edited(
    page: Page, review: str, row: BatchRow
) -> None:
    _look_at_the_cafe(page, review, row)
    page.keyboard.press("f")
    expect(_image(page).get_by_role("button", name="Flagged")).to_be_visible()
    page.get_by_role("link", name="Edit", exact=True).click()
    _move_the_print(page)
    _back_to_review(page).click()

    expect(_image(page).get_by_text("Image changed")).to_be_visible()
    expect(_image(page).get_by_role("button", name="Flag", exact=True)).to_be_visible()
    expect(
        page.get_by_role("button", name="Look at Woman at a cafe, Ivory, changed")
    ).to_be_visible()
    # The listing waits again.
    expect(page.get_by_role("button", name="Approve and next")).to_be_visible()


def test_an_approved_listing_stays_approved_when_its_image_is_edited(
    page: Page, review: str, batch: Batch
) -> None:
    row = batch.rows[0]
    before = _look_at_the_cafe(page, review, row)
    page.get_by_role("link", name="Edit", exact=True).click()
    _move_the_print(page)
    _back_to_review(page).click()

    _is_back(page, review, row)
    assert _picture(page) != before
    listing = page.request.get(review.replace("/batches/", "/api/batches/")).json()["listings"][0]
    assert (listing["row"], listing["reviewed"]) == (row.id, True)
    expect(page.get_by_role("button", name="Approve and next")).to_have_count(0)


def _refuse_saves(route: Route) -> None:
    if route.request.method == "PATCH":
        route.fulfill(status=500, body="{}", content_type="application/json")
    else:
        route.fallback()


@pytest.mark.parametrize("way", ["beside the image", "the browser's Back"])
def test_an_edit_that_cant_be_saved_keeps_the_seller_in_the_editor(
    page: Page, review: str, row: BatchRow, way: str
) -> None:
    _look_at_the_cafe(page, review, row)
    page.get_by_role("link", name="Edit", exact=True).click()
    page.route(f"**/api/listings/{row.name}", _refuse_saves)
    _move_the_print(page)
    if way == "the browser's Back":
        page.go_back()
    else:
        page.locator(".preview-pane").get_by_role("link", name="Back to review").click()
    refusal = page.get_by_role("alert").filter(has_text="Not saved")
    refusal.wait_for()
    _within(page, refusal)
    page.wait_for_timeout(300)
    expect(page).to_have_url(re.compile(rf"/listings/{row.name}/images\?"))

    page.unroute(f"**/api/listings/{row.name}")
    _back_to_review(page).click()
    _is_back(page, review, row)


def test_a_title_half_written_is_saved_before_the_editor_opens(
    page: Page, review: str, row: BatchRow, workspace_root: Path
) -> None:
    _look_at_the_cafe(page, review, row)
    page.get_by_role("textbox", name="Title").click()
    page.keyboard.press("End")
    page.keyboard.type(" and more")
    page.get_by_role("link", name="Edit", exact=True).click()
    page.get_by_role("link", name="Back to review").first.wait_for()
    assert listing_yaml(workspace_root, row.name)["etsy"]["title"].count(" and more") == 1


def test_only_the_changed_picture_is_waited_for(page: Page, review: str, row: BatchRow) -> None:
    """Everything else is on screen at once, and the image's place is empty until its new picture
    comes."""
    _look_at_the_cafe(page, review, row)
    page.wait_for_load_state("networkidle")
    page.get_by_role("link", name="Edit", exact=True).click()
    _move_the_print(page)
    eventually(page, lambda: page.get_by_text("Saving").count() == 0, "the save")
    held: list[Route] = []
    holding = True

    def hold(route: Route) -> None:
        if holding:
            held.append(route)
        else:
            route.continue_()

    page.route(re.compile(rf"scene-preview\?.*{CAFE}"), hold)
    _back_to_review(page).click()
    _is_back(page, review, row)
    tiles = page.get_by_role("region", name="Images").locator("img")
    page.wait_for_function(
        """() => [...document.querySelectorAll('[aria-label="Images"] img')]
          .filter(img => img.complete && img.naturalWidth > 0).length > 9"""
    )
    assert tiles.count() > 9
    drawn = (
        _image(page)
        .locator("img")
        .evaluate_all("all => all.filter(img => img.complete && img.naturalWidth > 0).length")
    )
    assert drawn == 0
    holding = False
    for route in held:
        route.continue_()
    _picture(page)


def _stands_still(page: Page) -> None:
    """An image's page slides in from the side."""
    page.wait_for_function("document.getAnimations().every(one => one.playState !== 'running')")


def test_on_a_phone_an_image_opened_from_the_review_goes_back_to_it(
    phone_page: Page, review: str, row: BatchRow, workspace_root: Path
) -> None:
    page = phone_page
    here = f"/listings/{row.name}/images"
    back = f"?review={review.split('/')[-2]}%2F{row.id}&image={CAFE}"
    page.goto(f"{review.split('/batches/')[0]}{here}/{CAFE}{back}")
    image = page.get_by_role("dialog", name=re.compile("^Image"))
    box = image.get_by_role("button", name=re.compile("^Design position"))
    box.wait_for(state="visible")
    _stands_still(page)
    at = box.bounding_box()
    assert at is not None
    x, y = at["x"] + at["width"] / 2, at["y"] + at["height"] / 2
    swipe(page, (x, y), (x + 30, y))
    image.get_by_role("button", name="Done").click()

    picture = image.get_by_role("img", name="Woman At A Cafe", exact=True)
    frame = picture.bounding_box()
    assert frame is not None
    middle = frame["y"] + frame["height"] / 2
    swipe(page, (frame["x"] + frame["width"] - 30, middle), (frame["x"] + 30, middle))
    page.wait_for_url(re.compile(rf"{here}/(?!{CAFE})[^?]+{re.escape(back)}$"))
    page.reload()
    image.get_by_role("button", name="Back to review").click()

    _is_back(page, review, row)
    assert set(_positions(workspace_root, row.name)) == {CAFE}


def test_on_a_phone_an_images_layers_are_saved_on_the_way_back(
    phone_page: Page, review: str, row: BatchRow, workspace_root: Path
) -> None:
    _add_a_badge(workspace_root, row.name)
    page = phone_page
    batch = review.split("/")[-2]
    page.goto(
        f"{review.split('/batches/')[0]}/listings/{row.name}/images/{CAFE}"
        f"?review={batch}%2F{row.id}&image={CAFE}"
    )
    card = page.get_by_role("region", name="Layers")
    card.get_by_role("button", name="Round badge", exact=True).click()
    card.get_by_role("textbox", name="Top line").fill("Hello")
    page.get_by_role("button", name="Back to review").click()

    _is_back(page, review, row)
    layers = workspace_root / "listings" / row.name / "layers" / f"{CAFE}.yaml"
    saved = yaml.safe_load(layers.read_text(encoding="utf-8"))["layers"]
    assert saved[0]["values"] == {"top": "Hello"}
