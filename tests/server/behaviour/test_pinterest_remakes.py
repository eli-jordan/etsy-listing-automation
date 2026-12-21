"""AI scenes (plan, PR 10; technical design, *Review* ``remake``, *Media and rendering*, *The
scene budget*): the seller's remake sends a ``remake`` turn into the week's thread, the agent
answers with ``pin replace --image``, and every accepted scene uses one of the month's budget.
When none are left, ``mix.json`` gives the AI slots to app-made pins and AI patterns are
refused (P2). The scripted host plays T3 Code; nothing reaches Kittl or a real thread (P4).

The routes stamp the wall clock, so the budget is read at ``datetime.now``; the month change is
driven through the application with the test's own clock."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.cli import pinterest as pinterest_cli
from etsy_listings.core.application.pinterest import weeks
from etsy_listings.core.application.pinterest.jobs import TURNS_JOB
from etsy_listings.core.pinterest.model import SeoVariant
from etsy_listings.core.pinterest.scenes import scene_budget, use_scene
from etsy_listings.core.pinterest.store import PinterestStore

from tests.server.behaviour.test_pinterest_weeks import (
    MOCKUP,
    NYE,
    PREPARE,
    WEEK,
    World,
    _add,
    _answer,
    _built,
    _pinterest,
    world,
)
from tests.support.builders import FIXTURE_LISTING
from tests.support.pinterest import SynchronousPinRenders
from tests.support.t3 import THREAD

__all__ = ["world"]  # the fixture, shared with the pin-week tests

PROMPT = {
    "setting": "a pine forest trail at golden hour",
    "person": "a hiker in her 30s, laughing",
    "props": "a trail map",
    "mood": "warm and candid",
}
TITLE, WORDS = "Hiking Shirt on the Trail", "Take a hike."
SCENE_PROMPT = "Setting: a pine forest trail\nPerson: a hiker\nProps: a map\nMood: warm"


def _client(world: World) -> TestClient:
    """The app the CLI talks to, for the seller's routes."""
    del world
    client = pinterest_cli.connect("")
    assert isinstance(client, TestClient)
    return client


def _scene(world: World, size: tuple[int, int] = (1365, 2048)) -> Path:
    path = world.workspace.root.parent / "kittl" / f"scene-{size[0]}x{size[1]}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, (200, 170, 120)).save(path)
    return path


def _sent(world: World) -> list[str]:
    return [
        call.input_text or ""
        for call in world.host.run_calls
        if call.argv[1:4] == ["thread", "send", THREAD]
    ]


def _remake(world: World, pin_id: str, **body: Any) -> Any:
    return _client(world).post(
        f"/api/pinterest/pins/{pin_id}/remake", json={"pattern": "model", **body}
    )


def _replace_with_scene(world: World, pin_id: str, *extra: str) -> Any:
    return _pinterest(
        "pin",
        "replace",
        pin_id,
        "--pattern",
        "model",
        "--image",
        str(_scene(world)),
        "--prompt",
        SCENE_PROMPT,
        "--title",
        TITLE,
        "--description",
        WORDS,
        "--board",
        "Hiking Shirts",
        "--new-board",
        *extra,
    )


def _used_now(world: World) -> int:
    return scene_budget(world.workspace, 15, now=datetime.now(UTC)).used


def _use_all(world: World, now: datetime) -> None:
    for _ in range(15):
        use_scene(world.workspace, now=now)


# The budget in the build


def test_mix_json_has_no_ai_slots_once_the_month_s_scenes_are_used(world: World) -> None:
    _use_all(world, PREPARE)

    _built(world)

    run = world.workspace.pinterest_dir() / WEEK.isoformat() / "run"
    mix = (run / "mix.json").read_text(encoding="utf-8")
    assert '"scenes": 0' in mix
    assert '"app_made": 6' in mix  # and the week's 1 video
    assert '"scenes_left": 0' in mix


# pin add and pin replace with a scene


