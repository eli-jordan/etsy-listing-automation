"""``GET /api/listings/{name}/scene-preview?entry=…&layers=1`` composites the entry's layers over
its scene (technical design, *API*). The worker is the fake, filling the canvas (P6)."""

from __future__ import annotations

from collections import Counter
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from PIL import Image

from tests.support.builders import FIXTURE_LISTING as LISTING
from tests.support.builders import edit_listing
from tests.support.layer_doubles import FILLED, INSPECTED, answer

ENTRY = "flat-lay-01-ivory"
GALLERY = [
    {"id": "flat-lay-01-black", "template": "flat-lay-01", "colour": "black"},
    {"id": ENTRY, "template": "flat-lay-01", "colour": "ivory", "layers": f"./layers/{ENTRY}.yaml"},
]
FILL = tuple(FILLED["fill"][:3])


@pytest.fixture(autouse=True)
def _layered(workspace_root: Path) -> None:
    edit_listing(workspace_root, media=GALLERY)
    path = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    path.parent.mkdir(parents=True)
    path.write_bytes(b"layers:\n- {id: el_1, type: text, text: Hi}\n")


def _ask(client: TestClient, **params: str) -> Response:
    return client.get(f"/api/listings/{LISTING}/scene-preview", params=params)


def _picture(client: TestClient, **params: str) -> Image.Image:
    response = _ask(client, **params)
    assert response.status_code == 200, response.text
    return Image.open(BytesIO(response.content)).convert("RGB")


def test_layers_1_draws_the_entrys_layers_over_its_scene(client: TestClient) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY}

    bare = _picture(client, **scene)
    layered = _picture(client, **scene, layers="1")

    assert layered.size == bare.size
    assert layered.getpixel((3, 3)) == FILL
    assert bare.getpixel((3, 3)) != FILL


def test_the_editor_scale_draws_at_full_size_then_shrinks(client: TestClient) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY, "scale": "editor"}

    picture = _picture(client, **scene, layers="1")

    assert max(abs(a - b) for a, b in zip(picture.getpixel((3, 3)), FILL, strict=True)) <= 3


def test_an_entry_without_layers_is_its_scene(client: TestClient) -> None:
    scene = {"template": "flat-lay-01", "colour": "black", "entry": "flat-lay-01-black"}

    assert _picture(client, **scene, layers="1").tobytes() == _picture(client, **scene).tobytes()


def test_an_entry_recoloured_but_not_saved_yet_draws_the_colour_asked_for(
    client: TestClient,
) -> None:
    """A phone's colour picker changes an image's colour before the save lands; its picture is
    asked for in the new colour under the same entry."""
    recoloured = {"template": "flat-lay-01", "colour": "black", "entry": ENTRY}
    black = {"template": "flat-lay-01", "colour": "black", "entry": "flat-lay-01-black"}

    assert _picture(client, **recoloured).tobytes() == _picture(client, **black).tobytes()
    assert _picture(client, **recoloured, layers="1").getpixel((3, 3)) == FILL


def test_an_entry_asked_for_under_another_template_is_refused(client: TestClient) -> None:
    refused = _ask(client, template="colour-chart-01", entry=ENTRY)

    assert refused.status_code == 422, refused.text


@pytest.mark.parametrize(
    ("op", "reply"),
    [
        pytest.param("render", {"ok": False, "error": "no canvas"}, id="the renderer fails"),
        pytest.param(
            "issues",
            {**INSPECTED, "issues": [{"level": "error", "message": "no canvas", "node": "el_1"}]},
            id="the layers have a problem",
        ),
    ],
)
def test_layers_that_cannot_be_drawn_are_refused_and_not_passed_off_as_drawn(
    client: TestClient, fake_layers: Path, op: str, reply: dict[str, Any]
) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY}
    answer(fake_layers, op, reply)

    refused = _ask(client, **scene, layers="1")

    assert refused.status_code == 422, refused.text
    assert "no canvas" in refused.json()["detail"]
    assert "etag" not in refused.headers
    assert _picture(client, **scene).size


