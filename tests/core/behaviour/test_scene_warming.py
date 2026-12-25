"""A saved listing's gallery scenes are composed in the background, into the
scene cache the Listing Images tab's previews read."""

from __future__ import annotations

import logging
import threading
from collections.abc import Iterator
from pathlib import Path

import pytest

from etsy_listings.core.application.job_gate import JobGate
from etsy_listings.core.application.scene_warming import SceneWarmer, gallery_scenes
from etsy_listings.core.config.media import SampleChoice, SceneId
from etsy_listings.core.errors import MissingError
from etsy_listings.core.workspace.workspace import Workspace

from tests.support.builders import FIXTURE_LISTING, edit_listing
from tests.support.scenes import expected_scene

DESIGN = "designs/take-a-hike.png"
WAIT = 30.0


def _cached(workspace: Workspace) -> set[bytes]:
    root = workspace.scene_cache_dir()
    return {path.read_bytes() for path in root.rglob("*") if path.is_file()}


def _warmed(warmer: SceneWarmer, *names: str) -> None:
    warmer.start()
    try:
        for name in names:
            warmer.request(name)
        assert warmer.wait_idle(timeout=WAIT)
    finally:
        warmer.stop()


class Recorder:
    """A ``warm`` that records each scene it is asked for."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, str | None]] = []

    def __call__(
        self, workspace: Workspace, name: str, template: str, colour: str | None, _sample
    ) -> None:
        self.calls.append((name, template, colour))


def _scenes(*scenes: tuple[str, str | None]):
    """Stock scenes: no sample."""
    listed: list[SceneId] = [(template, colour, None) for template, colour in scenes]
    return lambda workspace, name: listed


def test_every_gallery_scene_is_cached_as_its_preview_composes_it(
    workspace_root: Path, workspace: Workspace
) -> None:
    edit_listing(
        workspace_root,
        media=[
            {"template": "flat-lay-01", "colour": "black"},
            "common-media/size-chart.png",
            {"template": "flat-lay-01", "colour": "ivory"},
        ],
    )

    _warmed(SceneWarmer(workspace), FIXTURE_LISTING)

    assert _cached(workspace) == {
        expected_scene(workspace_root, "flat-lay-01", colour, {colour: DESIGN})
        for colour in ("black", "ivory")
    }


def test_a_listing_that_does_not_load_warms_nothing(workspace: Workspace) -> None:
    _warmed(SceneWarmer(workspace), "no-such-listing")

    assert _cached(workspace) == set()


def test_a_scene_that_cannot_compose_is_skipped(workspace: Workspace) -> None:
    def warm(workspace: Workspace, name: str, template: str, colour: str | None, _sample) -> None:
        if template == "gone":
            raise MissingError(f"no template {template!r}")
        recorder(workspace, name, template, colour, _sample)

    recorder = Recorder()
    warmer = SceneWarmer(
        workspace, scenes=_scenes(("gone", None), ("flat-lay-01", "moss")), warm=warm
    )

    _warmed(warmer, FIXTURE_LISTING)

    assert recorder.calls == [(FIXTURE_LISTING, "flat-lay-01", "moss")]


def test_a_bug_is_logged_and_the_next_listing_still_warms(
    workspace: Workspace, caplog: pytest.LogCaptureFixture
) -> None:
    recorder = Recorder()

    def warm(workspace: Workspace, name: str, template: str, colour: str | None, _sample) -> None:
        if name == "broken":
            raise RuntimeError("a bug")
        recorder(workspace, name, template, colour, _sample)

    warmer = SceneWarmer(workspace, scenes=_scenes(("flat-lay-01", "moss")), warm=warm)

    with caplog.at_level(logging.ERROR):
        _warmed(warmer, "broken", FIXTURE_LISTING)

    assert recorder.calls == [(FIXTURE_LISTING, "flat-lay-01", "moss")]
    assert "'broken'" in caplog.text


def test_a_listing_saved_again_mid_warm_starts_over_from_its_new_state(
    workspace: Workspace,
) -> None:
    """The first pass stops after the scene in hand; the second reads the
    listing again and warms all of it."""
    recorder = Recorder()
    entered, release = threading.Event(), threading.Event()

    def warm(workspace: Workspace, name: str, template: str, colour: str | None, _sample) -> None:
        recorder(workspace, name, template, colour, _sample)
        if len(recorder.calls) == 1:
            entered.set()
            assert release.wait(WAIT)

    warmer = SceneWarmer(
        workspace, scenes=_scenes(("flat-lay-01", "black"), ("flat-lay-01", "ivory")), warm=warm
    )
    warmer.start()
    try:
        warmer.request(FIXTURE_LISTING)
        assert entered.wait(WAIT)
        warmer.request(FIXTURE_LISTING)
        release.set()
        assert warmer.wait_idle(timeout=WAIT)
    finally:
        warmer.stop()

    assert recorder.calls == [
        (FIXTURE_LISTING, "flat-lay-01", "black"),
        (FIXTURE_LISTING, "flat-lay-01", "black"),
        (FIXTURE_LISTING, "flat-lay-01", "ivory"),
    ]


def test_a_listing_requested_twice_while_queued_is_warmed_once(workspace: Workspace) -> None:
    recorder = Recorder()
    warmer = SceneWarmer(workspace, scenes=_scenes(("flat-lay-01", "moss")), warm=recorder)

    warmer.request(FIXTURE_LISTING)
    warmer.request(FIXTURE_LISTING)
    _warmed(warmer)

    assert recorder.calls == [(FIXTURE_LISTING, "flat-lay-01", "moss")]


def test_listings_about_to_be_looked_at_go_ahead_and_leave_the_one_in_hand_alone(
    workspace: Workspace,
) -> None:
    """A page that asks again while its first listing is being drawn doesn't start it over."""
    recorder = Recorder()
    entered, release = threading.Event(), threading.Event()

    def warm(workspace: Workspace, name: str, template: str, colour: str | None, _sample) -> None:
        recorder(workspace, name, template, colour, _sample)
        entered.set()
        assert release.wait(WAIT)

    scenes = _scenes(("flat-lay-01", "black"), ("flat-lay-01", "ivory"))
    warmer = SceneWarmer(workspace, scenes=scenes, warm=warm)
    warmer.request("shown")
    warmer.request("saved")
    warmer.start()
    try:
        assert entered.wait(WAIT)
        warmer.request_ahead({"shown": "s", "next": "n", "after": "a"})
        warmer.request_ahead({"shown": "s", "next": "n", "after": "a"})
        release.set()
        assert warmer.wait_idle(timeout=WAIT)
    finally:
        warmer.stop()

    drawn = [name for name, *_ in recorder.calls]
    assert drawn == ["shown"] * 2 + ["next"] * 2 + ["after"] * 2 + ["saved"] * 2


