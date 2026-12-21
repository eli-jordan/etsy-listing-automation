"""Posting a pin week (plan, PR 9; technical design, *Posting*, *Notifications*, *Timed jobs*):
the ``pinterest_turns`` job writes the bulk CSV and sends post and verify turns into the week's
thread; the test plays the agent through ``etsy-listings pinterest week uploaded`` and ``week
verified`` against the real API (plan, P4). The scripted host plays T3 Code; nothing reaches
Pinterest, GitHub Pages or a real thread. Pushes go to a recording sender.

The routes stamp the wall clock, so slots and the job's clock are set from it (``T0``)."""

from __future__ import annotations

import csv
import io
import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from typer.testing import CliRunner

from etsy_listings.cli import pinterest as pinterest_cli
from etsy_listings.cli.app import app as cli_app
from etsy_listings.core.application.pinterest.jobs import TURNS_JOB, PinterestPushes, pin_week_jobs
from etsy_listings.core.application.pinterest.posting import VERIFY_BACKOFF
from etsy_listings.core.pinterest.model import (
    MockupSource,
    Pin,
    PinMedia,
    PinStatus,
    PinWeek,
    SeoVariant,
    Turn,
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
from tests.support.t3 import T3_PATH, THREAD, t3_refused

T0 = datetime.now(UTC).replace(microsecond=0)
WEEK = date(2026, 12, 28)
PAGES = "https://eli-jordan.github.io/naturallyinkedstudio-pins/"
runner = CliRunner()


@dataclass
class World:
    workspace: Workspace
    host: ScriptedCliHost
    sender: RecordingSender
    now: list[datetime]

    def turns(self, at: datetime | None = None) -> None:
        if at is not None:
            self.now[0] = at
        clients = FakeClients(cli_host=self.host).factories()
        pushes = PinterestPushes(DeviceStore(self.workspace), self.sender)
        jobs = pin_week_jobs(self.workspace, clients, pushes, clock=lambda: self.now[0])
        next(job.run for job in jobs if job.name == TURNS_JOB)()

    @property
    def sent(self) -> list[str]:
        """Each turn sent into the week's thread."""
        return [
            call.input_text or ""
            for call in self.host.run_calls
            if call.argv[1:4] == ["thread", "send", THREAD]
        ]

    @property
    def pushes(self) -> list[Push]:
        return [push for _device, push in self.sender.sent]

    @property
    def store(self) -> PinterestStore:
        return PinterestStore(self.workspace)

    def week(self) -> PinWeek:
        week = self.store.week(WEEK)
        assert week is not None
        return week

    def pin(self, n: int) -> Pin:
        pin = self.store.pin(_id(n))
        assert pin is not None
        return pin

    def run(self) -> Path:
        return self.workspace.pinterest_dir() / WEEK.isoformat() / "run"


def _id(n: int) -> str:
    return f"{WEEK.isoformat()}-{n}"


@pytest.fixture(autouse=True)
def _clock_now() -> None:
    """``T0`` from each test's own start, so a slow collection can't put the routes' clock
    minutes past it."""
    global T0  # noqa: PLW0603 -- the tests read T0 as the wall clock they run at
    T0 = datetime.now(UTC).replace(microsecond=0)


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
        now=T0,
    )
    server = create_app(
        workspace,
        clients=FakeClients(cli_host=host).factories(),
        push_sender=sender,
        pin_renders=SynchronousPinRenders(workspace),
    )
    monkeypatch.setattr(pinterest_cli, "connect", lambda _url: TestClient(server))
    return World(workspace, host, sender, [T0])


def _week(world: World, *slots: datetime, status: str = "ready") -> None:
    world.store.put_week(
        PinWeek.model_validate(
            {
                "id": WEEK,
                "status": status,
                "thread_id": THREAD,
                "created_at": T0 - timedelta(days=1),
                "ready_at": T0 - timedelta(days=1),
                "slots": slots,
            }
        )
    )


