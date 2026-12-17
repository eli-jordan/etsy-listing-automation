"""Browser tests for a listing's artwork (multi-artwork plan, PRs 2 and 3):
split into light and dark, pick both files, reload and see both; go back to
one design from two files and choose one; drop a PNG on the strip; give Moss
its own design and take it back. Asserted on the
`listing.yaml` the UI wrote and on pictures the browser actually decoded,
like the rest of this layer.

Acceptance 2 (switch to light/dark and pick both), 3 (a partial pair
survives a reload) and 4 (a colour's own file, and back).
"""

from __future__ import annotations

import re
import shutil
from io import BytesIO
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image

from tests.support.browser import open_listing, origin, wait_for_listing
from tests.support.builders import edit_listing
from tests.support.scenes import expected_scene

pytestmark = pytest.mark.browser

HIKE = "designs/take-a-hike.png"
DARK_INK = "designs/dark-ink.png"
LIGHT_INK = "designs/light-ink.png"


def _designs(workspace_root: Path) -> None:
    for ref in (DARK_INK, LIGHT_INK):
        shutil.copy(workspace_root / HIKE, workspace_root / ref)


def _wait_for_design(page: Any, workspace_root: Path, expected: object) -> None:
    wait_for_listing(page, workspace_root, lambda listing: listing.get("design") == expected)


def _card(page: Any, title: str) -> Any:
    return page.locator(".design-row--slot", has=page.get_by_text(title, exact=True))


def _pick_recent(page: Any, name: str) -> None:
    page.locator(".add-panel").get_by_role("button", name=re.compile(rf"^{name} ")).click()


def test_split_pick_both_files_reload_link_back_to_one_and_drop_a_new_one(
    page: Any, workspace_root: Path
) -> None:
    _designs(workspace_root)
    open_listing(page)

    page.get_by_role("button", name="Use different designs on light & dark shirts").click()
    _wait_for_design(page, workspace_root, {"on-light": HIKE, "on-dark": HIKE})

    page.get_by_role("button", name="Change design for light shirts").click()
    _pick_recent(page, "dark-ink")
    page.get_by_role("button", name="Change design for dark shirts").click()
    _pick_recent(page, "light-ink")
    _wait_for_design(page, workspace_root, {"on-light": DARK_INK, "on-dark": LIGHT_INK})

    page.reload()
    page.get_by_role("heading", name="take-a-hike").wait_for(state="visible")
    assert "dark-ink" in _card(page, "For light shirts").inner_text()
    assert "light-ink" in _card(page, "For dark shirts").inner_text()
    assert page.get_by_role("button", name="Use one design for all shirts").is_visible()

    # The stage renders the previewed colour with its resolved file, and the
    # browser really decoded it -- not a bare photo, and not a broken image.
    stage = page.locator(".preview-stage--large img")
    stage.wait_for(state="visible")
    assert "/scene-preview?" in (stage.get_attribute("src") or "")
    page.wait_for_function(
        "img => img.complete && img.naturalWidth > 0", arg=stage.element_handle()
    )

    # Back to one design, choosing which of the pair every shirt prints.
    page.get_by_role("button", name="Use one design for all shirts").click()
    dialog = page.get_by_role("dialog", name="Which design should every shirt print?")
    confirm = dialog.get_by_role("button", name="Use one design")
    assert confirm.is_disabled()

    dialog.get_by_role("radio", name=re.compile("light-ink")).click()
    confirm.click()

    _wait_for_design(page, workspace_root, {"default": LIGHT_INK})
    assert page.get_by_role(
        "button", name="Use different designs on light & dark shirts"
    ).is_visible()

    # The drop target is the one design on show: a dropped PNG lands in ``designs/`` and
    # becomes ``design.default``, and the listing stays on one design.
    buffer = BytesIO()
    Image.new("RGBA", (64, 64), (30, 90, 200, 255)).save(buffer, format="PNG")
    _card(page, "For all shirts").wait_for(state="visible")

    _drop_png(page, ".design-row--slot", "sunset-ridge.png", buffer.getvalue())

    _wait_for_design(page, workspace_root, {"default": "designs/sunset-ridge.png"})
    assert (workspace_root / "designs" / "sunset-ridge.png").read_bytes() == buffer.getvalue()
    assert "sunset-ridge" in _card(page, "For all shirts").inner_text()


def test_an_empty_pair_survives_a_reload(page: Any, workspace_root: Path) -> None:
    edit_listing(workspace_root, design={})
    open_listing(page)

    page.get_by_role("button", name="Use different designs on light & dark shirts").click()
    _wait_for_design(page, workspace_root, {"on-light": None, "on-dark": None})

    page.reload()
    page.get_by_role("heading", name="take-a-hike").wait_for(state="visible")
    assert page.get_by_role("button", name="Use one design for all shirts").is_visible()
    assert "Choose the design for light shirts" in _card(page, "For light shirts").inner_text()
    assert "Choose the design for dark shirts" in _card(page, "For dark shirts").inner_text()


MOSS_SPECIAL = "designs/moss-special.png"


