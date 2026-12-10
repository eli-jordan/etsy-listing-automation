"""Browser tests for the calibrator, one journey per template kind and per part of the page.

These cover the one thing no other layer can: that the React app, the FastAPI
endpoints and the real render pipeline actually work *together* in a
browser -- a drag reaching the server, a PNG coming back, and autosave writing
the template.yaml that `apply` will later read. The rail's grouping, search and
label keyboard, the label rules, the kind picker's report and the arrow-key
nudge are Vitest's (``TemplateRail``, ``LabelSearch``, ``LabelsBar``,
``KindPicker`` and ``QuadEditor`` tests).

They run against the built SPA served by FastAPI (see conftest), and skip
cleanly when playwright or its chromium build is missing, so they are part of
the ordinary suite rather than something you have to remember to run.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
import yaml

from tests.support.browser import drag, wait_for_decoded
from tests.support.workspace_files import read_workspace_yaml

pytestmark = pytest.mark.browser

COLOUR_MATRIX_TEMPLATE = "flat-lay-01"
MULTIPLE_TEMPLATE = "colour-chart-01"
HANDLE = "circle.quad-editor__handle"
PREVIEW_IMAGE = "img.quad-editor__image"
BOXES = ".quad-editor__box"

# The synthetic template sets' pixel sizes (scripts/generate_test_assets.py).
COLOUR_MATRIX_SIZE = (480, 576)
CHART_SIZE = (960, 576)


def _extent(box: list[dict]) -> tuple[float, float]:
    xs = [p["x"] for p in box]
    ys = [p["y"] for p in box]
    return max(xs) - min(xs), max(ys) - min(ys)


def _aspect(box: list[dict]) -> float:
    width, height = _extent(box)
    return width / height


def _deltas(before: list[dict], after: list[dict]) -> set[tuple[int, int]]:
    """How far each corner moved, rounded to whole pixels."""
    return {
        (round(moved["x"] - was["x"]), round(moved["y"] - was["y"]))
        for was, moved in zip(before, after, strict=True)
    }


def _template_config(workspace_root: Path, template: str) -> dict:
    config: dict = read_workspace_yaml(
        workspace_root / "mockup-templates" / template / "template.yaml"
    )
    return config


def _add_label_line(workspace_root: Path, template: str, label: str) -> None:
    """A label the seller wrote into ``template.yaml`` by hand."""
    path = workspace_root / "mockup-templates" / template / "template.yaml"
    with path.open("a", encoding="utf-8") as file:
        file.write(f"labels: [{label}]\n")


def _rail_row(page, name: str):
    """Wireframe 2a replaced the template dropdown with the rail, so picking a
    template is a click on its row. `data-template` is the hook rather than a
    presentational class: the row's look is still being worked on, and a test
    that breaks when a border-radius changes is worse than no test."""
    return page.locator(f".template-rail__item[data-template='{name}']")


def _select_template(page, name: str) -> None:
    row = _rail_row(page, name)
    row.wait_for()
    row.click()


def _selected_template(page) -> str | None:
    page.wait_for_selector(".template-rail__item--active")
    return page.locator(".template-rail__item--active").first.get_attribute("data-template")


def _rail_names(page) -> list[str]:
    return page.locator(".template-rail__item").evaluate_all(
        "rows => rows.map(r => r.dataset.template)"
    )


def _rail_pill(page, label: str):
    """The pill's × in the rail; the Labels bar has a chip of the same name."""
    rail = page.get_by_role("navigation", name="Templates")
    return rail.get_by_role("button", name=f"Remove {label}")


def _labels_bar(page):
    return page.get_by_role("group", name="Labels")