def _ahead(warmer: SceneWarmer, state: str) -> None:
    warmer.request_ahead({FIXTURE_LISTING: state})
    assert warmer.wait_idle(timeout=WAIT)


@pytest.fixture
def broken() -> set[str | None]:
    """The colours that can't be drawn right now."""
    return set()


@pytest.fixture
def ahead(workspace: Workspace, broken: set[str | None]) -> Iterator[tuple[SceneWarmer, Recorder]]:
    recorder = Recorder()

    def warm(workspace: Workspace, name: str, template: str, colour: str | None, _sample) -> None:
        recorder(workspace, name, template, colour, _sample)
        if colour in broken:
            raise MissingError("not ready")

    scenes = _scenes(("flat-lay-01", "black"), ("flat-lay-01", "ivory"))
    warmer = SceneWarmer(workspace, scenes=scenes, warm=warm)
    warmer.start()
    yield warmer, recorder
    warmer.stop()


def test_a_listing_a_page_shows_again_is_drawn_once_for_each_state_of_its_pictures(
    ahead: tuple[SceneWarmer, Recorder],
) -> None:
    warmer, recorder = ahead

    _ahead(warmer, "as made")
    _ahead(warmer, "as made")
    assert len(recorder.calls) == 2

    _ahead(warmer, "edited")
    assert len(recorder.calls) == 4

    # A save asks without saying what changed, so it draws whatever the page asked for before.
    warmer.request(FIXTURE_LISTING)
    assert warmer.wait_idle(timeout=WAIT)
    assert len(recorder.calls) == 6


def test_a_scene_that_was_not_ready_is_tried_again_without_the_ones_that_were(
    ahead: tuple[SceneWarmer, Recorder], broken: set[str | None]
) -> None:
    warmer, recorder = ahead
    broken.add("ivory")
    _ahead(warmer, "as made")

    broken.clear()
    _ahead(warmer, "as made")
    _ahead(warmer, "as made")

    assert [colour for *_, colour in recorder.calls] == ["black", "ivory", "ivory"]


def test_a_draw_cut_short_goes_on_where_it_stopped(workspace: Workspace) -> None:
    """Cut short by a save, whose own pass then draws everything."""
    recorder = Recorder()
    entered, release = threading.Event(), threading.Event()

    def warm(workspace: Workspace, name: str, template: str, colour: str | None, _sample) -> None:
        recorder(workspace, name, template, colour, _sample)
        entered.set()
        assert release.wait(WAIT)

    scenes = _scenes(("flat-lay-01", "black"), ("flat-lay-01", "ivory"))
    warmer = SceneWarmer(workspace, scenes=scenes, warm=warm)
    warmer.start()
    try:
        warmer.request_ahead({FIXTURE_LISTING: "as made"})
        assert entered.wait(WAIT)
        warmer.request(FIXTURE_LISTING)
        release.set()
        assert warmer.wait_idle(timeout=WAIT)
        _ahead(warmer, "as made")
        _ahead(warmer, "as made")
    finally:
        warmer.stop()

    colours = [colour for *_, colour in recorder.calls]
    assert colours == ["black", "black", "ivory", "ivory"]