def _assert_shows_scene(page: Any, image: Any, expected_png: bytes) -> None:
    """Verify the decoded stage image matches ``expected_png`` visually (``scale=editor``
    serves lossy WebP) and that its ``scale=full`` URL matches byte-for-byte."""
    page.wait_for_function("img => img.complete && img.naturalWidth > 0", arg=image)
    src = image.get_attribute("src")
    assert src is not None
    response = page.request.get(origin(page) + src)
    assert response.ok, response.status
    with (
        Image.open(BytesIO(bytes(response.body()))) as shown_img,
        Image.open(BytesIO(expected_png)) as expected_img,
    ):
        actual = shown_img.convert("RGB")
        expected = expected_img.convert("RGB")
        if expected.size != actual.size:
            expected = expected.resize(actual.size, Image.Resampling.LANCZOS)
        diff = np.abs(np.asarray(actual, dtype=np.int16) - np.asarray(expected, dtype=np.int16))
        assert float(diff.mean()) < 3.0
    full_src = src.replace("scale=editor", "scale=full")
    full = page.request.get(origin(page) + full_src)
    assert full.ok, full.status
    assert bytes(full.body()) == expected_png


def _stage_once_saved(page: Any, template: str, before: str) -> Any:
    """The large preview of ``template``, once its URL no longer carries the
    design signature ``before`` -- a save has landed and the picture is the
    newly saved listing's."""
    selector = f".preview-stage--large img[src*='template={template}']"
    page.wait_for_function(
        "([sel, before]) => { const img = document.querySelector(sel);"
        " return img !== null && !img.src.endsWith('v=' + before); }",
        arg=[selector, before],
    )
    return page.locator(selector).element_handle()


def _signature(page: Any) -> str:
    """The saved design's signature on the Variants stage's picture."""
    stage = page.locator(".preview-stage--large img")
    stage.wait_for(state="visible")
    return (stage.get_attribute("src") or "").rsplit("v=", 1)[1]


def test_give_moss_its_own_design_and_return_it_to_automatic(
    page: Any,
    workspace_root: Path,
) -> None:
    """Acceptance 4, and 5 for a colour's own design: Moss prints its own file
    on the Variants stage and on its layer of a two-colour Listing Images
    scene, then goes back to the design for all shirts."""
    with Image.open(workspace_root / HIKE) as hike:
        Image.new("RGBA", hike.size, (40, 200, 60, 255)).save(workspace_root / MOSS_SPECIAL)
    edit_listing(
        workspace_root,
        design={"default": HIKE},
        media=[{"template": "flat-lay-01", "colour": "moss"}, {"template": "colour-chart-01"}],
    )
    open_listing(page)
    before = _signature(page)

    page.get_by_role("button", name="Select different design for Moss").click()
    dialog = page.get_by_role("dialog", name="Design for Moss")
    dialog.get_by_role("button", name=re.compile("moss-special")).click()
    _wait_for_design(page, workspace_root, {"default": HIKE, "moss": MOSS_SPECIAL})

    row = page.locator(".color-row", has=page.get_by_text("moss", exact=True))
    assert row.get_by_text("own design").is_visible()
    _assert_shows_scene(
        page,
        _stage_once_saved(page, "flat-lay-01", before),
        expected_scene(workspace_root, "flat-lay-01", "moss", {"moss": MOSS_SPECIAL}),
    )
    own = _signature(page)

    page.get_by_text("Listing Images", exact=True).click()
    page.locator(".rtile img[alt*='colour-chart-01']").click()
    _assert_shows_scene(
        page,
        _stage_once_saved(page, "colour-chart-01", before),
        expected_scene(
            workspace_root, "colour-chart-01", None, {"black": HIKE, "moss": MOSS_SPECIAL}
        ),
    )

    # The strip names Moss; pressing it previews Moss back on Variants.
    page.locator(".design-select__own").get_by_role("button", name="Moss").click()
    card = page.locator(".color-prints")
    assert "Back on automatic it would print take-a-hike" in card.inner_text()
    card.get_by_role("button", name="Use automatic design").click()
    _wait_for_design(page, workspace_root, {"default": HIKE})

    assert row.get_by_text("own design").count() == 0
    _assert_shows_scene(
        page,
        _stage_once_saved(page, "flat-lay-01", own),
        expected_scene(workspace_root, "flat-lay-01", "moss", {"moss": HIKE}),
    )


def _drop_png(page: Any, selector: str, filename: str, payload: bytes) -> None:
    """Drop a file on ``selector`` the way the browser does: a DataTransfer
    holding it, through dragenter, dragover and drop."""
    page.evaluate(
        """([selector, filename, bytes]) => {
            const target = document.querySelector(selector);
            const data = new DataTransfer();
            data.items.add(new File([new Uint8Array(bytes)], filename, { type: "image/png" }));
            for (const type of ["dragenter", "dragover", "drop"]) {
                const init = { bubbles: true, cancelable: true, dataTransfer: data };
                target.dispatchEvent(new DragEvent(type, init));
            }
        }""",
        [selector, filename, list(payload)],
    )