def _pin(
    world: World,
    n: int,
    slot: datetime,
    status: PinStatus = "approved",
    *,
    approved_at: datetime | None = None,
    **fields: Any,
) -> None:
    media = f".state/pinterest/{WEEK.isoformat()}/media/{_id(n)}.jpg"
    (world.workspace.root / media).parent.mkdir(parents=True, exist_ok=True)
    (world.workspace.root / media).write_bytes(b"jpeg")
    values: dict[str, Any] = {
        "id": _id(n),
        "week_id": WEEK,
        "slot_at": slot,
        "listing_name": FIXTURE_LISTING,
        "status": status,
        "pattern": "mockup",
        "source": MockupSource(mockup="m.png"),
        "media": PinMedia(file=media, render="done"),
        "title": f"Hiking Shirt {n}",
        "description": "A retro hiking shirt.",
        "board": "Hiking Shirts",
        "link": "https://naturallyinkedstudio.etsy.com/listing/4630158848",
        "variant_id": f"v{n}",
        "approved_at": approved_at or T0 - timedelta(hours=1),
    }
    world.store.put_pin(Pin.model_validate(values | fields))


def _pinterest(*args: str) -> Any:
    return runner.invoke(cli_app, ["pinterest", *args])


def _answer(result: Any) -> dict[str, Any]:
    body: dict[str, Any] = json.loads(result.stdout)
    return body


def _uploaded(*numbers: int) -> Any:
    pins = ",".join(_id(n) for n in numbers)
    return _pinterest("week", "uploaded", "--week", WEEK.isoformat(), "--pins", pins)


def _verified(world: World, report: dict[str, Any]) -> Any:
    path = world.workspace.root / "verified.json"
    path.write_bytes(json.dumps(report).encode("utf-8"))
    return _pinterest("week", "verified", "--week", WEEK.isoformat(), "--file", str(path))


DAY = timedelta(days=1)


def _posted(world: World, *numbers: int) -> None:
    """A post turn sent and the agent's upload of ``numbers`` recorded."""
    world.turns()
    assert len(world.sent) == 1
    assert _uploaded(*numbers).exit_code == 0


# The post turn


def test_a_post_turn_waits_ten_minutes_after_the_last_approval(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY, approved_at=T0 - timedelta(minutes=30))
    _pin(world, 2, T0 + 2 * DAY, approved_at=T0 - timedelta(minutes=9))

    world.turns(T0)
    assert world.sent == []

    world.turns(T0 + timedelta(minutes=1))
    world.turns(T0 + timedelta(minutes=2))

    [turn] = world.sent
    assert "pinterest-week skill" in turn
    assert "Turn: post" in turn
    assert f"Week: {WEEK.isoformat()}" in turn
    assert "upload-1.csv" in turn
    week = world.week()
    assert week.turn is not None
    assert week.turn.kind == "post"
    [upload] = week.uploads
    assert upload.pin_ids == (_id(1), _id(2))
    assert {world.pin(1).status, world.pin(2).status} == {"approved"}


