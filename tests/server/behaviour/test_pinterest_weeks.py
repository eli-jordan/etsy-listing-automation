"""Pin weeks and their agent (plan, PR 4; technical design, *Building a pin week*, *The CLI*,
*Timeout*, *Notifications*): the build job writes the run folder and starts the week's T3
thread; the scripted ``t3`` plays T3 Code and the test plays the agent through
``etsy-listings pinterest`` against the real API (plan P4). Pushes go to a recording sender."""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from typer.testing import CliRunner

from etsy_listings.cli import pinterest as pinterest_cli
from etsy_listings.cli.app import app as cli_app
from etsy_listings.core.application.follow_up_jobs import server_jobs
from etsy_listings.core.application.pinterest.jobs import (
    BUILD_JOB,
    TURNS_JOB,
    PinterestPushes,
    pin_week_jobs,
)
from etsy_listings.core.clients.etsy.fakes import FakeEtsyMarketClient, market_listing
from etsy_listings.core.config.pinterest import Shares
from etsy_listings.core.pinterest.adjust import AutoValues, MixShares, write_auto
from etsy_listings.core.pinterest.model import Board, SeoVariant
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.push.devices import DeviceStore, Subscription, SubscriptionKeys
from etsy_listings.core.push.sender import Push, RecordingSender
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING, copy_listing, edit_listing, set_etsy_shop_id
from tests.support.cli_host import ScriptedCliHost, completed
from tests.support.clients import FakeClients
from tests.support.listings import applied
from tests.support.pinterest import SynchronousPinRenders
from tests.support.t3 import T3_PATH, THREAD, t3_opened, t3_shown

SHOP_ID = 67961328
HIKE, PARK = 4630158848, 4630158849
WEEK = date(2026, 12, 28)
PREPARE = datetime(2026, 12, 26, 9, 0).astimezone()
"""Saturday 9 am on the PC's clock, the default ``prepare``, before the week of Dec 28."""
MOCKUP = ".cache/renders/take-a-hike/flat-lay-01/moss.png"
NYE = {"title": "Cheers to 2027 Shirt", "tags": ["new year"], "section": "New Years Eve"}
runner = CliRunner()


@dataclass
class World:
    workspace: Workspace
    host: ScriptedCliHost
    market: FakeEtsyMarketClient
    sender: RecordingSender
    now: list[datetime]

    def job(self, name: str) -> Callable[[], None]:
        clients = FakeClients(cli_host=self.host, etsy_market=self.market).factories()
        pushes = PinterestPushes(DeviceStore(self.workspace), self.sender)
        jobs = pin_week_jobs(self.workspace, clients, pushes, clock=lambda: self.now[0])
        return next(job.run for job in jobs if job.name == name)

    def at(self, moment: datetime) -> None:
        self.now[0] = moment

    @property
    def starts(self) -> list[list[str]]:
        return [argv for argv in self.host.ran if argv[1:3] == ["thread", "start"]]

    @property
    def pushes(self) -> list[Push]:
        return [push for _device, push in self.sender.sent]


def _etsy(**fields: Any) -> dict[str, Any]:
    return {"description": {"lead": ""}, "renewal": "manual", **fields}


