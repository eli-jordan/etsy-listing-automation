"""The simulator's pin weeks (plan, PR 5, P5; technical design, *Simulator and tests*): it starts
with a ready week seeded from its listings and rendered for real, so the review can be clicked
through, and it runs the pin-week jobs with a T3 client that records turns instead of starting
threads."""

from __future__ import annotations

import io
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from etsy_listings.core.application.follow_up_jobs import server_jobs
from etsy_listings.core.application.pinterest.jobs import (
    BUILD_JOB,
    TURNS_JOB,
    PinterestPushes,
    pin_week_jobs,
)
from etsy_listings.core.application.pinterest.weeks import build_week
from etsy_listings.core.application.simulator.pin_week import RecordingT3
from etsy_listings.core.application.simulator.state import SimulatorState
from etsy_listings.core.clients.etsy.fakes import FakeEtsyMarketClient, market_listing
from etsy_listings.core.pinterest.signals import refresh_signals
from etsy_listings.core.push.devices import DeviceStore
from etsy_listings.core.push.sender import RecordingSender
from etsy_listings.core.workspace.workspace import Workspace
from etsy_listings.server.api.app import create_app
from etsy_listings.server.api.simulator import SimulatorMode

from tests.support.builders import set_etsy_shop_id
from tests.support.cli_host import ScriptedCliHost
from tests.support.clients import FakeClients
from tests.support.listings import applied
from tests.support.pinterest import SynchronousPinRenders

SHOP_ID = 67961328
HIKE = 4630158848
MOCKUP = ".cache/renders/take-a-hike/flat-lay-01/moss.png"
PREPARE = datetime(2026, 12, 26, 9, 0).astimezone()
LABEL = (255, 0, 255)


@pytest.fixture
def workspace(workspace_root: Path) -> Workspace:
    set_etsy_shop_id(workspace_root, SHOP_ID)
    workspace = Workspace.discover(root_override=workspace_root)
    applied(workspace, etsy_listing_id=HIKE)
    mockup = workspace_root / MOCKUP
    mockup.parent.mkdir(parents=True, exist_ok=True)
    labelled = Image.new("RGB", (2048, 2048), (90, 110, 60))
    labelled.paste(LABEL, (60, 1873, 700, 1986))  # the colour name every template photo carries
    labelled.save(mockup)
    return workspace


def _simulator(workspace: Workspace, tmp_path: Path, **options: Any) -> TestClient:
    page = tmp_path / "simulator.html"
    page.write_text("<!doctype html>", encoding="utf-8")
    app = create_app(
        workspace,
        clients=FakeClients(cli_host=ScriptedCliHost(installed={})).factories(),
        simulator=SimulatorMode(base_url="http://localhost:8100", page=page, seed_pin_week=True),
        pin_renders=SynchronousPinRenders(workspace),
        **options,
    )
    return TestClient(app)


def test_the_simulator_starts_with_a_seeded_ready_week_rendered_for_real(
    workspace: Workspace, tmp_path: Path
) -> None:
    with _simulator(workspace, tmp_path) as client:
        week = client.get("/api/pinterest/weeks/current").json()

        assert week["status"] == "ready"
        pins = [slot["pin"] for slot in week["slots"]]
        assert len(pins) == 7
        assert all(pin is not None for pin in pins)
        assert {"model", "flatlay", "mockup", "artwork"} <= {pin["pattern"] for pin in pins}
        assert sum(pin["new_board"] for pin in pins) == 1
        renders = [pin["media"]["render"] for pin in pins]
        assert (renders.count("failed"), renders.count("done")) == (1, 6)
        for pin in pins:
            if pin["media_url"] is not None:
                image = client.get(pin["media_url"])
                assert image.status_code == 200
                assert not _shows_label(image.content), pin["pattern"]


def _shows_label(jpeg: bytes) -> bool:
    with Image.open(io.BytesIO(jpeg)) as image:
        pixels = image.convert("RGB").getdata()
        return any(r > 200 and g < 60 and b > 200 for r, g, b in pixels)


def test_each_seeded_pin_takes_one_of_its_listing_s_seeded_seo_variants(
    workspace: Workspace, tmp_path: Path
) -> None:
    """So the Details tab's versions list has several to pick from (plan, PR 12)."""
    with _simulator(workspace, tmp_path) as client:
        week = client.get("/api/pinterest/weeks/current").json()
        pin = week["slots"][0]["pin"]
        options = client.get(f"/api/pinterest/options/{pin['id']}").json()

        assert len(options["variants"]) == 3
        chosen = next(v for v in options["variants"] if v["id"] == pin["variant_id"])
        assert (chosen["title"], chosen["description"]) == (pin["title"], pin["description"])


def test_a_listing_with_4_gallery_images_seeds_a_slideshow_with_its_cover(
    workspace: Workspace, tmp_path: Path
) -> None:
    for colour in ("black", "blue-jean", "ivory"):
        Image.new("RGB", (480, 480), (90, 110, 60)).save(
            workspace.render_file("take-a-hike", "flat-lay-01", colour)
        )

    with _simulator(workspace, tmp_path) as client:
        week = client.get("/api/pinterest/weeks/current").json()

        [video] = [s["pin"] for s in week["slots"] if s["pin"]["pattern"] == "video"]
        assert video["media"]["render"] == "done", video["media"]["render_error"]
        assert client.get(video["media_url"]).headers["content-type"] == "video/mp4"
        assert client.get(video["cover_url"]).headers["content-type"] == "image/jpeg"