def test_the_upload_s_csv_and_media_list(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    world.store.put_seo(
        FIXTURE_LISTING,
        (
            SeoVariant(
                id="v1", title="t", description="d", keywords=("hiking shirt",), created_at=T0
            ),
        ),
    )
    _pin(world, 1, T0 + DAY)
    _pin(world, 2, T0 + 2 * DAY, status="pending")

    world.turns()

    text = (world.run() / "upload-1.csv").read_text(encoding="utf-8")
    [row] = list(csv.DictReader(io.StringIO(text)))
    publish = (T0 + DAY).astimezone(EASTERN).replace(tzinfo=None).isoformat()
    assert row["Title"] == "Hiking Shirt 1"
    assert row["Media URL"] == f"{PAGES}media/{WEEK.isoformat()}/{_id(1)}.jpg"
    assert row["Publish date"] == publish
    assert row["Keywords"] == "hiking shirt"
    media = json.loads((world.run() / "upload-1.json").read_text(encoding="utf-8"))
    assert media["pins"] == [_id(1)]
    [copy] = media["media"]
    assert Path(copy["from"]) == world.workspace.root / world.pin(1).media.file
    assert copy["to"] == f"media/{WEEK.isoformat()}/{_id(1)}.jpg"
    assert copy["url"] == row["Media URL"]
    assert media["pages_repo"] == "eli-jordan/naturallyinkedstudio-pins"


def test_no_post_turn_while_one_is_in_flight(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY)

    world.turns()
    _pin(world, 2, T0 + 2 * DAY, approved_at=T0 - timedelta(hours=1))
    world.turns(T0 + timedelta(minutes=20))

    assert len(world.sent) == 1


def test_a_pin_less_than_three_hours_from_its_slot_is_dropped_with_a_reason(
    world: World,
) -> None:
    _week(world, T0 + timedelta(hours=2), T0 + DAY)
    _pin(world, 1, T0 + timedelta(hours=2))

    world.turns()

    pin = world.pin(1)
    assert pin.status == "dropped"
    assert pin.error is not None
    assert "3 hours" in pin.error
    assert world.sent == []


def test_a_pin_still_to_review_at_its_time_is_dropped(world: World) -> None:
    _week(world, T0 + timedelta(hours=1), T0 + DAY)
    _pin(world, 1, T0 + timedelta(hours=1), status="pending")
    _pin(world, 2, T0 + DAY, status="pending")

    world.turns(T0 + timedelta(minutes=59))
    assert world.pin(1).status == "pending"
    world.turns(T0 + timedelta(hours=1))

    assert (world.pin(1).status, world.pin(2).status) == ("dropped", "pending")


# The upload and the verify turn


def test_week_uploaded_moves_the_pins_and_sets_the_verify_time(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    world.store.put_seo(
        FIXTURE_LISTING, (SeoVariant(id="v1", title="t", description="d", created_at=T0),)
    )
    _pin(world, 1, T0 + DAY)
    _pin(world, 2, T0 + 2 * DAY)
    world.turns()

    result = _uploaded(1)

    assert result.exit_code == 0, result.output
    assert _answer(result)["ok"] is True
    assert (world.pin(1).status, world.pin(2).status) == ("uploading", "approved")
    week = world.week()
    assert week.turn is None
    [upload] = week.uploads
    assert upload.pin_ids == (_id(1),)
    assert upload.verify_due is not None
    first = VERIFY_BACKOFF[0]
    assert first <= upload.verify_due - T0 < first + timedelta(minutes=1)
    [variant] = world.store.seo(FIXTURE_LISTING)
    assert variant.used_at is not None  # a pin's variant is used once it is uploaded


def test_week_uploaded_refuses_a_pin_the_turn_didn_t_send(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY)
    world.turns()
    _pin(world, 2, T0 + 2 * DAY)

    result = _uploaded(1, 2)

    assert result.exit_code == 1
    assert [error["field"] for error in _answer(result)["errors"]] == ["pins"]
    assert world.pin(1).status == "approved"


def test_the_first_verify_turn_follows_the_upload_shortly(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY)
    _posted(world, 1)

    world.turns(T0 + timedelta(seconds=10))
    assert len(world.sent) == 1
    world.turns(T0 + timedelta(minutes=2))
    world.turns(T0 + timedelta(minutes=3))

    assert len(world.sent) == 2
    verify = world.sent[1]
    assert "Turn: verify" in verify
    assert "verify-1.json" in verify
    assert "is `missing`" in verify  # not `failed`: a later check looks again
    check = json.loads((world.run() / "verify-1.json").read_text(encoding="utf-8"))
    [expected] = check["pins"]
    assert (expected["id"], expected["title"], expected["board"]) == (
        _id(1),
        "Hiking Shirt 1",
        "Hiking Shirts",
    )
    turn = world.week().turn
    assert turn is not None
    assert turn.kind == "verify"


def test_verified_schedules_a_found_pin_and_records_its_new_board(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY, board="Trail Shirts", new_board=True)
    _pin(world, 2, T0 + 2 * DAY, status="pending", board="Trail Shirts", new_board=True)
    _posted(world, 1)
    world.turns(T0 + timedelta(hours=3, minutes=2))

    result = _verified(
        world,
        {
            "pins": [{"id": _id(1), "status": "scheduled", "pinterest_id": "1093453"}],
            "boards": [{"name": "Trail Shirts", "url": "https://pinterest.com/x/trail-shirts/"}],
        },
    )

    assert result.exit_code == 0, result.output
    pin = world.pin(1)
    assert (pin.status, pin.pinterest_id, pin.new_board) == ("scheduled", "1093453", False)
    assert world.pin(2).new_board is False
    [board] = world.store.boards()
    assert (board.name, board.url) == ("Trail Shirts", "https://pinterest.com/x/trail-shirts/")
    assert board.seen_at is not None
    week = world.week()
    assert week.turn is None
    assert week.uploads[0].verified_at is not None
    assert world.pushes == []


def test_verified_returns_a_failed_pin_to_approved_and_pushes(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY)
    _pin(world, 2, T0 + 2 * DAY)
    _posted(world, 1, 2)
    world.turns(T0 + timedelta(hours=3, minutes=2))

    _verified(
        world,
        {
            "pins": [
                {"id": _id(1), "status": "failed", "error": "Pinterest couldn't fetch the image"},
                {"id": _id(2), "status": "scheduled"},
            ]
        },
    )

    pin = world.pin(1)
    assert (pin.status, pin.error) == ("approved", "Pinterest couldn't fetch the image")
    assert world.pin(2).status == "scheduled"
    [push] = world.pushes
    assert push.title == "A Pinterest pin didn't post"
    assert push.path == f"/pinterest/pin/{_id(1)}"
    # The next post turn retries it while its slot is more than 3 hours away.
    world.turns(T0 + timedelta(hours=3, minutes=3))
    assert len(world.sent) == 3
    assert "Turn: post" in world.sent[2]


def test_a_pin_not_on_pinterest_yet_waits_for_a_later_check(world: World) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY)
    _pin(world, 2, T0 + 2 * DAY)
    _posted(world, 1, 2)
    world.turns(T0 + timedelta(minutes=2))

    _verified(world, {"pins": [{"id": _id(1), "status": "scheduled"}]})

    assert (world.pin(1).status, world.pin(2).status) == ("scheduled", "uploading")
    [upload] = world.week().uploads
    assert (upload.checks, upload.verified_at) == (1, None)
    assert upload.verify_due is not None
    second = VERIFY_BACKOFF[1]
    assert second <= upload.verify_due - T0 < second + timedelta(minutes=1)
    assert world.pushes == []
    # The next check goes out once it is due, and finds it.
    world.turns(T0 + timedelta(minutes=5))
    assert len(world.sent) == 3
    assert "Turn: verify" in world.sent[2]
    _verified(world, {"pins": [{"id": _id(2), "status": "scheduled"}]})
    assert world.pin(2).status == "scheduled"
    assert world.week().uploads[0].verified_at is not None


def test_the_last_check_fails_a_pin_still_missing(world: World) -> None:
    _week(world, T0 + DAY)
    _pin(world, 1, T0 + DAY)
    _posted(world, 1)

    for n in range(len(VERIFY_BACKOFF)):
        assert world.pin(1).status == "uploading"
        world.turns(T0 + timedelta(hours=4, minutes=n))
        _verified(world, {"pins": [{"id": _id(1), "status": "missing"}]})

    pin = world.pin(1)
    assert (pin.status, pin.error is not None) == ("approved", True)
    assert len(world.sent) == 1 + len(VERIFY_BACKOFF)
    [push] = world.pushes
    assert push.title == "A Pinterest pin didn't post"


# After posting


def test_a_scheduled_pin_is_posted_once_its_slot_passes(world: World) -> None:
    _week(world, T0 + timedelta(hours=1), T0 + DAY)
    _pin(world, 1, T0 + timedelta(hours=1), status="scheduled")
    _pin(world, 2, T0 + DAY, status="scheduled")

    world.turns(T0 + timedelta(minutes=59))
    assert world.pin(1).status == "scheduled"
    world.turns(T0 + timedelta(hours=1))

    assert (world.pin(1).status, world.pin(2).status) == ("posted", "scheduled")


def test_a_week_runs_from_its_monday_and_is_done_after_its_last_slot(world: World) -> None:
    monday = datetime.combine(WEEK, datetime.min.time(), tzinfo=EASTERN)
    _week(world, monday + timedelta(hours=20))
    _pin(world, 1, monday + timedelta(hours=20), status="scheduled")

    world.turns(monday - timedelta(minutes=1))
    assert world.week().status == "ready"
    world.turns(monday)
    assert world.week().status == "running"
    world.turns(monday + timedelta(hours=20))

    assert world.week().status == "done"


# Turns that fail


def test_a_failed_post_turn_shows_on_the_week_and_is_retried_after_the_wait(
    world: World,
) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY)
    world.turns()

    result = _pinterest(
        "turn", "failed", "--week", WEEK.isoformat(), "--reason", "Chrome is signed out"
    )

    assert result.exit_code == 0, result.output
    week = world.week()
    assert week.turn is None
    assert week.needs_you is not None
    assert week.needs_you.reason == "Chrome is signed out"
    [push] = world.pushes
    assert (push.title, push.body) == ("Pinterest posting needs you", "Chrome is signed out")
    world.turns(T0 + timedelta(minutes=29))
    assert len(world.sent) == 1
    world.turns(T0 + timedelta(minutes=31))
    assert len(world.sent) == 2
    assert "upload-2.csv" in world.sent[1]


