"""The pin render queue (technical design, *Media and rendering*): a queued pin's image made from
its source on the worker thread, written to the week's media folder as a JPEG (a plain mockup
1000 × 1000, the rest 1000 × 1500), its ``media`` marked done, or failed with the reason.
Renders run for real on fixture images (plan, P4); the logo goes through the fake layer worker
unless a test asks for the real one."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from PIL import Image

from etsy_listings.core.application.pinterest.renders import PinRenders
from etsy_listings.core.pinterest.model import (
    ArtworkSource,
    MockupSource,
    Pin,
    PinSource,
    PinWeek,
    SceneSource,
)
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING
from tests.support.layer_doubles import calls
from tests.support.pinterest import SynchronousPinRenders

WEEK = date(2027, 1, 4)
PIN_ID = "2027-01-04-1"
MEDIA = f".state/pinterest/{WEEK.isoformat()}/media/{PIN_ID}.jpg"
GREY, BLACK, WHITE = (128, 128, 128), (0, 0, 0), (255, 255, 255)
SQUARE, PORTRAIT = (1000, 1000), (1000, 1500)
MAGENTA = (255, 0, 255)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def renders(workspace: Workspace) -> Iterator[PinRenders]:
    queue = PinRenders(workspace)
    queue.start()
    yield queue
    queue.stop()


def _rendered(workspace: Workspace, renders: PinRenders, source: PinSource) -> Pin:
    store = PinterestStore(workspace)
    store.put_week(PinWeek(id=WEEK, status="building", created_at=datetime.now(UTC)))
    pattern = {MockupSource: "mockup", ArtworkSource: "artwork", SceneSource: "model"}
    store.put_pin(
        Pin(
            id=PIN_ID,
            week_id=WEEK,
            slot_at=datetime(2027, 1, 4, 20, tzinfo=UTC),
            listing_name=FIXTURE_LISTING,
            status="pending",
            pattern=pattern[type(source)],  # type: ignore[arg-type]  # -- each source's pattern
            source=source,
            title="Take a hike tee",
            description="A retro hiking tee.",
            board="Hiking shirts",
        )
    )
    renders.submit(PIN_ID)
    assert renders.wait_idle(timeout=30)
    pin = store.pin(PIN_ID)
    assert pin is not None
    return pin


def _mockup(workspace: Workspace) -> MockupSource:
    """A gallery render of ``flat-lay-01``, 480 × 576, whose part above the label band is
    480 × 518: its square is the full width. The outer columns are black and white, so a pin
    that cut the sides would lose them."""
    path = workspace.render_file(FIXTURE_LISTING, "flat-lay-01", "moss")
    path.parent.mkdir(parents=True)
    image = Image.new("RGB", (480, 576), GREY)
    image.paste(BLACK, (0, 0, 53, 576))
    image.paste(WHITE, (437, 0, 480, 576))
    image.save(path)
    return MockupSource(mockup=path.relative_to(workspace.root).as_posix())


def _near(pixel: tuple[int, ...], colour: tuple[int, int, int]) -> bool:
    return all(abs(a - b) <= 6 for a, b in zip(pixel, colour, strict=False))


def _jpeg(workspace: Workspace, pin: Pin, size: tuple[int, int]) -> Image.Image:
    assert pin.media.file == MEDIA
    image = Image.open(workspace.root / MEDIA)
    assert image.format == "JPEG"
    assert image.size == size
    return image


def test_a_plain_mockup_is_a_square_that_keeps_the_mockup_s_full_width(
    workspace: Workspace, renders: PinRenders
) -> None:
    pin = _rendered(workspace, renders, _mockup(workspace))

    assert pin.media.render == "done"
    with _jpeg(workspace, pin, SQUARE) as image:
        assert _near(image.getpixel((5, 500)), BLACK)  # type: ignore[arg-type]  # -- RGB
        assert _near(image.getpixel((500, 500)), GREY)  # type: ignore[arg-type]  # -- RGB
        assert _near(image.getpixel((994, 500)), WHITE)  # type: ignore[arg-type]  # -- RGB


def test_a_plain_mockup_leaves_out_the_colour_name_in_the_mockup_s_corner(
    workspace: Workspace, renders: PinRenders
) -> None:
    """Every mockup template photo carries its colour's name in the bottom-left corner, 91-97%
    of the way down (rows 1873-1986 of 2048); a pin has no text but the logo (spec)."""
    source = _mockup(workspace)
    path = workspace.root / source.mockup
    with Image.open(path) as image:
        labelled = image.copy()
    labelled.paste(MAGENTA, (60, 527, 300, 559))
    labelled.save(path)

    pin = _rendered(workspace, renders, source)

    with _jpeg(workspace, pin, SQUARE) as image:
        pixels = image.convert("RGB").getdata()
        assert not any(_near(pixel, MAGENTA) for pixel in pixels)
        assert _near(image.getpixel((500, 990)), GREY)  # type: ignore[arg-type]  # -- RGB


def test_artwork_alone_is_the_design_on_its_colour(
    workspace: Workspace, renders: PinRenders
) -> None:
    source = ArtworkSource(artwork="designs/take-a-hike.png", colour="#2f4f2f")

    pin = _rendered(workspace, renders, source)

    assert pin.media.render == "done"
    with _jpeg(workspace, pin, PORTRAIT) as image:
        assert _near(image.getpixel((10, 1490)), (0x2F, 0x4F, 0x2F))  # type: ignore[arg-type]  # -- RGB
        assert not _near(image.getpixel((500, 675)), (0x2F, 0x4F, 0x2F))  # type: ignore[arg-type]  # -- RGB


def test_an_ai_scene_is_resized_to_the_pin(workspace: Workspace, renders: PinRenders) -> None:
    scene = workspace.root / ".state" / "pinterest" / WEEK.isoformat() / "run" / "scene.png"
    scene.parent.mkdir(parents=True)
    Image.new("RGB", (1365, 2048), GREY).save(scene)

    pin = _rendered(workspace, renders, SceneSource(scene=_relative(workspace, scene), prompt="p"))

    assert pin.media.render == "done"
    with _jpeg(workspace, pin, PORTRAIT) as image:
        assert _near(image.getpixel((500, 750)), GREY)  # type: ignore[arg-type]  # -- RGB


def test_a_square_scene_fails_with_its_reason(workspace: Workspace, renders: PinRenders) -> None:
    scene = workspace.root / "square.png"
    Image.new("RGB", (2048, 2048), GREY).save(scene)

    pin = _rendered(workspace, renders, SceneSource(scene="square.png", prompt="p"))

    assert pin.media.render == "failed"
    assert pin.media.render_error is not None
    assert "not 2:3" in pin.media.render_error
    assert pin.media.file is None
    assert not (workspace.root / MEDIA).exists()


def test_a_missing_source_fails_naming_it(workspace: Workspace, renders: PinRenders) -> None:
    pin = _rendered(workspace, renders, MockupSource(mockup="renders/gone.png"))

    assert pin.media.render == "failed"
    assert "renders/gone.png" in (pin.media.render_error or "")


def test_the_logo_goes_on_through_the_layer_renderer_at_the_pin_s_own_size(
    workspace: Workspace, renders: PinRenders, fake_layers: Path
) -> None:
    logo = workspace.root / "common-media" / "pinterest-logo.png"
    logo.parent.mkdir(exist_ok=True)
    Image.new("RGBA", (300, 300), (255, 0, 0, 255)).save(logo)

    pin = _rendered(workspace, renders, _mockup(workspace))

    assert calls(fake_layers) == ["render"]
    # The fake worker fills the size it is asked for, so a square pin stays square.
    with _jpeg(workspace, pin, SQUARE) as image:
        assert _near(image.getpixel((500, 500)), (200, 40, 90))  # type: ignore[arg-type]  # -- RGB


def test_without_a_logo_file_the_pin_is_made_without_the_layer_renderer(
    workspace: Workspace, renders: PinRenders, fake_layers: Path
) -> None:
    pin = _rendered(workspace, renders, _mockup(workspace))

    assert pin.media.render == "done"
    assert calls(fake_layers) == []


def test_the_synchronous_queue_renders_before_submit_returns(workspace: Workspace) -> None:
    pin = _rendered(workspace, SynchronousPinRenders(workspace), _mockup(workspace))

    assert pin.media.render == "done"


def _relative(workspace: Workspace, path: Path) -> str:
    return path.relative_to(workspace.root).as_posix()