@pytest.fixture
def world(workspace_root: Path, monkeypatch: pytest.MonkeyPatch) -> World:
    set_etsy_shop_id(workspace_root, SHOP_ID)
    edit_listing(workspace_root, etsy=_etsy(**NYE))
    copy_listing(
        workspace_root, "park-tee", etsy=_etsy(title="National Park Tee", tags=[], section=None)
    )
    (workspace_root / "pinterest.yaml").write_bytes(
        b"agent:\n  t3_project: shop-workspace\n  provider: claudeAgent\n"
        b"  model: claude-opus-5-5\n  options: {effort: medium}\n  timeout_minutes: 60\n"
    )
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    applied(workspace, "park-tee", etsy_listing_id=PARK)
    _mockup(workspace_root / MOCKUP)
    market = FakeEtsyMarketClient()
    market.seed_listing(market_listing(HIKE, shop_id=SHOP_ID))
    market.seed_listing(market_listing(PARK, shop_id=SHOP_ID))
    host = ScriptedCliHost(
        installed={"t3": T3_PATH},
        runs={
            ("thread", "start"): t3_opened(),
            ("thread", "show"): t3_shown(),
            ("thread", "send"): completed("{}"),
        },
    )
    sender = RecordingSender()
    DeviceStore(workspace).add(
        Subscription(
            endpoint="https://web.push.apple.com/device",
            keys=SubscriptionKeys(p256dh="key", auth="auth"),
        ),
        name="iPhone",
        origin="https://pc.example.ts.net",
        now=PREPARE,
    )
    server = create_app(
        workspace,
        clients=FakeClients(cli_host=host, etsy_market=market).factories(),
        push_sender=sender,
        pin_renders=SynchronousPinRenders(workspace),
    )
    monkeypatch.setattr(pinterest_cli, "connect", lambda _url: TestClient(server))
    return World(workspace, host, market, sender, [PREPARE])


def _mockup(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (480, 480), (90, 110, 60)).save(path)


def _built(world: World) -> None:
    world.job(BUILD_JOB)()
    assert len(world.starts) == 1


def _pinterest(*args: str) -> Any:
    return runner.invoke(cli_app, ["pinterest", *args])


def _add(*extra: str, slot: int = 1, listing: str = FIXTURE_LISTING, **options: str) -> Any:
    fields = {
        "week": WEEK.isoformat(),
        "slot": str(slot),
        "listing": listing,
        "pattern": "mockup",
        "mockup": MOCKUP,
        "title": "New Year's Eve Shirt for a 2027 Party",
        "description": "A retro tee to ring in 2027.",
        "board": "New Years Eve Shirts",
        **options,
    }
    # An option given as "" is left out.
    argv = [part for key, value in fields.items() if value for part in (f"--{key}", value)]
    return _pinterest("pin", "add", *argv, *extra)


def _answer(result: Any) -> dict[str, Any]:
    body: dict[str, Any] = json.loads(result.stdout)
    return body


# Building the week


def test_the_build_waits_for_the_prepare_time_and_builds_the_week_once(world: World) -> None:
    world.at(PREPARE - timedelta(minutes=1))
    world.job(BUILD_JOB)()
    assert world.starts == []

    world.at(PREPARE)
    world.job(BUILD_JOB)()
    world.at(PREPARE + timedelta(minutes=5))
    world.job(BUILD_JOB)()

    assert len(world.starts) == 1
    week = PinterestStore(world.workspace).week(WEEK)
    assert week is not None
    assert (week.status, week.thread_id) == ("building", THREAD)
    assert week.turn is not None
    assert (week.turn.kind, week.turn.deadline) == ("build", PREPARE + timedelta(minutes=60))
    assert len(week.slots) == 7


def test_the_thread_starts_with_the_week_s_title_and_the_agent_settings(world: World) -> None:
    _built(world)

    [argv] = world.starts
    assert argv[3] == "shop-workspace"
    assert argv[argv.index("--title") + 1] == "Pinterest pins · Dec 28 – Jan 3"
    assert argv[argv.index("--provider") + 1] == "claudeAgent"
    assert argv[argv.index("--model") + 1] == "claude-opus-5-5"
    assert "effort=medium" in argv