def test_pin_add_takes_an_ai_scene_and_uses_one_of_the_budget(world: World) -> None:
    _built(world)

    result = _add("--new-board", pattern="model", image=str(_scene(world)), prompt=SCENE_PROMPT)

    assert result.exit_code == 0, result.output
    pin = _answer(result)["pin"]
    assert pin["pattern"] == "model"
    assert pin["source"]["prompt"] == SCENE_PROMPT
    assert pin["source"]["scene"].startswith(f".state/pinterest/{WEEK.isoformat()}/scenes/")
    assert pin["media"]["render"] == "done"
    assert _used_now(world) == 1


def test_a_scene_that_isn_t_2_3_is_refused_and_uses_nothing(world: World) -> None:
    _built(world)

    result = _add(
        "--new-board", pattern="flatlay", image=str(_scene(world, (1000, 1000))), prompt="p"
    )

    assert result.exit_code == 1
    [error] = _answer(result)["errors"]
    assert error["field"] == "image"
    assert "2:3" in error["message"]
    assert _used_now(world) == 0


def test_an_ai_pattern_is_refused_once_the_budget_is_used(world: World) -> None:
    _built(world)
    _use_all(world, datetime.now(UTC))

    result = _add("--new-board", pattern="model", image=str(_scene(world)), prompt="p")

    assert result.exit_code == 1
    [error] = _answer(result)["errors"]
    assert error["field"] == "pattern"
    assert "No AI scenes left" in error["message"]


def test_a_replaced_scene_uses_one_too_and_the_count_resets_with_the_month(
    world: World,
) -> None:
    _built(world)
    pin_id = _answer(_add("--new-board"))["pin"]["id"]
    last_of_month = datetime(2026, 12, 31, 22, 0).astimezone()
    stored = world.workspace.pinterest_dir() / WEEK.isoformat() / "scenes" / "from-kittl.png"
    stored.parent.mkdir(parents=True)
    Image.new("RGB", (1365, 2048), (10, 20, 30)).save(stored)
    fields = weeks.PinFields(
        pattern="flatlay",
        image=stored.relative_to(world.workspace.root).as_posix(),
        prompt=SCENE_PROMPT,
        title="Flat lay",
        description="A tee laid flat.",
        board="Hiking Shirts",
        new_board=True,
    )

    answer = weeks.replace_pin(
        world.workspace, SynchronousPinRenders(world.workspace), pin_id, fields, now=last_of_month
    )

    assert answer.ok, answer.errors
    assert scene_budget(world.workspace, 15, now=last_of_month).used == 1
    january = datetime(2027, 1, 1, 9, 0).astimezone()
    assert scene_budget(world.workspace, 15, now=january).used == 0


# Remakes


def test_a_remake_sends_a_turn_with_the_pin_the_pattern_and_the_prompt(world: World) -> None:
    _built(world)
    pin_id = _answer(_add("--new-board"))["pin"]["id"]

    response = _remake(world, pin_id, prompt=PROMPT)

    assert response.status_code == 200, response.text
    pin = response.json()
    assert pin["remaking"]["pattern"] == "model"
    assert pin["listing_title"] == NYE["title"]
    [turn] = _sent(world)
    assert "pinterest-week skill" in turn
    assert "Turn: remake" in turn
    assert f"Pin: {pin_id}" in turn
    assert "Pattern: model" in turn
    assert "Setting: a pine forest trail at golden hour" in turn
    assert "Person: a hiker in her 30s, laughing" in turn
    assert "designs/take-a-hike.png" in turn  # the print, Kittl's reference image
    assert f"etsy-listings pinterest pin replace {pin_id}" in turn
    assert "--pin" in turn  # turn failed names the pin


def test_an_approved_pin_goes_back_to_review_when_remade(world: World) -> None:
    _built(world)
    pin_id = _answer(_add("--new-board"))["pin"]["id"]
    client = _client(world)
    assert client.patch(f"/api/pinterest/pins/{pin_id}", json={"status": "approved"}).is_success

    pin = _remake(world, pin_id, pattern="flatlay").json()

    assert (pin["status"], pin["remaking"]["pattern"]) == ("pending", "flatlay")
    refused = client.patch(f"/api/pinterest/pins/{pin_id}", json={"status": "approved"})
    assert refused.status_code == 422  # the new scene first


