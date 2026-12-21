"""The agent's slideshow pins (plan, PR 11; technical design, *The CLI*, *Media and rendering*):
``pin add --pattern video`` takes the listing's gallery images, an optional ``--mockup`` first,
up to 6; it is refused under 4 and past ``mix.json``'s videos. The test plays the agent through
``etsy-listings pinterest`` against the real API, and the slideshow renders for real (plan, P4).
"""

from __future__ import annotations

import json
from typing import Any

from tests.server.behaviour.test_pinterest_weeks import (
    MOCKUP,
    WEEK,
    World,
    _add,
    _answer,
    _built,
    _mockup,
    world,
)
from tests.support.builders import edit_listing

__all__ = ["world"]  # the fixture, shared with the pin-week tests

GALLERY = [
    f".cache/renders/take-a-hike/flat-lay-01/{c}.png" for c in ("black", "blue-jean", "ivory")
]
"""With :data:`MOCKUP` (moss), the fixture listing's four gallery images, in its media order."""
MEDIA = f".state/pinterest/{WEEK.isoformat()}/media"


def _whole_gallery(world: World) -> None:
    for ref in GALLERY:
        _mockup(world.workspace.root / ref)


def _video(*extra: str, slot: int = 1) -> Any:
    """A video pin with no ``--mockup``."""
    return _add("--new-board", *extra, slot=slot, pattern="video", mockup="")


def test_mix_json_has_the_week_s_videos(world: World) -> None:
    _built(world)

    run = world.workspace.pinterest_dir() / WEEK.isoformat() / "run"
    mix = json.loads((run / "mix.json").read_text(encoding="utf-8"))
    # At 7 a week, the default 2 AI scenes and 1 video; the rest app-made.
    assert (mix["app_made"], mix["scenes"], mix["videos"]) == (4, 2, 1)


def test_a_video_pin_is_the_gallery_as_a_slideshow_with_its_cover(world: World) -> None:
    _whole_gallery(world)
    _built(world)

    result = _add("--new-board", pattern="video", mockup=MOCKUP)

    assert result.exit_code == 0, result.output
    pin = _answer(result)["pin"]
    assert pin["pattern"] == "video"
    # --mockup starts the slideshow; the rest follow in the gallery's order.
    assert pin["source"] == {"slides": [MOCKUP, *GALLERY]}
    assert pin["media"] == {
        "file": f"{MEDIA}/{pin['id']}.mp4",
        "cover": f"{MEDIA}/{pin['id']}-cover.jpg",
        "render": "done",
        "render_error": None,
    }
    assert (world.workspace.root / pin["media"]["file"]).is_file()
    assert (world.workspace.root / pin["media"]["cover"]).is_file()


def test_without_mockup_the_slideshow_follows_the_gallery(world: World) -> None:
    _whole_gallery(world)
    _built(world)

    pin = _answer(_video())["pin"]

    assert pin["source"] == {"slides": [*GALLERY, MOCKUP]}


def test_the_slideshow_leaves_out_the_gallery_s_cards(world: World) -> None:
    """A size guide or info card from common-media is not a mockup photo to crop."""
    _whole_gallery(world)
    card = "common-media/size-guide.png"
    _mockup(world.workspace.root / card)
    edit_listing(
        world.workspace.root,
        media=[
            card,
            *(
                {"template": "flat-lay-01", "colour": c}
                for c in ("black", "blue-jean", "ivory", "moss")
            ),
        ],
    )
    _built(world)

    pin = _answer(_video())["pin"]

    assert pin["source"] == {"slides": [*GALLERY, MOCKUP]}


def test_a_listing_with_fewer_than_4_gallery_images_is_refused_with_the_reason(
    world: World,
) -> None:
    _built(world)  # only the moss mockup is on disk

    answer = _answer(_add("--new-board", pattern="video"))

    assert answer["ok"] is False
    [error] = answer["errors"]
    assert error["field"] == "pattern"
    assert "at least 4 mockup photos" in error["message"]
    assert "has 1" in error["message"]


def test_a_second_video_is_refused_past_the_week_s_mix(world: World) -> None:
    _whole_gallery(world)
    _built(world)
    assert _answer(_add("--new-board", pattern="video"))["ok"] is True

    answer = _answer(_add("--new-board", slot=2, pattern="video"))

    assert [error["field"] for error in answer["errors"]] == ["pattern"]
    assert "no more videos this week (1)" in answer["errors"][0]["message"]
