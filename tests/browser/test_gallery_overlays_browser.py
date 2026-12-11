"""A Polaroid through the built SPA (gallery-overlays plan, PR 5): added in the edit dialog on
the sample's photo, given a caption and a corner, saved into ``listing.yaml``, and drawn on
the gallery image. The reel's tile is the template's thumbnail, so the drawn image is checked
where the editor shows the entry's render: the preview pane of the selected tile."""

from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image

from tests.support.browser import eventually, listing_yaml, open_listing
from tests.support.builders import edit_listing, write_sample

pytestmark = pytest.mark.browser

CUSTOM = {
    "brief": "A woodcut badge of the {subject}.",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    ],
    "proofs": [{"model": "gpt-image-2"}],
}
SAMPLE = {"id": "s1", "proof": "v1"}


@pytest.fixture
def workspace_root(workspace_root: Path, tmp_path: Path) -> Path:
    """The fixture listing designing per order, with one sample that has a photo and a
    proof, and one mockup printing it."""
    photo = tmp_path / "bear.png"
    Image.new("RGB", (240, 240), (230, 0, 200)).save(photo)
    write_sample(
        workspace_root,
        "s1",
        label="Bear",
        proofs={"v1": ("2026-12-01T10:00:00Z", (40, 40, 200))},
        photo=photo,
    )
    edit_listing(
        workspace_root,
        kind="custom",
        custom=CUSTOM,
        media=[{"template": "flat-lay-01", "colour": "black", "sample": SAMPLE}],
    )
    return workspace_root


_PIXELS = """img => {
  if (!img.complete || img.naturalWidth === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d").drawImage(img, 0, 0);
  return canvas.toDataURL("image/png");
}"""
"""The picture as the browser decoded it."""


def _picture(page) -> str | None:
    """The selected gallery image, as the preview pane draws it."""
    pixels: str | None = page.locator(".preview-stage__open img").evaluate(_PIXELS)
    return pixels


def test_a_polaroid_is_saved_and_drawn_on_the_image(page, workspace_root: Path) -> None:
    open_listing(page, tab="Listing Images")
    page.locator(".reel").wait_for(state="visible")
    page.locator(".rtile__face").first.click()
    eventually(page, lambda: _picture(page) is not None, "the plain mockup", attempts=100)
    plain = _picture(page)

    page.get_by_role("button", name="Edit image 1", exact=True).click()
    dialog = page.get_by_role("dialog", name="Edit image")
    dialog.get_by_role("button", name="Add", exact=True).click()
    dialog.get_by_role("menuitem", name="Polaroid").click()
    dialog.get_by_text("Bear's photo").wait_for(state="visible")
    dialog.get_by_placeholder("No caption").fill("Bear")
    dialog.get_by_role("radio", name="Top left", exact=True).click()
    dialog.get_by_role("button", name="Save", exact=True).click()
    dialog.wait_for(state="hidden")

    eventually(
        page,
        lambda: "overlays" in listing_yaml(workspace_root)["media"][0],
        "the saved overlay",
        attempts=50,
        interval_ms=200,
    )
    (entry,) = listing_yaml(workspace_root)["media"]
    assert entry["sample"] == SAMPLE
    assert entry["overlays"] == [
        {
            "type": "polaroid",
            "image": {"sample_photo": "s1"},
            "corner": "top-left",
            "caption": "Bear",
        }
    ]
    eventually(
        page,
        lambda: _picture(page) not in (None, plain),
        "the mockup with its Polaroid",
        attempts=100,
        interval_ms=200,
    )