def test_two_remakes_queue_as_two_turns(world: World) -> None:
    _built(world)
    first = _answer(_add("--new-board"))["pin"]["id"]
    second = _answer(_add("--new-board", slot=2))["pin"]["id"]

    assert _remake(world, first, prompt=PROMPT).status_code == 200
    assert _remake(world, second, pattern="flatlay").status_code == 200

    turns = _sent(world)
    assert [f"Pin: {first}" in turns[0], f"Pin: {second}" in turns[1]] == [True, True]
    assert len(PinterestStore(world.workspace).remaking()) == 2
    assert scene_budget(world.workspace, 15, now=datetime.now(UTC)).left == 13
    options = _client(world).get(f"/api/pinterest/options/{first}").json()
    assert options["scenes_left"] == 13


def test_the_agent_s_new_scene_ends_the_remake_and_uses_one(world: World) -> None:
    _built(world)
    pin_id = _answer(_add("--new-board"))["pin"]["id"]
    _remake(world, pin_id, prompt=PROMPT)

    result = _replace_with_scene(world, pin_id)

    assert result.exit_code == 0, result.output
    pin = _answer(result)["pin"]
    assert (pin["status"], pin["remaking"], pin["pattern"]) == ("pending", None, "model")
    assert pin["history"] == [{"mockup": MOCKUP}]
    assert _used_now(world) == 1
    assert scene_budget(world.workspace, 15, now=datetime.now(UTC)).left == 14


def test_a_remake_that_keeps_the_words_keeps_the_pin_s_seo_variant(world: World) -> None:
    """The remake turn's ``pin replace`` gives the pin's words but no ``--variant``: the same
    words are the same variant, so it is still marked used at upload (plan, PR 12)."""
    PinterestStore(world.workspace).put_seo(
        FIXTURE_LISTING,
        (SeoVariant(id="v1", title=TITLE, description=WORDS, created_at=PREPARE),),
    )
    _built(world)
    pin_id = _answer(_add("--new-board", title=TITLE, description=WORDS, variant="v1"))["pin"]["id"]
    _remake(world, pin_id, prompt=PROMPT)

    kept = _answer(_replace_with_scene(world, pin_id))["pin"]
    reworded = _answer(_replace_with_scene(world, pin_id, "--title", "My Own Title"))["pin"]

    assert kept["variant_id"] == "v1"
    assert (reworded["title"], reworded["variant_id"]) == ("My Own Title", None)


def test_a_remake_is_refused_when_no_scenes_are_left(world: World) -> None:
    _built(world)
    pin_id = _answer(_add("--new-board"))["pin"]["id"]
    _use_all(world, datetime.now(UTC))

    response = _remake(world, pin_id)

    assert response.status_code == 422
    assert "No AI scenes left" in response.text
    assert _sent(world) == []


def test_turn_failed_for_a_pin_ends_its_remake_and_tells_the_seller(world: World) -> None:
    _built(world)
    pin_id = _answer(_add("--new-board"))["pin"]["id"]
    _remake(world, pin_id)

    result = _pinterest(
        "turn",
        "failed",
        "--week",
        WEEK.isoformat(),
        "--pin",
        pin_id,
        "--reason",
        "Kittl warped the print twice",
    )

    assert result.exit_code == 0, result.output
    pin = PinterestStore(world.workspace).pin(pin_id)
    assert pin is not None
    assert pin.remaking is None
    [push] = world.pushes
    assert (push.title, push.body) == (
        "A Pinterest remake needs you",
        "Kittl warped the print twice",
    )
    assert push.path == f"/pinterest/pin/{pin_id}"


def test_a_remake_past_its_deadline_ends_and_tells_the_seller(world: World) -> None:
    _built(world)
    pin_id = _answer(_add("--new-board"))["pin"]["id"]
    _remake(world, pin_id)
    pin = PinterestStore(world.workspace).pin(pin_id)
    assert pin is not None
    assert pin.remaking is not None
    assert pin.remaking.deadline is not None

    world.at(pin.remaking.deadline + timedelta(minutes=1))
    world.job(TURNS_JOB)()

    after = PinterestStore(world.workspace).pin(pin_id)
    assert after is not None
    assert after.remaking is None
    [push] = [p for p in world.pushes if p.title == "A Pinterest remake needs you"]
    assert push.path == f"/pinterest/pin/{pin_id}"