def test_try_again_on_the_week_retries_on_the_next_run(world: World) -> None:
    _week(world, T0 + DAY)
    _pin(world, 1, T0 + DAY)
    world.turns()
    _pinterest("turn", "failed", "--week", WEEK.isoformat(), "--reason", "Pages refused the push")

    client = TestClient(world_app(world))
    answer = client.post(f"/api/pinterest/weeks/{WEEK.isoformat()}/retry")

    assert answer.status_code == 200, answer.text
    assert answer.json()["needs_you"] is None
    world.turns(T0 + timedelta(minutes=1))
    assert len(world.sent) == 2


def test_a_post_turn_the_agent_never_ends_needs_you_at_its_deadline(world: World) -> None:
    _week(world, T0 + DAY)
    _pin(world, 1, T0 + DAY)
    world.turns()

    world.turns(T0 + timedelta(minutes=59))
    assert world.week().needs_you is None
    world.turns(T0 + timedelta(minutes=60))

    week = world.week()
    assert (week.turn, week.needs_you is not None) == (None, True)
    [push] = world.pushes
    assert push.title == "Pinterest posting needs you"


def test_a_thread_t3_won_t_take_a_turn_on_needs_you(world: World) -> None:
    world.host = ScriptedCliHost(installed={"t3": T3_PATH}, runs={("thread", "send"): t3_refused()})
    _week(world, T0 + DAY)
    _pin(world, 1, T0 + DAY)

    world.turns()

    week = world.week()
    assert week.turn is None
    assert week.uploads == ()
    assert week.needs_you is not None
    assert "T3 Code" in week.needs_you.reason