def test_the_brief_and_the_run_files(world: World) -> None:
    _built(world)

    run = world.workspace.pinterest_dir() / WEEK.isoformat() / "run"
    brief = (run / "brief.txt").read_text(encoding="utf-8")
    sent = next(c.input_text for c in world.host.run_calls if c.argv[1:3] == ["thread", "start"])
    assert sent is not None
    assert brief in sent
    # The skill files, which the workspace doesn't link: the week's, and the SEO one it calls.
    hosted = sent.removeprefix(brief)
    assert "skills/pinterest-week/SKILL.md" in hosted.replace("\\", "/")
    assert "skills/pinterest-seo/SKILL.md" in hosted.replace("\\", "/")
    assert "pinterest-week skill" in brief
    assert "Turn: build" in brief
    # The thread joins the seller's Pinterest group first, as an order's joins Etsy Orders.
    assert brief.startswith("First, unless this thread is already grouped, call `t3_thread_group`")
    assert '"name":"Listings • Pinterest"' in brief
    assert f"Week: {WEEK.isoformat()}" in brief
    assert str(run) in brief
    assert "etsy-listings pinterest week ready" in brief

    shortlist = json.loads((run / "shortlist.json").read_text(encoding="utf-8"))
    [entry] = [e for e in shortlist["entries"] if e["listing_name"] == FIXTURE_LISTING]
    assert (entry["etsy_id"], entry["taken_as"]) == (HIKE, "seasonal")
    assert entry["mockups"] == [MOCKUP]
    assert entry["design"] == "designs/take-a-hike.png"
    assert entry["variants"] == []
    assert entry["needs_variants"] is True  # no variants yet: the agent runs pinterest-seo
    assert json.loads((run / "boards.json").read_text(encoding="utf-8")) == []
    mix = json.loads((run / "mix.json").read_text(encoding="utf-8"))
    # At 7 a week the mix's default 2 AI scenes, from 15 left this month, and 1 video.
    assert (mix["app_made"], mix["scenes"], mix["videos"]) == (4, 2, 1)
    assert mix["scenes_left"] == 15
    assert len(mix["slots"]) == 7


@pytest.mark.parametrize(("switch", "mix"), [("true", (2, 1, 4)), ("false", (4, 2, 1))])
def test_the_build_takes_auto_adjust_s_mix_while_auto_is_on(
    world: World, switch: str, mix: tuple[int, int, int]
) -> None:
    """After a read-back the automatic mix replaces the hand-set one (technical design,
    *Auto-adjust*); with auto-adjust off the hand-set one stays."""
    write_auto(
        world.workspace,
        AutoValues(
            at=PREPARE - timedelta(days=5),
            clicks=40,
            shares=Shares(seasonal=10, new=20, best=70),
            balance_reason="Best sellers earned 4× the clicks of seasonal pins in 8 weeks",
            mix=MixShares(app_made=30, scenes=10, videos=60),
            mix_reason="Videos earned 3× the clicks of app-made pins in 8 weeks",
        ),
    )
    with (world.workspace.root / "pinterest.yaml").open("ab") as file:
        file.write(f"mix:\n  auto: {switch}\n".encode())

    _built(world)

    run = world.workspace.pinterest_dir() / WEEK.isoformat() / "run"
    found = json.loads((run / "mix.json").read_text(encoding="utf-8"))
    assert (found["app_made"], found["scenes"], found["videos"]) == mix


USED = PREPARE - timedelta(days=30)


@pytest.mark.parametrize(("v2_used_at", "offered"), [(None, ["v2"]), (USED, [])])
def test_the_shortlist_offers_unused_variants_and_flags_a_listing_with_none_left(
    world: World, v2_used_at: datetime | None, offered: list[str]
) -> None:
    """A variant used at upload is never offered again; a listing whose variants are all used
    is reported as needing new ones (plan, PR 12)."""
    PinterestStore(world.workspace).put_seo(
        FIXTURE_LISTING,
        (
            SeoVariant(id="v1", title="t", description="d", created_at=USED, used_at=USED),
            SeoVariant(id="v2", title="t", description="d", created_at=USED, used_at=v2_used_at),
        ),
    )
    _built(world)

    run = world.workspace.pinterest_dir() / WEEK.isoformat() / "run"
    shortlist = json.loads((run / "shortlist.json").read_text(encoding="utf-8"))
    [entry] = [e for e in shortlist["entries"] if e["listing_name"] == FIXTURE_LISTING]
    assert [v["id"] for v in entry["variants"]] == offered
    assert entry["needs_variants"] is (offered == [])


