"""The slideshow pin (technical design, *Media and rendering*; plan, PR 11): 4-6 gallery images,
each cropped like a plain mockup, 2.5 s each with a 0.4 s cross-fade, encoded by PyAV as a
1000 × 1500, 30 fps H.264 ``yuv420p`` MP4 beside a JPEG cover of its first slide. Renders run
for real on small fixture images through the render queue (plan, P4)."""

from __future__ import annotations

from datetime import UTC, date, datetime
from pathlib import Path

import av
import pytest
from PIL import Image

from etsy_listings.core.application.pinterest.renders import PinRenders
from etsy_listings.core.pinterest.model import Pin, PinWeek, SlidesSource
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.workspace.video import VideoFacts, probe_video
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING
from tests.support.layer_doubles import calls
from tests.support.pinterest import SynchronousPinRenders

WEEK = date(2027, 1, 4)
PIN_ID = "2027-01-04-1"
FOLDER = f".state/pinterest/{WEEK.isoformat()}/media"
COLOURS = {
    "red": (200, 30, 30),
    "green": (30, 160, 60),
    "blue": (30, 60, 200),
    "yellow": (230, 200, 40),
    "cyan": (40, 200, 220),
    "purple": (140, 40, 160),
}


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    return Workspace.discover(root_override=workspace_root)


@pytest.fixture
def renders(workspace: Workspace) -> PinRenders:
    return SynchronousPinRenders(workspace)


def _slides(workspace: Workspace, names: list[str]) -> tuple[str, ...]:
    """A small solid-colour gallery render of ``flat-lay-01`` per name."""
    refs = []
    for name in names:
        path = workspace.render_file(FIXTURE_LISTING, "flat-lay-01", name)
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (480, 576), COLOURS[name]).save(path)
        refs.append(path.relative_to(workspace.root).as_posix())
    return tuple(refs)


def _rendered(renders: PinRenders, workspace: Workspace, slides: tuple[str, ...]) -> Pin:
    store = PinterestStore(workspace)
    store.put_week(PinWeek(id=WEEK, status="building", created_at=datetime.now(UTC)))
    store.put_pin(
        Pin(
            id=PIN_ID,
            week_id=WEEK,
            slot_at=datetime(2027, 1, 4, 20, tzinfo=UTC),
            listing_name=FIXTURE_LISTING,
            status="pending",
            pattern="video",
            source=SlidesSource(slides=slides),
            title="Take a hike tee",
            description="A retro hiking tee.",
            board="Hiking shirts",
        )
    )
    renders.submit(PIN_ID)
    pin = store.pin(PIN_ID)
    assert pin is not None
    return pin


def _near(pixel: tuple[int, ...], colour: tuple[int, int, int], within: int = 12) -> bool:
    return all(abs(a - b) <= within for a, b in zip(pixel, colour, strict=False))


def _frames(path: Path) -> list[Image.Image]:
    with av.open(str(path)) as container:
        return [frame.to_image() for frame in container.decode(video=0)]


@pytest.mark.parametrize(("count", "seconds"), [(4, 10.0), (6, 15.0)])
def test_the_slideshow_is_a_1000_by_1500_30_fps_h264_mp4_of_2_5_s_a_slide(
    workspace: Workspace, renders: PinRenders, count: int, seconds: float
) -> None:
    pin = _rendered(renders, workspace, _slides(workspace, list(COLOURS)[:count]))

    assert pin.media.render == "done", pin.media.render_error
    assert pin.media.file == f"{FOLDER}/{PIN_ID}.mp4"
    video = workspace.root / pin.media.file
    facts = probe_video(video)
    assert isinstance(facts, VideoFacts), facts
    assert (facts.width, facts.height) == (1000, 1500)
    assert facts.duration_seconds == pytest.approx(seconds, abs=1 / 30)
    assert not facts.has_audio
    with av.open(str(video)) as container:
        stream = container.streams.video[0]
        assert stream.codec_context.name == "h264"
        assert stream.codec_context.pix_fmt == "yuv420p"
        assert stream.average_rate == 30
        assert stream.frames == count * 75