class TrafficLog:
    """Records matching *responses* from the moment it is created.

    Two things this gets right that `page.expect_response(...)` does not.
    It listens from construction rather than only inside a `with` block, so a
    response that arrives early is still seen -- under the whole suite these
    fired both early and late, failing a different test each run. And it waits
    on the response, not the request: a test that reads template.yaml straight
    after a PUT needs the server to have *finished*, not merely to have been
    asked. (Waiting on the request instead made that read race the write, and
    yaml.safe_load returned None on the half-written file.)

    Responses carry their request, so a payload assertion still works.
    """

    def __init__(self, page, needle: str) -> None:
        self.page = page
        self.entries: list[object] = []
        page.on(
            "response",
            lambda response: self.entries.append(response) if needle in response.url else None,
        )

    def wait_for(self, predicate, timeout_ms: int = 60_000):
        for _ in range(timeout_ms // 100):
            for response in list(self.entries):
                if predicate(response):
                    return response
            self.page.wait_for_timeout(100)
        raise AssertionError(f"no matching response in {timeout_ms}ms ({len(self.entries)} seen)")

    def wait_for_put(self):
        """The config save this log saw land."""
        return self.wait_for(lambda r: _method(r) == "PUT" and r.status == 200)


def _sent(response) -> dict:
    """The JSON body of the request that produced this response."""
    return json.loads(response.request.post_data or "{}")


def _method(response) -> str:
    return str(response.request.method)


def _renderer_config(response) -> dict:
    config: dict = _sent(response).get("renderer", {}).get("config", {})
    return config


COLOUR_SELECT = ".app__bar-field select"


def _wait_for_colours(page, count: int) -> None:
    """Wait for the colour dropdown to be *fully* populated.

    `wait_for_selector` returns as soon as the select exists, but its colours
    arrive with the template list refresh -- so reading the options straight
    after it can catch the list mid-build. That is a genuinely intermittent
    failure, not a slow machine, so the wait has to be on the count.
    """
    page.wait_for_function(
        f"() => document.querySelectorAll('{COLOUR_SELECT} option').length === {count}"
    )


def _colours(page) -> list[str]:
    return page.locator(f"{COLOUR_SELECT} option").all_inner_texts()


def _wait_for_box_count(page, count: int) -> None:
    page.wait_for_function(f"() => document.querySelectorAll('{BOXES}').length === {count}")


def _image_natural_size(page) -> list[int]:
    wait_for_decoded(page, PREVIEW_IMAGE)
    return page.evaluate(
        "() => { const i = document.querySelector('img.quad-editor__image');"
        "  return [i.naturalWidth, i.naturalHeight]; }"
    )


def _overlay_space(page) -> list[int]:
    """The coordinate space the box overlay is working in.

    This, not the image's own size, is what a dragged box is saved in. The
    editor renders a *downscale* now, so the two are different numbers for any
    photo bigger than the cap -- and reading the image instead is precisely the
    bug that would silently save every box several times too small.
    """
    page.wait_for_selector(".quad-editor__overlay")
    box = page.locator(".quad-editor__overlay").first.get_attribute("viewBox") or ""
    return [int(float(n)) for n in box.split()[2:]]


def _reload_on_template(page, name: str):
    """Reloads straight onto ``name`` and returns the first editor frame the server
    rendered for it."""
    _select_template(page, name)
    with page.expect_response(lambda r: "/preview" in r.url and r.status == 200) as response_info:
        page.reload()
        _select_template(page, name)
    return response_info.value


_PILL_FACTS = """() => {
  const field = document.querySelector('[aria-label^="Search templates"]');
  const box = field.parentElement;
  const x = box.querySelector('button[aria-label^="Remove"]');
  const pill = x.parentElement;
  const style = getComputedStyle(box);
  return {
    box: box.getBoundingClientRect().toJSON(),
    pill: pill.getBoundingClientRect().toJSON(),
    field: field.getBoundingClientRect().toJSON(),
    x: x.getBoundingClientRect().toJSON(),
    overflows: box.scrollWidth > box.clientWidth,
    padding: style.paddingLeft,
    background: style.backgroundColor,
    pillFont: getComputedStyle(pill).fontSize,
    small: getComputedStyle(document.documentElement).getPropertyValue("--text-sm").trim(),
  };
}"""


def test_the_rail_lists_decoded_thumbnails_holds_a_long_pill_and_opens_a_template(
    page, workspace_root: Path
) -> None:
    """The stylesheet pulls Caprasimo and Figtree from Google Fonts at runtime,
    so the console check doubles as the guard on that decision: a font request
    that starts erroring shows up here rather than as a silently plain page.

    A hand edit can pass the 30 characters a pill is sized for. It wraps
    inside the 228px box, and its × keeps its size. The app's own `.input`
    and `.tag` rules load after the box's, so this also proves its styles
    win them in a real stylesheet order."""
    long_label = "theme:averyveryverylonghandeditedlabelwithnospaces"
    _add_label_line(workspace_root, COLOUR_MATRIX_TEMPLATE, long_label)
    errors: list[str] = []
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.reload()
    page.wait_for_selector(PREVIEW_IMAGE)
    assert page.locator("h1").inner_text() == "Mockup Templates"
    listed = _rail_names(page)
    assert COLOUR_MATRIX_TEMPLATE in listed
    assert MULTIPLE_TEMPLATE in listed

    # Served by the thumbnail of the template's own photo -- if the endpoint 404s
    # or returns something that isn't a PNG, naturalWidth stays 0. `img.`
    # explicitly: a template with no photo renders a <span> tile wearing the
    # same class, and a span has no naturalWidth.
    page.wait_for_selector("img.template-rail__thumb")
    page.wait_for_function(
        "() => [...document.querySelectorAll('img.template-rail__thumb')]"
        ".every(i => i.complete && i.naturalWidth > 0)"
    )
    widths = page.locator("img.template-rail__thumb").evaluate_all(
        "imgs => imgs.map(i => i.naturalWidth)"
    )
    assert widths
    assert all(0 < w <= 160 for w in widths)

    page.get_by_role("combobox", name="Search templates").click()
    page.get_by_role("option", name=long_label).click()
    _rail_pill(page, long_label).wait_for()
    facts = page.evaluate(_PILL_FACTS)
    assert facts["box"]["width"] == 228
    assert not facts["overflows"]
    assert facts["pill"]["right"] <= facts["box"]["right"]
    assert facts["x"]["right"] <= facts["pill"]["right"]
    assert facts["x"]["width"] == 16
    assert facts["field"]["width"] >= 90
    assert facts["padding"] == "8.8px"
    assert facts["background"] == "rgb(249, 244, 237)"
    assert facts["pillFont"] == facts["small"]

    _select_template(page, COLOUR_MATRIX_TEMPLATE)
    page.wait_for_selector(COLOUR_SELECT)
    assert _selected_template(page) == COLOUR_MATRIX_TEMPLATE
    assert list(_image_natural_size(page)) == list(COLOUR_MATRIX_SIZE)
    assert errors == []


def test_the_rail_filter_lasts_until_the_page_is_left(page, workspace_root: Path) -> None:
    """Opening a template keeps the pills and text; leaving the page drops
    them (spec *Mockup Templates rail*)."""
    _add_label_line(workspace_root, COLOUR_MATRIX_TEMPLATE, "theme:christmas")
    _add_label_line(workspace_root, MULTIPLE_TEMPLATE, "theme:summer")
    page.reload()
    _rail_row(page, COLOUR_MATRIX_TEMPLATE).get_by_text("theme:christmas").wait_for()
    box = page.get_by_role("combobox", name="Search templates")
    box.click()
    page.get_by_role("option", name="theme:christmas").click()
    box.fill("flat")

    _select_template(page, COLOUR_MATRIX_TEMPLATE)
    page.wait_for_selector(COLOUR_SELECT)
    assert box.input_value() == "flat"
    assert _rail_pill(page, "theme:christmas").count() == 1

    page.get_by_role("link", name="Listings", exact=True).click()
    page.wait_for_selector(".template-rail", state="detached")
    page.go_back()
    page.wait_for_selector(".template-rail__item")
    assert box.input_value() == ""
    assert _rail_pill(page, "theme:christmas").count() == 0


def test_a_colour_set_previews_drags_saves_and_sends_its_print_realism(
    page, workspace_root: Path
) -> None:
    """The preview must be a real server render, not a client-side stand-in --
    the proof is that the browser *decoded* an image the server produced. The
    canvas asks for `scale=editor`, the cheap WebP frame a drag can afford;
    this set is 480x576, inside the cap, so it comes back at its own size.

    A row of pills used to sit between the tabs and the photo; the colour is a
    choice of one from a list. The overlay's space is told by the API, not
    measured off the image. Then the full loop the calibrator exists for:
    drag, save, and the geometry is on disk in the file the render stage reads."""
    first_frame = _reload_on_template(page, COLOUR_MATRIX_TEMPLATE)
    assert "scale=editor" in first_frame.url
    assert first_frame.headers["content-type"] == "image/webp"
    assert list(_image_natural_size(page)) == list(COLOUR_MATRIX_SIZE)

    _wait_for_colours(page, 4)
    assert _colours(page) == ["black", "blue-jean", "ivory", "moss"]
    assert _overlay_space(page) == list(COLOUR_MATRIX_SIZE)
    log = TrafficLog(page, "/preview")
    page.locator(COLOUR_SELECT).select_option("moss")
    log.wait_for(lambda r: _sent(r).get("colour") == "moss" and r.status == 200)
    assert page.locator(COLOUR_SELECT).input_value() == "moss"

    # Dragging a handle moves it and re-renders, then autosave writes the box.
    original = _template_config(workspace_root, COLOUR_MATRIX_TEMPLATE)["bounding_box"]
    page.wait_for_selector(HANDLE)
    before = page.locator(HANDLE).first.bounding_box()
    assert before is not None
    with page.expect_response(lambda r: "/preview" in r.url and r.status == 200):
        drag(page, page.locator(HANDLE).first, 100, 70)
    after = page.locator(HANDLE).first.bounding_box()
    assert after is not None
    assert (after["x"], after["y"]) != (before["x"], before["y"])
    TrafficLog(page, "/config").wait_for_put()
    page.wait_for_selector("text=Saved")
    saved = _template_config(workspace_root, COLOUR_MATRIX_TEMPLATE)
    assert saved["kind"] == "colour-matrix"
    assert saved["bounding_box"] != original
    assert len(saved["bounding_box"]) == 4

    # Pressed in the middle, well away from any corner handle, the whole box
    # slides: one delta shared by all four corners, so it kept its shape.
    saves = TrafficLog(page, "/config")
    drag(page, page.locator(".quad-editor__polygon").first, 60, 40)
    saves.wait_for_put()
    moved = _deltas(
        saved["bounding_box"],
        _template_config(workspace_root, COLOUR_MATRIX_TEMPLATE)["bounding_box"],
    )
    assert len(moved) == 1
    assert moved != {(0, 0)}

    # The wrinkle control is named for what it does to the photograph, but it
    # still writes `renderer.config.displace`; the shading presets write a
    # blend mode; and a test design re-renders against it.
    log = TrafficLog(page, "/preview")
    page.get_by_label("Follow fabric wrinkles").check()
    log.wait_for(lambda r: _renderer_config(r).get("displace", {}).get("enabled") is True)
    page.get_by_role("button", name="Rich").click()
    log.wait_for(lambda r: _renderer_config(r).get("shade", {}).get("blend") == "multiply")
    page.get_by_label("Test design").select_option("bundled-on-dark")
    log.wait_for(lambda r: _sent(r).get("design") == "bundled-on-dark")

    # A colour set has one box and it is always selected, so hiding the outline
    # leaves no chrome at all -- unlike a chart, where the toggle only hides the
    # boxes you are not working on.
    page.get_by_role("switch", name="Show design box").uncheck()
    _wait_for_box_count(page, 0)
    assert page.locator(HANDLE).count() == 0


def test_the_preview_tab_renders_full_size_reddens_on_a_move_and_approves(
    page, workspace_root: Path
) -> None:
    """The canvas renders small so dragging is instant, and this tab renders the
    real thing. Opening it is the ask; every tile is a real server render, so
    this waits for the count rather than for the tiles, which are placeholders
    from the start. A 140px tile cannot answer the questions calibration is
    about, so a tile opens at full size. A view you approve from must never
    quietly be a picture of an older box than the one on screen, and a nudge is
    not a request for minutes of full-size work, so a move reddens Re-render
    instead of re-running. "Approve & mark calibrated" is a save: status is
    derived, so the observable effect is template.yaml."""
    _select_template(page, COLOUR_MATRIX_TEMPLATE)
    page.wait_for_selector(PREVIEW_IMAGE)
    # Mounted behind the canvas, and therefore genuinely hidden: the panel
    # sets `display: flex`, which beats the user agent's `[hidden]` rule,
    # so without an explicit hidden case the tab switches nothing.
    assert not page.locator(".preview-grid").is_visible()

    log = TrafficLog(page, "/preview")
    page.get_by_role("tab", name="Preview").click()
    full = log.wait_for(lambda r: "scale=full" in r.url and r.status == 200)
    assert full.headers["content-type"] == "image/png"
    assert page.locator(".preview-grid__tile").count() == 4
    page.wait_for_function(
        "() => document.querySelectorAll('.preview-grid__tile img').length === 4"
    )
    page.wait_for_selector("text=4 / 4")

    page.locator(".preview-grid__open").first.click()
    dialog = page.locator(".lightbox")
    dialog.wait_for()
    wait_for_decoded(page, ".lightbox__image")
    natural = page.evaluate("() => document.querySelector('.lightbox__image').naturalWidth")
    assert natural == COLOUR_MATRIX_SIZE[0]
    page.keyboard.press("Escape")
    assert dialog.count() == 0

    re_render = page.get_by_role("button", name="Re-render")
    assert "btn-danger" not in (re_render.get_attribute("class") or "")
    page.get_by_role("tab", name="Calibrate").click()
    page.wait_for_selector(HANDLE)
    drag(page, page.locator(HANDLE).first, 60, 40, steps=6)
    log = TrafficLog(page, "scale=full")
    page.get_by_role("tab", name="Preview").click()
    page.wait_for_function(
        "() => document.querySelector('.preview-grid__actions .btn-danger') !== null"
    )
    # The tiles that are up are the ones already rendered, untouched.
    assert page.locator(".preview-grid__tile img").count() == 4
    assert log.entries == []

    saves = TrafficLog(page, "/config")
    page.get_by_role("button", name="Approve & mark calibrated").click()
    saves.wait_for_put()
    assert _template_config(workspace_root, COLOUR_MATRIX_TEMPLATE)["kind"] == "colour-matrix"


def test_a_label_reaches_template_yaml_survives_a_reload_and_a_rename_moves_the_template(
    page, workspace_root: Path
) -> None:
    """The chip waits for the save, the file holds what was saved, and removing
    the last label takes the key out of the file again (spec *Storage*). Then a
    double-click on the name renames the template's folder."""
    from playwright.sync_api import expect

    _select_template(page, COLOUR_MATRIX_TEMPLATE)
    bar = _labels_bar(page)
    saves = TrafficLog(page, "/config")

    bar.get_by_role("button", name="Add label").click()
    field = bar.get_by_role("textbox", name="Add a label")
    field.fill("Road  Trip")
    field.press("Enter")
    saves.wait_for_put()
    bar.get_by_text("road trip").wait_for()
    assert bar.get_by_role("textbox", name="Add a label").count() == 0
    assert bar.get_by_role("button", name="Add label").evaluate(
        "button => button === document.activeElement"
    )
    assert _template_config(workspace_root, COLOUR_MATRIX_TEMPLATE)["labels"] == ["road trip"]
    _rail_row(page, COLOUR_MATRIX_TEMPLATE).get_by_text("road trip").wait_for()

    page.reload()
    _select_template(page, COLOUR_MATRIX_TEMPLATE)
    _labels_bar(page).get_by_text("road trip").wait_for()

    saves = TrafficLog(page, "/config")
    _labels_bar(page).get_by_role("button", name="Remove road trip").click()
    saves.wait_for_put()
    _labels_bar(page).get_by_text("road trip").wait_for(state="detached")
    assert "labels" not in _template_config(workspace_root, COLOUR_MATRIX_TEMPLATE)

    page.locator(".app__crumb").dblclick()
    name = page.get_by_label("Template name")
    name.fill("renamed-template")
    name.press("Enter")

    expect(page.locator(".app__crumb")).to_have_text("renamed-template")
    expect(page.locator('[data-template="renamed-template"]')).to_be_visible()
    assert (workspace_root / "mockup-templates" / "renamed-template" / "template.yaml").is_file()


def test_the_calibrator_names_positioned_listings_and_leaves_them_alone(
    page, workspace_root: Path
) -> None:
    """Saving geometry may put a listing's own position outside the limits, so
    the calibrator names those listings around the save, and never edits one."""
    box = [{"x": 150, "y": 130}, {"x": 340, "y": 120}, {"x": 350, "y": 390}, {"x": 140, "y": 400}]
    listing = workspace_root / "listings" / "take-a-hike" / "listing.yaml"
    document = yaml.safe_load(listing.read_text(encoding="utf-8"))
    document["template_positions"] = {
        COLOUR_MATRIX_TEMPLATE: {"bounding_box": box},
        MULTIPLE_TEMPLATE: {"placements": {"fixture-placement-1": {"bounding_box": box}}},
    }
    listing.write_text(yaml.safe_dump(document), encoding="utf-8")
    written = listing.read_bytes()
    page.reload()

    _select_template(page, MULTIPLE_TEMPLATE)
    note = page.get_by_role("note")
    note.filter(has_text="take-a-hike (fixture-placement-1)").wait_for()

    _select_template(page, COLOUR_MATRIX_TEMPLATE)
    page.wait_for_selector(HANDLE)
    note.filter(
        has_text="1 listing holds its own position on this template: take-a-hike."
    ).wait_for()
    saves = TrafficLog(page, "/config")
    drag(page, page.locator(HANDLE).first, 40, 30, steps=5)
    saves.wait_for_put()

    page.get_by_text("Saved a moment ago").wait_for()
    assert "take-a-hike" in note.inner_text()
    assert listing.read_bytes() == written


def test_a_chart_is_edited_on_the_photo_in_its_true_coordinate_space(
    page, workspace_root: Path
) -> None:
    """A chart's boxes are edited entirely on the photo: there is no
    bounding-box panel, and assigning a colour is a caption on the box itself.

    The chart is 960px wide, past the 900px editor cap, so the image on screen
    (smaller: the performance change) and the space its boxes live in (the
    photo's true one: what keeps Save writing coordinates the render stage reads
    back) genuinely differ. A pointer travel of (60, 40) screen px must land as
    that travel times the overlay's scale -- read off the real SVG -- and not as
    60 and 40 photo pixels."""
    first_frame = _reload_on_template(page, MULTIPLE_TEMPLATE)
    assert first_frame.headers["content-type"] == "image/webp"
    assert _overlay_space(page) == list(CHART_SIZE)
    assert _image_natural_size(page)[0] < CHART_SIZE[0]
    _drag_moves_the_box_in_photo_pixels(page, workspace_root)
    _shift_drag_resizes_without_reshaping(page, workspace_root)
    _boxes_select_and_their_menu_stays_inside_the_pane(page)
    _an_added_box_is_selected_and_its_caption_takes_a_colour(page, workspace_root)

    page.locator(".quad-editor").click(position={"x": 5, "y": 5})
    page.keyboard.press("Delete")
    _wait_for_box_count(page, 3)

    # The selected box keeps its handles -- the toggle is for judging the
    # render, not for giving up the ability to fix it -- and the captions are
    # chrome too, so they go with the outlines.
    page.get_by_role("switch", name="Show all design boxes").uncheck()
    _wait_for_box_count(page, 1)
    assert page.locator(HANDLE).count() == 4
    assert page.locator(".quad-editor__label").count() == 1


def _drag_moves_the_box_in_photo_pixels(page, workspace_root: Path) -> None:
    original = _template_config(workspace_root, MULTIPLE_TEMPLATE)["placements"][0]
    page.wait_for_selector(HANDLE)
    overlay = page.locator(".quad-editor__overlay").bounding_box()
    assert overlay is not None
    scale = max(CHART_SIZE[0] / overlay["width"], CHART_SIZE[1] / overlay["height"])
    assert scale > 1.2  # genuinely not the identity
    saves = TrafficLog(page, "/config")
    drag(page, page.locator(".quad-editor__polygon").first, 60, 40)
    saves.wait_for_put()
    page.wait_for_selector("text=Saved")

    saved = _template_config(workspace_root, MULTIPLE_TEMPLATE)["placements"][0]
    # One screen pixel of rounding is `scale` photo pixels.
    for before, after in zip(original["bounding_box"], saved["bounding_box"], strict=True):
        assert after["x"] - before["x"] == pytest.approx(60 * scale, abs=scale)
        assert after["y"] - before["y"] == pytest.approx(40 * scale, abs=scale)


def _shift_drag_resizes_without_reshaping(page, workspace_root: Path) -> None:
    """A print placed right and simply too small should not have to be fixed by
    dragging four corners by four different amounts. "Same shape" is a statement
    about the saved geometry: the box grows and its aspect ratio survives."""
    before = _template_config(workspace_root, MULTIPLE_TEMPLATE)["placements"][0]["bounding_box"]
    saves = TrafficLog(page, "/config")
    # The bottom-right handle of the selected box.
    drag(page, page.locator(HANDLE).nth(2), 60, 60, holding="Shift")
    saves.wait_for_put()

    after = _template_config(workspace_root, MULTIPLE_TEMPLATE)["placements"][0]["bounding_box"]
    assert after != before
    assert _extent(after)[0] > _extent(before)[0]
    assert _aspect(after) == pytest.approx(_aspect(before), rel=0.02)


def _boxes_select_and_their_menu_stays_inside_the_pane(page) -> None:
    """Handles are the answer to "which one am I editing?" -- only the selected
    box wears them. Opened on the bottom-right corner of the rightmost box, the
    menu would overflow the clipping preview pane in real layout, so it must be
    pulled back inside it."""
    boxes = page.locator(BOXES)
    assert boxes.count() == 2
    assert page.locator(".quad-editor__label").count() == 2

    polygon = page.locator(".quad-editor__polygon").nth(1)
    box = polygon.bounding_box()
    assert box is not None
    polygon.click(button="right", position={"x": box["width"] * 0.9, "y": box["height"] * 0.9})
    page.wait_for_selector(".quad-editor__menu")
    inside = page.evaluate(
        """() => {
          const menu = document.querySelector('.quad-editor__menu');
          let clip = null;
          for (let el = menu.parentElement; el && el !== document.body; el = el.parentElement) {
            const s = getComputedStyle(el);
            if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { clip = el; break; }
          }
          const c = clip ? clip.getBoundingClientRect()
                         : { right: innerWidth, bottom: innerHeight };
          const m = menu.getBoundingClientRect();
          return { fits: m.right <= c.right && m.bottom <= c.bottom, m: [m.right, m.bottom],
                   c: [c.right, c.bottom] };
        }"""
    )
    assert inside["fits"], inside
    items = page.locator(".quad-editor__menu button").all_inner_texts()
    assert items == ["Duplicate", "Bring to front", "Delete ⌫"]
    page.get_by_role("menuitem", name="Duplicate").click()
    _wait_for_box_count(page, 3)

    boxes.nth(1).click()
    assert boxes.nth(1).locator(HANDLE).count() == 4
    assert boxes.nth(0).locator(HANDLE).count() == 0


def _an_added_box_is_selected_and_its_caption_takes_a_colour(page, workspace_root: Path) -> None:
    """2a puts Add box *on* the photo: a new box lands selected and draggable,
    with no drawing mode to enter first. A box with no colour yet says so, in
    place, and the caption *is* the field: click it, type, and it is that
    placement's colour in template.yaml."""
    page.get_by_role("button", name="+ Add box").click()
    _wait_for_box_count(page, 4)
    assert page.locator(BOXES).nth(3).locator(HANDLE).count() == 4
    assert page.locator(".quad-editor__label--empty").count() == 1

    saves = TrafficLog(page, "/config")
    page.locator(".quad-editor__label--empty").click()
    page.get_by_label("Colour for box 4").fill("ivory")
    saves.wait_for(
        lambda r: (
            _method(r) == "PUT"
            and r.status == 200
            and _sent(r)["config"]["placements"][-1].get("colour") == "ivory"
        )
    )
    saved = _template_config(workspace_root, MULTIPLE_TEMPLATE)
    assert saved["kind"] == "multiple"
    assert len(saved["placements"]) == 4
    assert saved["placements"][-1]["colour"] == "ivory"


def _photo_folder(workspace_root: Path, name: str, files: dict[str, str]) -> None:
    """A template the way the seller makes one: a folder of photos, here copies of the
    colour set's ``black`` and ``ivory`` photos under the given filenames."""
    folder = workspace_root / "mockup-templates" / name
    folder.mkdir()
    source = workspace_root / "mockup-templates" / COLOUR_MATRIX_TEMPLATE
    for filename, colour in files.items():
        (folder / filename).write_bytes((source / f"{colour}.png").read_bytes())


def _open_kind_picker(page, name: str) -> None:
    page.reload()
    _select_template(page, name)
    page.wait_for_selector(".kind-picker")
    assert _selected_template(page) == name


def test_the_kind_picker_calibrates_a_single_and_a_colour_set_from_scratch(
    page, workspace_root: Path
) -> None:
    """Each kind can actually be *calibrated* from scratch, not just edited once
    it already has a template.yaml. The calibrator does not create templates, so
    this puts the folder there and starts where the calibrator starts: the kind
    picker taking over the workspace."""
    _photo_folder(workspace_root, "lifestyle-01", {"black.png": "black"})
    _open_kind_picker(page, "lifestyle-01")
    page.get_by_role("radio", name="Single one photo, one garment").check()
    kind_log = TrafficLog(page, "/kind")
    page.get_by_role("button", name="Start calibrating →").click()
    kind_log.wait_for(lambda r: _method(r) == "POST" and r.status == 200)

    page.wait_for_selector(PREVIEW_IMAGE)
    page.wait_for_selector(HANDLE)
    assert page.get_by_role("button", name="Save template.yaml").count() == 0
    saved = _template_config(workspace_root, "lifestyle-01")
    assert saved["kind"] == "single"
    # ADR-0014: a scene kind uses the fixed filename, so whatever the folder
    # called its photo is gone by now.
    assert (workspace_root / "mockup-templates" / "lifestyle-01" / "scene.png").is_file()
    assert not (workspace_root / "mockup-templates" / "lifestyle-01" / "black.png").exists()

    # One box, always selected: without the toggle there was no way to get the
    # outline and its four handles off the artwork being judged.
    page.get_by_role("switch", name="Show design box").uncheck()
    _wait_for_box_count(page, 0)
    assert page.locator(HANDLE).count() == 0

    _photo_folder(workspace_root, "flat-lay-02", {"black.png": "black", "ivory.png": "ivory"})
    _open_kind_picker(page, "flat-lay-02")
    # The picker reports what each filename will be taken as before anything
    # is committed.
    page.wait_for_selector(".kind-picker__file")
    listed = page.locator(".kind-picker__filename").all_inner_texts()
    assert sorted(listed) == ["black.png", "ivory.png"]
    kind_log = TrafficLog(page, "/kind")
    page.get_by_role("button", name="Start calibrating →").click()
    kind_log.wait_for(lambda r: _method(r) == "POST" and r.status == 200)

    _wait_for_colours(page, 2)
    assert sorted(_colours(page)) == ["black", "ivory"]
