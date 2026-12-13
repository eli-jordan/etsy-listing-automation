"""A custom listing's Listing Images through the built SPA: a new mockup prints the newest
sample proof, each tile's picker switches the sample it prints, and the deploy-blocking
issue clears once every mockup prints one."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import pytest

from tests.support.browser import eventually, listing_yaml, open_listing
from tests.support.builders import edit_listing, write_sample
from tests.support.mobile import assert_mobile_page_fits

pytestmark = pytest.mark.browser

OLDER, NEWER = "2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z"
CUSTOM = {
    "brief": "A woodcut badge of the {subject}.",
    "questions": [
        {"id": "photo", "type": "photo", "label": "Your pet's photo", "fills": "subject"}
    ],
    "proofs": [{"model": "gpt-image-2"}],
}


@pytest.fixture
def workspace_root(workspace_root: Path) -> Path:
    """The fixture listing designing per order with two samples, Frenchie's proofs older
    than Golden's, and a gallery of mockups that print no sample yet."""
    write_sample(
        workspace_root,
        "s1",
        label="Frenchie",
        proofs={"v1": (OLDER, (200, 40, 40)), "v2": (OLDER, (200, 120, 40))},
    )
    write_sample(workspace_root, "s2", label="Golden", proofs={"v1": (NEWER, (40, 40, 200))})
    edit_listing(
        workspace_root,
        kind="custom",
        custom=CUSTOM,
        media=[
            {"template": "flat-lay-01", "colour": "black"},
            {"template": "flat-lay-01", "colour": "ivory"},
        ],
    )
    return workspace_root


def _media(root: Path) -> list[Any]:
    media: list[Any] = listing_yaml(root)["media"]
    return media


def _eventually(page, check: Callable[[], bool]) -> None:
    eventually(page, check, "the mockup's sample", attempts=50, interval_ms=200)


def _open_images(page) -> None:
    open_listing(page, tab="Listing Images")
    page.locator(".reel").wait_for(state="visible")


def _tile_picker(page, scene: str):
    return page.locator(".rtile").get_by_role("combobox", name=f"Sample printed on {scene}")


_INKS = """img => {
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
  return red > 0 && blue === 0 ? "red" : blue > 0 && red === 0 ? "blue" : "neither";
}"""
"""Which proof's ink the preview shows: Frenchie's are red and orange, Golden's blue."""


def _preview_ink(page) -> str | None:
    ink: str | None = page.locator(".preview-stage__open img").evaluate(_INKS)
    return ink


def _preview_entry(page) -> str:
    """The ``entry`` the preview was drawn with: its mockup's sample."""
    src = page.locator(".preview-stage__open img").get_attribute("src") or ""
    return parse_qs(urlparse(src).query).get("entry", [""])[0]


def test_a_new_mockup_prints_the_newest_proof(page, workspace_root: Path) -> None:
    edit_listing(workspace_root, media=[])
    _open_images(page)

    page.get_by_text("flat-lay-01", exact=True).first.click()
    page.get_by_role("button", name="moss", exact=True).click()

    _eventually(page, lambda: len(_media(workspace_root)) == 1)
    assert _media(workspace_root) == [
        {
            "id": "flat-lay-01-moss",
            "template": "flat-lay-01",
            "colour": "moss",
            "sample": {"id": "s2", "proof": "v1"},
        }
    ]
    page.locator(".rtile__face").first.click()
    _eventually(page, lambda: '{"id":"s2","proof":"v1"}' in _preview_entry(page))
    _eventually(page, lambda: _preview_ink(page) == "blue")


def test_a_tile_switches_its_sample_and_the_blocking_issue_clears_once_every_mockup_prints_one(
    page, workspace_root: Path
) -> None:
    _open_images(page)
    issues = page.locator(".issues")
    issues.get_by_text("Image 1: choose a sample for flat-lay-01 · black.").wait_for(
        state="visible"
    )
    issues.get_by_text("Image 2: choose a sample for flat-lay-01 · ivory.").wait_for(
        state="visible"
    )
    page.locator(".rtile__face").first.click()

    _tile_picker(page, "flat-lay-01 · black").select_option("s1/v2")

    _eventually(page, lambda: _media(workspace_root)[0].get("sample") is not None)
    assert _media(workspace_root)[0]["sample"] == {"id": "s1", "proof": "v2"}
    assert "sample" not in _media(workspace_root)[1]
    _eventually(page, lambda: '{"id":"s1","proof":"v2"}' in _preview_entry(page))
    _eventually(page, lambda: _preview_ink(page) == "red")
    issues.get_by_text("Image 1: choose a sample for flat-lay-01 · black.").wait_for(state="hidden")

    _tile_picker(page, "flat-lay-01 · ivory").select_option("s1/v1")
    page.get_by_text("Image 2: choose a sample for flat-lay-01 · ivory.").wait_for(state="hidden")
    assert page.get_by_text("choose a sample for").count() == 0


def test_the_picker_works_on_a_phone(phone_page, workspace_root: Path) -> None:
    page = phone_page
    _open_images(page)

    picker = _tile_picker(page, "flat-lay-01 · ivory")
    box = picker.bounding_box()
    assert box is not None
    assert box["height"] >= 36
    picker.select_option("s2/v1")

    _eventually(page, lambda: _media(workspace_root)[1].get("sample") is not None)
    assert _media(workspace_root)[1]["sample"] == {"id": "s2", "proof": "v1"}
    assert_mobile_page_fits(page)