def test_pictures_that_change_while_they_are_drawn_are_drawn_again(workspace: Workspace) -> None:
    recorder = Recorder()
    entered, release = threading.Event(), threading.Event()

    def warm(workspace: Workspace, name: str, template: str, colour: str | None, _sample) -> None:
        recorder(workspace, name, template, colour, _sample)
        entered.set()
        assert release.wait(WAIT)

    warmer = SceneWarmer(workspace, scenes=_scenes(("flat-lay-01", "black")), warm=warm)
    warmer.start()
    try:
        warmer.request_ahead({FIXTURE_LISTING: "as made"})
        assert entered.wait(WAIT)
        warmer.request_ahead({FIXTURE_LISTING: "edited"})
        release.set()
        assert warmer.wait_idle(timeout=WAIT)
    finally:
        warmer.stop()

    assert len(recorder.calls) == 2


def test_a_stopped_warmer_takes_no_more_requests(workspace: Workspace) -> None:
    recorder = Recorder()
    warmer = SceneWarmer(workspace, scenes=_scenes(("flat-lay-01", "moss")), warm=recorder)
    warmer.start()
    warmer.stop()

    warmer.request(FIXTURE_LISTING)

    assert warmer.wait_idle(timeout=WAIT)
    assert recorder.calls == []


# -------------------------------------------------------- pausing for a backup


def test_while_paused_nothing_warms_and_resume_warms_in_request_order(
    workspace: Workspace,
) -> None:
    """Workspace-backup spec, *Backup run* steps 2 and 4."""
    recorder = Recorder()
    gate = JobGate()
    gate.pause()
    warmer = SceneWarmer(
        workspace, scenes=_scenes(("flat-lay-01", "moss")), warm=recorder, gate=gate
    )
    warmer.start()
    try:
        warmer.request("second")
        warmer.request(FIXTURE_LISTING)
        assert not warmer.wait_idle(timeout=0.3)
        assert recorder.calls == []

        gate.resume()
        assert warmer.wait_idle(timeout=WAIT)
    finally:
        gate.stop()
        warmer.stop()

    assert recorder.calls == [
        ("second", "flat-lay-01", "moss"),
        (FIXTURE_LISTING, "flat-lay-01", "moss"),
    ]


def test_a_backup_waits_for_the_warming_pass_in_flight_and_names_it(
    workspace: Workspace,
) -> None:
    entered, release = threading.Event(), threading.Event()

    def warm(workspace: Workspace, name: str, template: str, colour: str | None, _sample) -> None:
        entered.set()
        assert release.wait(WAIT)

    gate = JobGate()
    warmer = SceneWarmer(workspace, scenes=_scenes(("flat-lay-01", "moss")), warm=warm, gate=gate)
    warmer.start()
    named: list[str] = []
    result: list[bool] = []
    try:
        warmer.request(FIXTURE_LISTING)
        assert entered.wait(WAIT)
        gate.pause()
        waiter = threading.Thread(
            target=lambda: result.append(gate.wait_idle(waiting=named.append)), daemon=True
        )
        waiter.start()
        waiter.join(0.2)
        assert waiter.is_alive(), "the backup did not wait for the warming pass"
        release.set()
        waiter.join(WAIT)
    finally:
        release.set()
        warmer.stop()

    assert result == [True]
    assert named == [f"Scene warming for {FIXTURE_LISTING}"]


def test_shutdown_during_a_pause_drops_the_held_requests(workspace: Workspace) -> None:
    recorder = Recorder()
    gate = JobGate()
    gate.pause()
    warmer = SceneWarmer(
        workspace, scenes=_scenes(("flat-lay-01", "moss")), warm=recorder, gate=gate
    )
    warmer.start()
    warmer.request(FIXTURE_LISTING)

    gate.stop()
    warmer.stop()

    assert recorder.calls == []


def test_a_custom_listings_scenes_carry_each_entrys_sample(
    workspace_root: Path, workspace: Workspace
) -> None:
    """Two mockups of one scene printing different samples are two scenes to warm."""
    s1, s2 = SampleChoice(id="s1", proof="v1"), SampleChoice(id="s2", proof="v1")
    edit_listing(
        workspace_root,
        kind="custom",
        custom={"brief": "A badge.", "questions": []},
        media=[
            {"template": "flat-lay-01", "colour": "black", "sample": s1.model_dump()},
            {"template": "flat-lay-01", "colour": "black", "sample": s2.model_dump()},
        ],
    )

    assert gallery_scenes(workspace, FIXTURE_LISTING) == [
        ("flat-lay-01", "black", s1),
        ("flat-lay-01", "black", s2),
    ]
