"""Monday's read-back (plan, PR 13; technical design, *Read-back and stats*, *Auto-adjust*): the
``pinterest_turns`` job sends a readback turn into the latest week's thread at 9 am each Monday,
once; the test plays the agent through ``etsy-listings pinterest week readback`` against the
real API (plan, P4). The app matches what the agent found to its own pins by title, board and
date, records each pin's link and stats snapshot, replaces the boards and runs auto-adjust.
The scripted host plays T3 Code; nothing reaches Pinterest or a real thread."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from etsy_listings.cli import pinterest as pinterest_cli
from etsy_listings.cli.app import app as cli_app
from etsy_listings.core.application.pinterest.jobs import TURNS_JOB, PinterestPushes, pin_week_jobs
from etsy_listings.core.pinterest.adjust import read_auto
from etsy_listings.core.pinterest.model import (
    Board,
    MockupSource,
    Pin,
    PinMedia,
    PinStatus,
    PinWeek,
    ShortlistReasons,
)
from etsy_listings.core.pinterest.slots import EASTERN
from etsy_listings.core.pinterest.store import PinterestStore
from etsy_listings.core.push.devices import DeviceStore, Subscription, SubscriptionKeys
from etsy_listings.core.push.sender import Push, RecordingSender
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app

from tests.support.builders import FIXTURE_LISTING
from tests.support.cli_host import ScriptedCliHost, completed
from tests.support.clients import FakeClients
from tests.support.pinterest import SynchronousPinRenders
from tests.support.t3 import T3_PATH, THREAD

LAST_WEEK = date(2026, 12, 21)
THIS_WEEK = date(2026, 12, 28)
MONDAY_9AM = datetime.combine(THIS_WEEK, time(9)).astimezone()
"""9 am on the PC's clock, the Monday the week of Dec 28 starts."""
OTHER_THREAD = "thread-last-week"
runner = CliRunner()


@dataclass
class World:
    workspace: Workspace
    host: ScriptedCliHost
    sender: RecordingSender

    def turns(self, at: datetime) -> None:
        clients = FakeClients(cli_host=self.host).factories()
        pushes = PinterestPushes(DeviceStore(self.workspace), self.sender)
        jobs = pin_week_jobs(self.workspace, clients, pushes, clock=lambda: at)
        next(job.run for job in jobs if job.name == TURNS_JOB)()

    def sent(self, thread: str = THREAD) -> list[str]:
        return [
            call.input_text or ""
            for call in self.host.run_calls
            if call.argv[1:4] == ["thread", "send", thread]
        ]

    @property
    def pushes(self) -> list[Push]:
        return [push for _device, push in self.sender.sent]

    @property
    def store(self) -> PinterestStore:
        return PinterestStore(self.workspace)

    def pin(self, pin_id: str) -> Pin:
        pin = self.store.pin(pin_id)
        assert pin is not None
        return pin


@pytest.fixture
def world(workspace_root: Path, monkeypatch: pytest.MonkeyPatch) -> World:
    workspace = Workspace.discover(root_override=workspace_root)
    host = ScriptedCliHost(installed={"t3": T3_PATH}, runs={("thread", "send"): completed("{}")})
    sender = RecordingSender()
    DeviceStore(workspace).add(
        Subscription(
            endpoint="https://web.push.apple.com/device",
            keys=SubscriptionKeys(p256dh="key", auth="auth"),
        ),
        name="iPhone",
        origin="https://pc.example.ts.net",
        now=MONDAY_9AM,
    )
    server = create_app(
        workspace,
        clients=FakeClients(cli_host=host).factories(),
        push_sender=sender,
        pin_renders=SynchronousPinRenders(workspace),
    )
    monkeypatch.setattr(pinterest_cli, "connect", lambda _url: TestClient(server))
    return World(workspace, host, sender)


def _week(world: World, monday: date, thread: str | None, status: str = "running") -> None:
    slots = [datetime.combine(monday + timedelta(days=n), time(20), EASTERN) for n in range(7)]
    world.store.put_week(
        PinWeek.model_validate(
            {
                "id": monday,
                "status": status,
                "thread_id": thread,
                "created_at": datetime.combine(monday, time(), EASTERN) - timedelta(days=2),
                "slots": slots,
            }
        )
    )