# The reminder


SUNDAY_6PM = datetime(2026, 12, 27, 18, 0).astimezone()
"""Sunday 6 pm on the PC's clock, the evening before the week of Dec 28."""


def test_the_reminder_goes_once_on_sunday_at_6_pm_while_pins_wait(world: World) -> None:
    slot = datetime(2026, 12, 30, 20, 0, tzinfo=EASTERN)
    _week(world, slot, slot + DAY)
    _pin(world, 1, slot, status="pending")
    _pin(world, 2, slot + DAY, status="pending")

    world.turns(SUNDAY_6PM - timedelta(minutes=1))
    assert world.pushes == []
    world.turns(SUNDAY_6PM)
    world.turns(SUNDAY_6PM + timedelta(minutes=1))

    [push] = world.pushes
    assert (push.body, push.path) == ("2 Pinterest pins still to review", "/pinterest")


def test_no_reminder_when_nothing_waits(world: World) -> None:
    slot = datetime(2026, 12, 30, 20, 0, tzinfo=EASTERN)
    _week(world, slot)
    _pin(world, 1, slot, approved_at=SUNDAY_6PM - timedelta(minutes=30))

    world.turns(SUNDAY_6PM)

    assert world.pushes == []


# The review side


def test_approving_a_pin_stamps_the_approval_and_try_again_clears_its_error(
    world: World,
) -> None:
    _week(world, T0 + DAY, T0 + 2 * DAY)
    _pin(world, 1, T0 + DAY, status="pending", approved_at=None)
    _pin(world, 2, T0 + 2 * DAY, error="Pinterest couldn't fetch the image")
    client = TestClient(world_app(world))

    approved = client.patch(f"/api/pinterest/pins/{_id(1)}", json={"status": "approved"})
    retried = client.post(f"/api/pinterest/pins/{_id(2)}/retry")

    assert approved.status_code == 200, approved.text
    assert approved.json()["approved_at"] is not None
    assert retried.status_code == 200, retried.text
    assert (retried.json()["status"], retried.json()["error"]) == ("approved", None)


def test_the_week_view_carries_why_posting_needs_you(world: World) -> None:
    _week(world, T0 + DAY)
    world.store.put_week(world.week().model_copy(update={"turn": Turn(kind="post", sent_at=T0)}))
    _pinterest("turn", "failed", "--week", WEEK.isoformat(), "--reason", "Chrome is signed out")

    view = TestClient(world_app(world)).get(f"/api/pinterest/weeks/{WEEK.isoformat()}")

    assert view.json()["needs_you"] == "Chrome is signed out"


def world_app(world: World) -> Any:
    return create_app(
        world.workspace,
        clients=FakeClients(cli_host=world.host).factories(),
        push_sender=world.sender,
        pin_renders=SynchronousPinRenders(world.workspace),
    )