def test_each_slide_holds_then_fades_into_the_next(
    workspace: Workspace, renders: PinRenders
) -> None:
    pin = _rendered(renders, workspace, _slides(workspace, ["red", "green", "blue", "yellow"]))

    assert pin.media.file is not None
    frames = _frames(workspace.root / pin.media.file)
    middle = (500, 750)
    assert _near(frames[30].getpixel(middle), COLOURS["red"])  # type: ignore[arg-type]  # -- RGB
    assert _near(frames[75 + 30].getpixel(middle), COLOURS["green"])  # type: ignore[arg-type]  # -- RGB
    halfway = frames[75 - 6].getpixel(middle)  # in the 12-frame (0.4 s) cross-fade
    assert not _near(halfway, COLOURS["red"])  # type: ignore[arg-type]  # -- RGB
    assert not _near(halfway, COLOURS["green"])  # type: ignore[arg-type]  # -- RGB
    assert _near(frames[-1].getpixel(middle), COLOURS["yellow"])  # type: ignore[arg-type]  # -- RGB


def test_the_cover_is_the_first_slide_as_a_jpeg(workspace: Workspace, renders: PinRenders) -> None:
    pin = _rendered(renders, workspace, _slides(workspace, ["blue", "red", "green", "yellow"]))

    assert pin.media.cover == f"{FOLDER}/{PIN_ID}-cover.jpg"
    with Image.open(workspace.root / pin.media.cover) as cover:
        assert cover.format == "JPEG"
        assert cover.size == (1000, 1500)
        assert _near(cover.getpixel((500, 750)), COLOURS["blue"], within=6)  # type: ignore[arg-type]  # -- RGB


def test_no_slide_shows_the_mockup_s_colour_name(workspace: Workspace, renders: PinRenders) -> None:
    """Each slide is cropped as a plain mockup, above the label band where every template photo
    draws its colour's name (``render.LABEL_BAND``)."""
    refs = _slides(workspace, ["red", "green", "blue", "yellow"])
    for ref in refs:
        path = workspace.root / ref
        with Image.open(path) as image:
            labelled = image.copy()
        labelled.paste((0, 0, 0), (0, 576 - 57, 480, 576))  # the bottom 10%
        labelled.save(path)

    pin = _rendered(renders, workspace, refs)

    assert pin.media.file is not None
    assert pin.media.cover is not None
    frames = _frames(workspace.root / pin.media.file)
    bottom = (500, 1490)
    for n, name in enumerate(["red", "green", "blue", "yellow"]):
        assert _near(frames[n * 75 + 30].getpixel(bottom), COLOURS[name])  # type: ignore[arg-type]  # -- RGB
    with Image.open(workspace.root / pin.media.cover) as cover:
        assert _near(cover.getpixel(bottom), COLOURS["red"], within=6)  # type: ignore[arg-type]  # -- RGB


def test_every_slide_gets_the_logo_before_encoding(
    workspace: Workspace, renders: PinRenders, fake_layers: Path
) -> None:
    logo = workspace.root / "common-media" / "pinterest-logo.png"
    logo.parent.mkdir(exist_ok=True)
    Image.new("RGBA", (300, 300), (255, 0, 0, 255)).save(logo)

    pin = _rendered(renders, workspace, _slides(workspace, ["red", "green", "blue", "yellow"]))

    assert calls(fake_layers) == ["render"] * 4
    assert pin.media.file is not None
    first = _frames(workspace.root / pin.media.file)[0]
    # The fake worker answers every render with one fill colour.
    assert _near(first.getpixel((500, 750)), (200, 40, 90))  # type: ignore[arg-type]  # -- RGB


def test_fewer_than_4_slides_fail_with_the_reason(
    workspace: Workspace, renders: PinRenders
) -> None:
    pin = _rendered(renders, workspace, _slides(workspace, ["red", "green", "blue"]))

    assert pin.media.render == "failed"
    assert "at least 4" in (pin.media.render_error or "")
    assert pin.media.file is None
    assert not list((workspace.root / FOLDER).glob("*"))