def _pin(world: World, n: int, *, day: int = 0, status: PinStatus = "posted", **fields: Any) -> str:
    """Pin ``n`` of last week, posted at 8 pm Eastern on its Monday plus ``day``."""
    if world.store.week(LAST_WEEK) is None:
        _week(world, LAST_WEEK, OTHER_THREAD, status="done")
    pin_id = f"{LAST_WEEK.isoformat()}-{n}"
    values: dict[str, Any] = {
        "id": pin_id,
        "week_id": LAST_WEEK,
        "slot_at": datetime.combine(LAST_WEEK + timedelta(days=day), time(20), EASTERN),
        "listing_name": FIXTURE_LISTING,
        "status": status,
        "pattern": "mockup",
        "source": MockupSource(mockup="m.png"),
        "media": PinMedia(file=f".state/pinterest/x/{pin_id}.jpg", render="done"),
        "title": f"Retro Hiking Shirt {n}",
        "description": "A retro hiking shirt.",
        "board": "Hiking Shirts",
        "reasons": ShortlistReasons(units_sold=3),
    }
    world.store.put_pin(Pin.model_validate(values | fields))
    return pin_id


def _readback(world: World, report: dict[str, Any], *, ok: bool = True) -> dict[str, Any]:
    path = world.workspace.root / "readback.json"
    path.write_bytes(json.dumps(report).encode("utf-8"))
    result = runner.invoke(
        cli_app,
        ["pinterest", "week", "readback", "--week", THIS_WEEK.isoformat(), "--file", str(path)],
    )
    assert result.exit_code == (0 if ok else 1), result.output
    answer: dict[str, Any] = json.loads(result.stdout)
    return answer


def _found(n: int, *, day: int = 0, clicks: int = 3, **fields: Any) -> dict[str, Any]:
    found = {
        "title": f"Retro Hiking Shirt {n}",
        "board": "Hiking Shirts",
        "date": (LAST_WEEK + timedelta(days=day)).isoformat(),
        "url": f"https://www.pinterest.com/pin/10{n}/",
        "impressions": 120,
        "saves": 4,
        "outbound_clicks": clicks,
    }
    return found | fields


# The turn


def test_the_readback_turn_goes_on_monday_at_9_am_once(world: World) -> None:
    _week(world, LAST_WEEK, OTHER_THREAD, status="done")
    _week(world, THIS_WEEK, THREAD)
    _pin(world, 1)

    world.turns(MONDAY_9AM - timedelta(minutes=1))
    assert world.sent() == []
    world.turns(MONDAY_9AM)
    world.turns(MONDAY_9AM + timedelta(minutes=1))
    world.turns(MONDAY_9AM + timedelta(days=1))

    [turn] = world.sent()
    assert "pinterest-week skill" in turn
    assert "Turn: readback" in turn
    assert f"Week: {THIS_WEEK.isoformat()}" in turn
    assert "week readback" in turn
    assert world.sent(OTHER_THREAD) == []
    run = world.workspace.pinterest_dir() / THIS_WEEK.isoformat() / "run"
    expected = json.loads((run / f"readback-{THIS_WEEK.isoformat()}.json").read_bytes())
    [pin] = expected["pins"]
    assert (pin["id"], pin["title"], pin["board"], pin["date"]) == (
        f"{LAST_WEEK.isoformat()}-1",
        "Retro Hiking Shirt 1",
        "Hiking Shirts",
        LAST_WEEK.isoformat(),
    )


def test_the_readback_goes_to_last_week_s_thread_when_the_new_week_has_none(
    world: World,
) -> None:
    _week(world, LAST_WEEK, OTHER_THREAD)
    _week(world, THIS_WEEK, None, status="building")
    _pin(world, 1)

    world.turns(MONDAY_9AM)

    assert len(world.sent(OTHER_THREAD)) == 1
    assert world.sent() == []


def test_no_readback_turn_with_no_pin_to_read(world: World) -> None:
    _week(world, THIS_WEEK, THREAD)

    world.turns(MONDAY_9AM)

    assert world.sent() == []


# What the agent found


def _sent(world: World) -> None:
    _week(world, LAST_WEEK, OTHER_THREAD, status="done")
    _week(world, THIS_WEEK, THREAD)
    world.turns(MONDAY_9AM)