def test_an_empty_signals_cache_is_refreshed_from_etsy_before_the_shortlist(
    world: World,
) -> None:
    _built(world)

    assert world.market.count("shop_active_listings") == 1
    week = PinterestStore(world.workspace).week(WEEK)
    assert week is not None
    assert FIXTURE_LISTING in {entry.listing_name for entry in week.shortlist.entries}


def test_a_thread_that_won_t_start_leaves_no_week_so_the_next_run_tries_again(
    world: World,
) -> None:
    world.host = ScriptedCliHost(installed={})
    world.job(BUILD_JOB)()

    assert PinterestStore(world.workspace).week(WEEK) is None


def test_a_week_with_nothing_to_pin_starts_no_thread(world: World) -> None:
    world.market = FakeEtsyMarketClient()  # no active listings: nothing is eligible

    world.job(BUILD_JOB)()

    assert world.starts == []
    assert PinterestStore(world.workspace).week(WEEK) is None


def test_the_week_jobs_run_with_the_server_s_jobs(world: World) -> None:
    live = create_app(world.workspace, timed_jobs=server_jobs, push_sender=RecordingSender())

    assert {BUILD_JOB, TURNS_JOB} <= live.state.services.scheduler.job_names


# pin add and pin replace


def test_pin_add_fills_a_slot_and_renders_its_image(world: World) -> None:
    _built(world)

    result = _add("--new-board")

    assert result.exit_code == 0, result.output
    answer = _answer(result)
    assert (answer["ok"], answer["errors"], answer["render_errors"]) == (True, [], [])
    pin = answer["pin"]
    assert (pin["id"], pin["status"], pin["listing_name"]) == (
        f"{WEEK.isoformat()}-1",
        "pending",
        FIXTURE_LISTING,
    )
    assert pin["slot_at"] == "2026-12-28T20:00:00-05:00"
    assert pin["media"]["render"] == "done"
    assert pin["link"] == f"https://naturallyinkedstudio.etsy.com/listing/{HIKE}"
    assert (pin["board"], pin["new_board"]) == ("New Years Eve Shirts", True)
    assert pin["reasons"]["seasonal"][0]["id"] == "new-years-eve"
    # Wording given without --variant is the agent's own: no SEO variant (PR 12 replaces P3).
    assert pin["variant_id"] is None
    assert PinterestStore(world.workspace).seo(FIXTURE_LISTING) == ()


def test_pin_add_takes_an_unused_variant_and_refuses_a_used_one(world: World) -> None:
    PinterestStore(world.workspace).put_seo(
        FIXTURE_LISTING,
        (
            SeoVariant(id="used", title="t", description="d", created_at=PREPARE, used_at=PREPARE),
            SeoVariant(id="fresh", title="t", description="d", created_at=PREPARE),
        ),
    )
    _built(world)

    refused = _add("--new-board", variant="used")
    taken = _add("--new-board", variant="fresh")

    assert [error["field"] for error in _answer(refused)["errors"]] == ["variant"]
    assert "used" in _answer(refused)["errors"][0]["message"]
    assert _answer(taken)["pin"]["variant_id"] == "fresh"


def test_pin_add_returns_every_refusal_at_once(world: World) -> None:
    _built(world)
    PinterestStore(world.workspace).put_board(Board(name="New Years Eve Shirts"))
    assert _add("--new-board").exit_code == 1
    assert _add().exit_code == 0

    taken = _add(
        "--new-board",
        listing="no-such-listing",
        mockup=".cache/renders/take-a-hike/flat-lay-01/black.png",
        title="t" * 101,
        description="d" * 501,
    )
    unknown_board = _add(slot=2, board="Party Shirts")

    assert taken.exit_code == 1
    answer = _answer(taken)
    assert answer["ok"] is False
    assert {error["field"] for error in answer["errors"]} == {
        "slot",
        "listing",
        "mockup",
        "title",
        "description",
        "new_board",
    }
    assert [error["field"] for error in _answer(unknown_board)["errors"]] == ["new_board"]