def test_four_posted_weeks_before_it_have_read_back_stats_and_auto_adjust_s_values(
    workspace: Workspace, tmp_path: Path
) -> None:
    """So Pin stats, Pin details' On Pinterest and Settings' automatic values can be clicked
    through and screenshotted (plan, PR 13)."""
    with _simulator(workspace, tmp_path) as client:
        week = date.fromisoformat(client.get("/api/pinterest/weeks/current").json()["id"])
        # Read back each Monday up to this one, the Monday before the seeded week: last
        # Sunday ends the latest snapshot, as on the live app.
        start, end = week - timedelta(weeks=5), week - timedelta(days=8)
        stats = client.get(
            "/api/pinterest/stats", params={"from": start.isoformat(), "to": end.isoformat()}
        ).json()
        settings = client.get("/api/pinterest/settings").json()
        last = client.get(f"/api/pinterest/weeks/{(week - timedelta(weeks=2)).isoformat()}").json()

    assert stats["read"] is True
    assert stats["pins"] == 24
    assert len(stats["weeks"]) == 4
    assert stats["outbound_clicks"] > 0
    assert stats["top"][0]["image_url"] is not None
    assert settings["automatic"] is not None
    posted = [slot["pin"] for slot in last["slots"] if slot["pin"] is not None]
    assert {pin["status"] for pin in posted} == {"posted"}
    assert all(pin["url"] and pin["stats"] for pin in posted)


def test_the_seeded_read_back_is_done_so_monday_sends_none(
    workspace: Workspace, tmp_path: Path
) -> None:
    """The seeded stats end last Sunday, as the Monday read-back before the seeded week leaves
    them: that read-back is recorded as done, so the turns job doesn't send another."""
    with _simulator(workspace, tmp_path) as client:
        week = date.fromisoformat(client.get("/api/pinterest/weeks/current").json()["id"])
    state = SimulatorState(workspace.root)
    monday = datetime.combine(week - timedelta(weeks=1), time(10)).astimezone()
    clients = FakeClients(cli_host=ScriptedCliHost(installed={})).factories()
    pushes = PinterestPushes(DeviceStore(workspace), RecordingSender())
    jobs = pin_week_jobs(workspace, clients, pushes, clock=lambda: monday, t3=RecordingT3(state))

    next(job.run for job in jobs if job.name == TURNS_JOB)()

    assert [t.message for t in state.read().pinterest_turns if "readback" in t.message] == []


def test_a_restart_keeps_the_seeded_week_as_it_is(workspace: Workspace, tmp_path: Path) -> None:
    with _simulator(workspace, tmp_path) as client:
        first = client.get("/api/pinterest/weeks/current").json()
        pin = first["slots"][0]["pin"]["id"]
        client.patch(f"/api/pinterest/pins/{pin}", json={"status": "skipped"})

    with _simulator(workspace, tmp_path) as client:
        again = client.get("/api/pinterest/weeks/current").json()

    assert again["id"] == first["id"]
    assert again["slots"][0]["pin"]["status"] == "skipped"


def test_the_simulator_runs_the_pin_week_jobs(workspace: Workspace, tmp_path: Path) -> None:
    client = _simulator(workspace, tmp_path, timed_jobs=server_jobs)
    jobs = client.app.state.services.scheduler.job_names  # type: ignore[attr-defined]  # -- TestClient types app as ASGIApp

    assert {BUILD_JOB, TURNS_JOB} <= jobs


def test_its_t3_records_a_week_s_turns_instead_of_starting_a_thread(
    workspace: Workspace,
) -> None:
    market = FakeEtsyMarketClient()
    created = int((PREPARE - timedelta(days=10)).timestamp())  # new, so it's shortlisted
    market.seed_listing(market_listing(HIKE, shop_id=SHOP_ID, original_creation_timestamp=created))
    refresh_signals(workspace, market, SHOP_ID, now=PREPARE)
    t3 = RecordingT3(SimulatorState(workspace.root))

    week = build_week(workspace, t3, now=PREPARE, refresh=lambda: None)
    sent = t3.send(week.thread_id if week else "", "Turn: remake")

    assert week is not None
    assert week.thread_id is not None
    assert sent.outcome == "started"
    [start, remake] = SimulatorState(workspace.root).read().pinterest_turns
    assert (start.thread, start.title) == (week.thread_id, "Pinterest pins · Dec 28 – Jan 3")
    assert "Turn: build" in start.message
    assert (remake.thread, remake.message) == (week.thread_id, "Turn: remake")


def test_the_seeded_week_s_approved_pins_get_a_recorded_post_turn(
    workspace: Workspace, tmp_path: Path
) -> None:
    with _simulator(workspace, tmp_path) as client:
        week = client.get("/api/pinterest/weeks/current").json()
        for slot in week["slots"]:
            pin = slot["pin"]
            ready = pin and pin["media"]["render"] == "done" and pin["remaking"] is None
            if ready and pin["status"] == "pending":
                client.patch(f"/api/pinterest/pins/{pin['id']}", json={"status": "approved"})
    state = SimulatorState(workspace.root)
    later = datetime.now(UTC) + timedelta(minutes=11)
    clients = FakeClients(cli_host=ScriptedCliHost(installed={})).factories()
    pushes = PinterestPushes(DeviceStore(workspace), RecordingSender())
    jobs = pin_week_jobs(workspace, clients, pushes, clock=lambda: later, t3=RecordingT3(state))

    next(job.run for job in jobs if job.name == TURNS_JOB)()

    [turn] = state.read().pinterest_turns
    assert turn.thread == week["thread_id"]
    assert "Turn: post" in turn.message