def test_found_pins_are_matched_by_title_board_and_date(world: World) -> None:
    one = _pin(world, 1)
    two = _pin(world, 2, day=1)
    gone = _pin(world, 3, day=2)
    _sent(world)

    answer = _readback(
        world,
        {
            "pins": [
                _found(1, clicks=7),
                # Pinterest's own spacing and case don't hide a match.
                _found(2, day=1, title="retro hiking  shirt 2"),
                # Same title and board on another day is another pin.
                _found(3, day=4),
                _found(9),
            ],
            "range_end": "2026-12-27",
        },
    )

    assert answer["ok"] is True
    assert answer["matched"] == [one, two]
    assert answer["not_found"] == [gone]
    assert answer["unmatched"] == ["Retro Hiking Shirt 3", "Retro Hiking Shirt 9"]
    first = world.pin(one)
    assert first.url == "https://www.pinterest.com/pin/101/"
    [snapshot] = first.stats
    assert (snapshot.impressions, snapshot.saves, snapshot.outbound_clicks) == (120, 4, 7)
    assert snapshot.range_end == date(2026, 12, 27)
    missing = world.pin(gone)
    assert (missing.url, missing.stats) == (None, ())


def test_each_readback_adds_a_snapshot(world: World) -> None:
    one = _pin(world, 1)
    _sent(world)
    _readback(world, {"pins": [_found(1, clicks=2)]})
    next_monday = MONDAY_9AM + timedelta(days=7)
    world.turns(next_monday)

    _readback(world, {"pins": [_found(1, clicks=5)]})

    assert [s.outbound_clicks for s in world.pin(one).stats] == [2, 5]
    assert world.pin(one).stats[0].range_end == date(2026, 12, 27)
    assert world.pin(one).stats[1].range_end == date(2027, 1, 3)


def test_the_account_s_boards_replace_the_known_ones(world: World) -> None:
    world.store.put_board(Board(name="Old Board"))
    _pin(world, 1)
    pending = _pin(world, 4, status="pending", board="Trail Shirts", new_board=True)
    _sent(world)

    _readback(
        world,
        {
            "pins": [],
            "boards": [
                {
                    "name": "Hiking Shirts",
                    "url": "https://pinterest.com/x/hiking/",
                    "pin_count": 12,
                },
                {"name": "Trail Shirts", "pin_count": 1},
            ],
        },
    )

    boards = {board.name: board for board in world.store.boards()}
    assert sorted(boards) == ["Hiking Shirts", "Trail Shirts"]
    assert boards["Hiking Shirts"].pin_count == 12
    assert world.pin(pending).new_board is False


def test_a_readback_with_no_turn_waiting_is_refused(world: World) -> None:
    _week(world, THIS_WEEK, THREAD)

    answer = _readback(world, {"pins": []}, ok=False)

    assert answer["ok"] is False
    assert answer["errors"][0]["field"] == "week"


def test_the_readback_runs_auto_adjust(world: World) -> None:
    seasonal = ShortlistReasons.model_validate(
        {
            "seasonal": [
                {"id": "nye", "name": "New Year's Eve", "day": "2026-12-31", "days_until": 3}
            ]
        }
    )
    _pin(world, 1, reasons=seasonal)
    _pin(world, 2, day=1)
    _sent(world)

    _readback(world, {"pins": [_found(1, clicks=30), _found(2, day=1, clicks=0)]})

    auto = read_auto(world.workspace)
    assert auto is not None
    assert auto.clicks == 30
    assert (auto.shares.seasonal, auto.shares.best) == (70, 10)
    assert auto.balance_reason.startswith("Seasonal pins earned")


def test_a_readback_the_agent_can_t_finish_tells_the_seller(world: World) -> None:
    _pin(world, 1)
    _sent(world)

    result = runner.invoke(
        cli_app,
        [
            "pinterest", "turn", "failed", "--week", THIS_WEEK.isoformat(),
            "--reason", "Chrome isn't signed in to Pinterest",
        ],
    )  # fmt: skip

    assert result.exit_code == 0, result.output
    [push] = world.pushes
    assert (push.title, push.body) == (
        "Pinterest stats need you",
        "Chrome isn't signed in to Pinterest",
    )
    week = world.store.week(THIS_WEEK)
    assert week is not None
    assert week.readback is not None
    assert week.readback.error == "Chrome isn't signed in to Pinterest"
    assert week.turn is None
    world.turns(MONDAY_9AM + timedelta(minutes=5))
    assert len(world.sent()) == 1