def test_pin_add_refuses_a_mockup_outside_the_listing_s_gallery(world: World) -> None:
    _built(world)
    _mockup(world.workspace.root / "elsewhere.png")

    answer = _answer(_add(mockup="elsewhere.png", board="Hiking Shirts"))

    assert [error["field"] for error in answer["errors"]] == ["mockup", "new_board"]


def test_a_render_error_comes_back_on_the_agent_s_next_call(world: World) -> None:
    _built(world)
    (world.workspace.root / MOCKUP).write_bytes(b"not an image")

    _add("--new-board")
    answer = _answer(_pinterest("week", "ready", "--week", WEEK.isoformat()))

    [failed] = answer["render_errors"]
    assert failed["pin"] == f"{WEEK.isoformat()}-1"
    assert failed["error"]


def test_pin_replace_keeps_the_slot_and_returns_the_pin_to_pending(world: World) -> None:
    _built(world)
    pin_id = _answer(_add("--new-board"))["pin"]["id"]

    result = _pinterest(
        "pin",
        "replace",
        pin_id,
        "--pattern",
        "artwork",
        "--colour",
        "#1d3b2a",
        "--title",
        "Retro Hiking Shirt",
        "--description",
        "Take a hike.",
        "--board",
        "New Years Eve Shirts",
        "--new-board",
    )

    assert result.exit_code == 0, result.output
    pin = _answer(result)["pin"]
    assert (pin["id"], pin["slot_at"], pin["status"]) == (
        pin_id,
        "2026-12-28T20:00:00-05:00",
        "pending",
    )
    assert pin["source"] == {"artwork": "designs/take-a-hike.png", "colour": "#1d3b2a"}
    assert pin["history"] == [{"mockup": MOCKUP}]
    assert pin["media"]["render"] == "done"


# Ending the build


def test_week_ready_marks_the_week_ready_and_pushes_once(world: World) -> None:
    _built(world)
    _add("--new-board")

    first = _pinterest("week", "ready", "--week", WEEK.isoformat())
    again = _pinterest("week", "ready", "--week", WEEK.isoformat())

    assert (first.exit_code, again.exit_code) == (0, 0)
    week = PinterestStore(world.workspace).week(WEEK)
    assert week is not None
    assert (week.status, week.timed_out, week.turn) == ("ready", False, None)
    [push] = world.pushes
    assert (push.body, push.path) == ("Next week's 1 pin is ready", "/pinterest")


def test_the_build_timeout_marks_the_week_ready_with_the_days_left_to_fill(
    world: World,
) -> None:
    _built(world)
    _add("--new-board")
    _add("--new-board", slot=2)

    world.at(PREPARE + timedelta(minutes=59))
    world.job(TURNS_JOB)()
    assert world.pushes == []
    world.at(PREPARE + timedelta(minutes=60))
    world.job(TURNS_JOB)()
    world.job(TURNS_JOB)()
    late = _pinterest("week", "ready", "--week", WEEK.isoformat())

    assert late.exit_code == 0
    week = PinterestStore(world.workspace).week(WEEK)
    assert week is not None
    assert (week.status, week.timed_out) == ("ready", True)
    [push] = world.pushes
    assert (push.body, push.path) == ("2 of 7 pins ready, 5 days to fill", "/pinterest")


def test_turn_failed_pushes_the_agent_s_reason(world: World) -> None:
    _built(world)

    result = _pinterest(
        "turn", "failed", "--week", WEEK.isoformat(), "--reason", "Chrome is signed out"
    )

    assert result.exit_code == 0, result.output
    [push] = world.pushes
    assert push.body == "Chrome is signed out"
    assert push.path == "/pinterest"


def test_pinterest_pushes_follow_their_notification_switch(world: World) -> None:
    (world.workspace.root / "settings.yaml").write_bytes(b"notifications:\n  pinterest: false\n")
    _built(world)

    _pinterest("week", "ready", "--week", WEEK.isoformat())

    assert world.pushes == []


def test_a_week_the_app_never_built_is_refused(world: World) -> None:
    result = _pinterest("week", "ready", "--week", WEEK.isoformat())

    assert result.exit_code == 1
    assert "2026-12-28" in result.output
