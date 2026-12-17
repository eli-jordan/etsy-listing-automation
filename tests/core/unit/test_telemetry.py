"""Spans, tallies and the thread that writes them (ADR-0076)."""

from __future__ import annotations

import logging
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from contextvars import copy_context
from pathlib import Path

import httpx
import pytest

from etsy_listings.core import telemetry
from etsy_listings.core.clients.etsy.transport import BASE_URL, Timing, Transport
from etsy_listings.core.clients.printify import transport as printify
from etsy_listings.core.config.secrets import EtsyAppKey
from etsy_listings.core.telemetry import Event, Recorder, recorder, recording

from tests.support.telemetry import recorded


def test_a_span_inside_another_belongs_to_it(tmp_path: Path) -> None:
    with recorded(tmp_path) as timings:
        with telemetry.span("run", "plan"), telemetry.span("stage", "render", listing="demo"):
            pass
        with telemetry.span("run", "apply"):
            pass

    stage, plan, apply = timings.query(
        "SELECT * FROM work ORDER BY name = 'render' DESC, started_at"
    )
    assert (stage["listing"], stage["parent_id"], stage["trace_id"]) == (
        "demo",
        plan["id"],
        plan["id"],
    )
    assert apply["parent_id"] is None
    assert apply["trace_id"] != plan["trace_id"]


def test_a_tally_adds_up_on_the_span_around_it(tmp_path: Path) -> None:
    @telemetry.tallied("yaml")
    def load() -> int:
        return 1

    with recorded(tmp_path) as timings, telemetry.span("work", "gather"):
        assert load() + load() == 2

    [row] = timings.query("SELECT attributes ->> 'yaml_count' AS n FROM work")
    assert row == {"n": 2}


def test_a_failing_span_names_its_error_and_lets_it_through(tmp_path: Path) -> None:
    @telemetry.timed("scene.render")
    def render() -> None:
        raise KeyError("photo")

    with recorded(tmp_path) as timings, pytest.raises(KeyError):
        render()

    assert timings.query("SELECT name, error FROM work") == [
        {"name": "scene.render", "error": "KeyError"}
    ]


def test_work_in_a_pool_keeps_its_place_when_given_the_context(tmp_path: Path) -> None:
    @telemetry.timed("draw")
    def draw() -> None:
        pass

    with (
        recorded(tmp_path) as timings,
        telemetry.span("run", "plan") as run,
        ThreadPoolExecutor(1) as pool,
    ):
        pool.submit(copy_context().run, draw).result()

    assert timings.query("SELECT parent_id FROM work WHERE name = 'draw'") == [
        {"parent_id": run.id}
    ]


def test_nothing_is_measured_while_nothing_records() -> None:
    @telemetry.timed("draw")
    @telemetry.tallied("draw")
    def draw() -> str:
        return "drawn"

    with telemetry.span("run", "plan") as run, telemetry.tally("step"):
        assert draw() == "drawn"

    assert run.id == ""
    assert run.attributes == {}


def test_events_are_written_while_the_app_runs(tmp_path: Path) -> None:
    def written() -> bool:
        try:
            return bool(timings.query("SELECT 1 FROM work"))
        except sqlite3.OperationalError:
            return False

    with recorded(tmp_path, flush_seconds=0.01) as timings:
        with telemetry.span("run", "plan"):
            pass
        deadline = time.monotonic() + 10
        while not written():
            assert time.monotonic() < deadline
            time.sleep(0.01)


def test_a_full_queue_drops_events_and_counts_them(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(recorder, "QUEUE_LIMIT", 2)
    with recorded(tmp_path) as timings:
        for _ in range(5):
            with telemetry.span("run", "plan"):
                pass

    assert timings.query("SELECT COUNT(*) AS kept FROM work") == [{"kept": 2}]
    assert timings.query("SELECT dropped FROM launch") == [{"dropped": 3}]


def test_a_start_clears_events_older_than_thirty_days(tmp_path: Path) -> None:
    now = time.time()
    with recorded(tmp_path) as timings:
        for name, age_days in (("old", 31), ("recent", 29)):
            telemetry.record(Event("run", name, now - age_days * 86400, 1.0, name, name))

    assert timings.query("SELECT name FROM work") == [{"name": "recent"}]


def test_a_database_that_cannot_be_opened_costs_only_the_timings(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    (tmp_path / "telemetry.db").mkdir()
    with caplog.at_level(logging.WARNING), recorded(tmp_path), telemetry.span("run", "plan"):
        pass

    assert "telemetry stopped" in caplog.text


def test_a_batch_that_cannot_be_written_is_lost_alone(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    path = tmp_path / "telemetry.db"
    subject = Recorder(path, app="test", version="v1")
    with closing(sqlite3.connect(path)) as db:
        subject.put(Event("run", "plan", 0.0, 1.0, "a", "a"))
        subject._stop.set()
        with caplog.at_level(logging.WARNING):
            subject._write_until_stopped(db)

    assert "lost a batch" in caplog.text


def test_the_recorder_follows_a_corrected_clock(tmp_path: Path) -> None:
    subject = Recorder(tmp_path / "telemetry.db", app="test", version="v1")
    subject._epoch -= 3600
    subject._correct_clock()

    assert subject.wall(time.perf_counter()) == pytest.approx(time.time(), abs=1)


def test_recording_ends_with_its_block(tmp_path: Path) -> None:
    subject = Recorder(tmp_path / "telemetry.db", app="test", version="v1")
    with recording(subject):
        assert telemetry.active() is subject
    assert telemetry.active() is None


def test_an_etsy_call_is_named_by_endpoint_with_its_retries(tmp_path: Path) -> None:
    answers = iter([httpx.Response(503), httpx.Response(200, json={})])
    etsy = Transport(
        EtsyAppKey(keystring="key", shared_secret="secret"),
        client=httpx.Client(
            transport=httpx.MockTransport(lambda _: next(answers)), base_url=BASE_URL
        ),
        timing=Timing(sleep=lambda _: None),
    )
    with recorded(tmp_path) as timings:
        etsy.get("/shops/123/listings/456?includes=Images")

    assert timings.query(
        "SELECT name, attributes ->> 'status' AS status,"
        " attributes ->> 'attempt_count' AS attempts FROM work"
    ) == [{"name": "etsy GET /shops/{id}/listings/{id}", "status": 200, "attempts": 2}]


def test_a_printify_call_hides_its_product_id(tmp_path: Path) -> None:
    client = printify.Transport(
        "token",
        client=httpx.Client(
            transport=httpx.MockTransport(lambda _: httpx.Response(200, json={})),
            base_url=printify.BASE_URL,
        ),
    )
    with recorded(tmp_path) as timings:
        client.get("/shops/1/products/5d39b159e7c48c000728c89f.json")

    assert timings.query("SELECT name FROM work") == [
        {"name": "printify GET /shops/{id}/products/{id}.json"}
    ]