BROKEN = {
    "an unreadable layer file": (
        b"layers: [",
        f"Image 2: its layer file ./layers/{ENTRY}.yaml can't be read: ",
    ),
    "a missing layer file": (
        None,
        f"Image 2: its layer file ./layers/{ENTRY}.yaml can't be read: it is missing.",
    ),
    "a graphic component that is gone": (
        b"layers:\n- {id: inst_1, type: component, component: badge, x: 1, y: 1}\n",
        "Image 2: uses the graphic component badge, which doesn't exist.",
    ),
}


@pytest.mark.parametrize("cause", list(BROKEN))
def test_broken_layers_are_refused_with_why_and_not_answered_as_an_image_without_layers(
    client: TestClient, workspace_root: Path, cause: str
) -> None:
    data, why = BROKEN[cause]
    path = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    if data is None:
        path.unlink()
    else:
        path.write_bytes(data)
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY}

    refused = _ask(client, **scene, layers="1")

    assert refused.status_code == 422, refused.text
    assert refused.json()["detail"].startswith(why)
    assert "etag" not in refused.headers
    assert _ask(client, **scene).status_code == 200


def test_layers_are_drawn_again_once_the_renderer_works(
    client: TestClient, fake_layers: Path
) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY, "layers": "1"}
    answer(fake_layers, "render", {"ok": False, "error": "no canvas"})
    assert _ask(client, **scene).status_code == 422

    answer(fake_layers, "render", FILLED)

    assert _picture(client, **scene).getpixel((3, 3)) == FILL


def test_a_layered_picture_keeps_its_etag_until_what_it_draws_changes(
    client: TestClient, workspace_root: Path
) -> None:
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY}
    bare = _ask(client, **scene).headers["etag"]
    before = _ask(client, **scene, layers="1").headers["etag"]

    assert bare != before
    assert _ask(client, **scene, layers="1").headers["etag"] == before

    path = workspace_root / "listings" / LISTING / "layers" / f"{ENTRY}.yaml"
    path.write_bytes(b"layers:\n- {id: el_1, type: text, text: Bye}\n")
    assert _ask(client, **scene, layers="1").headers["etag"] not in (bare, before)


@pytest.fixture
def reads(monkeypatch: pytest.MonkeyPatch) -> Counter[str]:
    """How often each file is read, by name."""
    found: Counter[str] = Counter()
    open_file = Path.open

    def counted(path: Path, mode: str = "r", *args: Any, **kwargs: Any) -> Any:
        if "r" in mode:
            found[path.name] += 1
        return open_file(path, mode, *args, **kwargs)

    monkeypatch.setattr(Path, "open", counted)
    return found


def test_one_request_reads_each_layer_file_and_component_once_and_the_listing_twice(
    client: TestClient, workspace_root: Path, reads: Counter[str]
) -> None:
    """Twice: the listing itself, then as written, for the layers' context and every image."""
    entries = [{**entry, "layers": f"./layers/{entry['id']}.yaml"} for entry in GALLERY]
    field = {"label": "Tagline", "kind": "text", "value": "Hi"}
    edit_listing(workspace_root, media=entries, fields={"tagline": field})
    badge = workspace_root / "graphic-components" / "badge.yaml"
    badge.parent.mkdir(exist_ok=True)
    badge.write_bytes(b"name: Badge\nsize: [400, 400]\nelements: []\n")
    files = [f"{entry['id']}.yaml" for entry in entries]
    for file in files:
        path = workspace_root / "listings" / LISTING / "layers" / file
        path.write_bytes(b"layers:\n- {id: i, type: component, component: badge, x: 1, y: 1}\n")
    expected = {**dict.fromkeys([*files, "badge.yaml"], 1), "listing.yaml": 2}

    for url in (f"/api/listings/{LISTING}", "/api/listings"):
        reads.clear()
        assert client.get(url).status_code == 200
        assert {name: reads[name] for name in expected} == expected, url

    reads.clear()
    scene = {"template": "flat-lay-01", "colour": "ivory", "entry": ENTRY, "layers": "1"}
    assert _ask(client, **scene).status_code == 200
    assert {name: reads[name] for name in expected} == {**expected, files[0]: 0}
