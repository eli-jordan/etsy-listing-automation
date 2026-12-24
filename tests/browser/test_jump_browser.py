"""Search and jump: Ctrl K over any page, on the built app and the real server."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest

from tests.support import orders
from tests.support.browser import eventually, open_listing, origin
from tests.support.builders import copy_listing
from tests.support.telemetry import recorded

pytestmark = pytest.mark.browser

MOVING = """window.moved = new Promise((done) => {
  const painted = (run) => requestAnimationFrame(() => requestAnimationFrame(run));
  const what = (a) => [a.transitionProperty, a.effect.getTiming().duration];
  const look = () => painted(() => done(document.getAnimations().map(what)));
  addEventListener('keydown', look, { once: true });
})"""
"""Each transition running two frames after the next key, and how long it is, in ms."""


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    for name in ("christmas-2026-elfie", "christmas-2026-gnome", "an-elfie-tee"):
        copy_listing(workspace_root, name)
    orders.seed_custom_orders(workspace_root)
    return workspace_root


@pytest.fixture
def box(page: Any) -> Any:
    page.goto(f"{origin(page)}/")
    page.locator(".stat-card").first.wait_for()
    return page.get_by_role("dialog", name="Search or jump to")


def _highlighted(page: Any) -> Any:
    return page.get_by_role("option", selected=True)


def test_it_finds_a_listing_from_inside_a_field_and_opens_it(page: Any, box: Any, expect) -> None:
    page.goto(f"{origin(page)}/listings")
    search = page.get_by_placeholder("Search listings…")
    search.fill("elf")

    page.keyboard.press("ControlOrMeta+k")
    expect(box.get_by_role("combobox")).to_be_focused()
    page.keyboard.type("elfie")
    expect(box.get_by_role("option")).to_have_text(
        [re.compile("an-elfie-tee"), re.compile("christmas-2026-elfie")]
    )
    page.keyboard.press("Escape")
    expect(box).to_have_count(0)
    expect(search).to_be_focused()
    expect(search).to_have_value("elf")

    page.keyboard.press("ControlOrMeta+k")
    page.keyboard.type("christmas elfie")
    expect(_highlighted(page)).to_contain_text("christmas-2026-elfie")
    page.keyboard.press("Enter")
    page.wait_for_url("**/listings/christmas-2026-elfie")
    expect(page.get_by_role("heading", name="christmas-2026-elfie")).to_be_visible()
    expect(box).to_have_count(0)


def test_it_goes_back_to_what_was_opened_after_a_reload(page: Any, box: Any, expect) -> None:
    open_listing(page, "christmas-2026-gnome")
    page.goto(f"{origin(page)}/orders/{orders.PICK}")
    page.get_by_role("heading", name=f"#{orders.PICK}").wait_for()
    page.goto(f"{origin(page)}/listings/never-was")
    page.get_by_role("button", name="Search or jump to").wait_for()
    page.goto(f"{origin(page)}/")

    page.get_by_role("button", name="Search or jump to").click()
    back = box.get_by_role("group", name="Back to").get_by_role("option")
    expect(back).to_have_text([re.compile("Hannah"), re.compile("christmas-2026-gnome")])
    expect(box.get_by_role("group", name="Orders").get_by_role("option")).to_have_count(3)
    # The highlight stays on the listing if the listings came before the orders.
    page.keyboard.press("ArrowUp")
    expect(_highlighted(page)).to_contain_text("Hannah")
    page.keyboard.press("ArrowDown")
    expect(_highlighted(page)).to_contain_text("christmas-2026-gnome")
    page.keyboard.press("Enter")
    page.wait_for_url("**/listings/christmas-2026-gnome")


def test_typing_asks_for_nothing_and_a_still_pointer_leaves_the_highlight(
    page: Any, box: Any, expect
) -> None:
    page.keyboard.press("ControlOrMeta+k")
    third = box.get_by_role("option").nth(2).bounding_box()
    page.mouse.move(third["x"] + 40, third["y"] + 20)
    page.wait_for_load_state("networkidle")

    asked: list[str] = []
    page.on("request", lambda r: r.resource_type in ("fetch", "xhr") and asked.append(r.url))
    page.keyboard.type("christmas", delay=20)
    options = box.get_by_role("option")
    expect(options).to_have_count(2)
    assert not [url for url in asked if "/api/telemetry" not in url]
    expect(options.first).to_have_attribute("aria-selected", "true")


def test_what_is_known_shows_while_a_list_is_on_its_way(page: Any, box: Any, expect) -> None:
    held: list[Any] = []

    def hold(route: Any) -> None:
        held.append(route)

    page.route("**/api/listings", hold)
    page.goto(f"{origin(page)}/batches")
    page.get_by_role("button", name="Search or jump to").wait_for()
    page.keyboard.press("ControlOrMeta+k")
    page.keyboard.type("new")
    expect(_highlighted(page)).to_contain_text("New listing")
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("elfie")
    expect(box.get_by_role("status")).to_contain_text("Loading")
    eventually(page, lambda: held, "the listings asked for")
    for route in held:
        route.continue_()
    expect(box.get_by_role("option")).to_have_count(2)


def test_its_code_comes_even_while_the_page_draws_every_frame(page: Any, box: Any, expect) -> None:
    page.add_init_script("""
      window.requestIdleCallback = () => 0;
      requestAnimationFrame(function draw() { requestAnimationFrame(draw); });
    """)
    with page.expect_response(re.compile(r"/JumpBox-")) as own_code:
        page.goto(f"{origin(page)}/")
    assert own_code.value.ok


@pytest.mark.parametrize("loaded", [True, False], ids=["loaded", "not loaded"])
def test_a_result_loaded_ahead_is_on_the_page_before_its_press_is_over(
    page: Any, box: Any, expect, *, loaded: bool
) -> None:
    """A browser puts work that is left for later off until after its next frame, or several."""
    order = f"/api/orders/{orders.PICK}"
    answers: list[Any] = []
    page.on("requestfinished", lambda r: r.url.endswith(order) and answers.append(r))
    if not loaded:
        page.route(f"**{order}", lambda route: None)
    page.keyboard.press("ControlOrMeta+k")
    expect(box.get_by_role("combobox")).to_be_focused()
    page.keyboard.type(str(orders.PICK))
    expect(_highlighted(page)).to_contain_text(f"#{orders.PICK}")
    if loaded:
        eventually(page, lambda: answers, "the order loaded ahead")

    shown = page.evaluate("""() => {
      const enter = new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true});
      document.activeElement.dispatchEvent(enter);
      return document.querySelector('h1').textContent;
    }""")

    assert shown == (f"#{orders.PICK}" if loaded else "Dashboard")
    page.wait_for_url(f"**/orders/{orders.PICK}")


def test_its_keys_never_step_from_an_order_to_the_next(page: Any, box: Any, expect) -> None:
    page.goto(f"{origin(page)}/orders/{orders.PICK}")
    strip = page.get_by_role("navigation", name="Orders that need you")
    strip.get_by_role("link", name="Next: ").wait_for()
    here = page.url
    # Some letters may come before the box's code.
    page.keyboard.press("ControlOrMeta+k")
    page.keyboard.type("jk")
    expect(box.get_by_role("combobox")).to_have_value("jk")
    page.keyboard.press("ControlOrMeta+k")
    expect(box).to_have_count(0)
    page.wait_for_timeout(300)
    assert page.url == here

    page.keyboard.press("j")
    page.wait_for_url(lambda url: url != here)


def test_it_stays_shut_over_a_dialog_and_on_a_phone(
    page: Any, phone_page: Any, box: Any, expect
) -> None:
    page.goto(f"{origin(page)}/listings")
    page.get_by_role("row", name=re.compile("gnome")).get_by_role("button", name="Delete").click()
    expect(page.get_by_role("dialog")).to_have_count(1)
    page.keyboard.press("ControlOrMeta+k")
    page.wait_for_timeout(300)
    expect(box).to_have_count(0)

    phone_page.keyboard.press("ControlOrMeta+k")
    phone_page.wait_for_timeout(300)
    expect(phone_page.get_by_role("dialog")).to_have_count(0)
    expect(phone_page.get_by_role("button", name="Search or jump to")).to_have_count(0)


def test_what_is_typed_before_its_code_comes_is_for_the_box(page: Any, box: Any, expect) -> None:
    held: list[Any] = []

    def hold(route: Any) -> None:
        held.append(route)

    page.route("**/assets/JumpBox-*.js", hold)
    page.goto(f"{origin(page)}/listings")
    search = page.get_by_placeholder("Search listings…")
    search.focus()
    page.keyboard.press("ControlOrMeta+k")
    page.keyboard.type("elf")
    expect(search).to_have_value("")
    eventually(page, lambda: held, "the box's code asked for")
    held[0].continue_()
    expect(box.get_by_role("combobox")).to_have_value("elf")


def test_its_code_comes_with_the_first_page_and_opening_it_is_timed(
    page: Any, calibrator_server: str, tmp_path: Path
) -> None:
    with recorded(tmp_path, flush_seconds=0.1) as timings:
        with page.expect_response("**/assets/JumpBox-*.js") as own_code:
            page.goto(f"{calibrator_server}/")
        assert own_code.value.ok
        page.keyboard.press("ControlOrMeta+k")
        page.get_by_role("combobox").wait_for()
        page.wait_for_timeout(200)
        page.evaluate("window.dispatchEvent(new Event('pagehide'))")
        page.wait_for_timeout(500)
    waits = timings.query("SELECT duration_ms, attributes FROM event WHERE name = 'open jump'")
    assert len(waits) == 1
    assert '"finished": true' in waits[0]["attributes"]


def test_it_moves_nothing_for_people_who_ask_for_less_motion(page: Any, box: Any) -> None:
    page.keyboard.press("ControlOrMeta+k")
    box.wait_for()
    page.keyboard.press("Escape")
    runs = []
    for motion in ("no-preference", "reduce"):
        page.emulate_media(reduced_motion=motion)
        page.evaluate(f"() => {{ {MOVING} }}")
        page.keyboard.press("ControlOrMeta+k")
        runs.append(page.evaluate("window.moved"))
        page.keyboard.press("Escape")
    moved, still = runs
    assert {name for name, _ in moved} == {"opacity", "translate"}
    assert all(duration <= 180 for _, duration in moved)
    assert still == []
